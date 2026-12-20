from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass
from typing import Annotated

import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.i18n import translate_detail
from app.api.v1.deps import CurrentUser, DbSession, registered_user
from app.models.user import User
from app.models.furniture import Furniture
from app.models.material import Material
from app.models.material_offer import MaterialOffer
from app.models.order import Order, OrderLine
from app.models.store import in_open_shop, material_live
from app.services.admin_notify import notify_admin
from app.schemas.order import (
    OrderCancel,
    OrderCreate,
    OrderLineCreate,
    OrderOut,
    OrderQuoteOut,
    OrderQuoteRequest,
    QuoteLineOut,
)
from app.services.order_status import BUYER_CAN_CANCEL, change_status

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/orders", tags=["orders"])


@dataclass
class CatalogItem:
    """A cart line as the catalog knows it now."""

    name: str
    unit: str
    price: int | None
    store_id: uuid.UUID | None
    in_stock: bool = True


def _key(material_id, furniture_id) -> tuple[str, uuid.UUID]:
    return ("m", material_id) if material_id is not None else ("f", furniture_id)


async def _lookup_catalog(
    db: DbSession, material_ids: set, furniture_ids: set
) -> dict[tuple[str, uuid.UUID], CatalogItem]:
    """The live catalog rows behind the given ids. An id that is gone (deleted, hidden, its shop
    closed) is simply absent. A material its own shop marked out of stock (material_offers) has
    in_stock False; that is the only stock the catalog keeps (no quantities, no reservations)."""
    found: dict[tuple[str, uuid.UUID], CatalogItem] = {}
    if material_ids:
        result = await db.execute(select(Material).where(Material.id.in_(material_ids), material_live()))
        for m in result.scalars().all():
            found[("m", m.id)] = CatalogItem(m.name_uz, str(m.unit), m.price_uzs, m.store_id)
        live = [k[1] for k in found if k[0] == "m"]
        if live:
            offers = await db.execute(
                select(MaterialOffer).where(
                    MaterialOffer.material_id.in_(live), MaterialOffer.in_stock.is_(False)
                )
            )
            for offer in offers.scalars().all():
                item = found.get(("m", offer.material_id))
                # Only the shop that sells this very row: another shop's empty shelf is no matter.
                if item is not None and offer.store_id == item.store_id:
                    item.in_stock = False
    if furniture_ids:
        # Only what a shopper can actually see in the shop: live and approved.
        result = await db.execute(
            select(Furniture).where(
                Furniture.id.in_(furniture_ids),
                Furniture.is_active.is_(True),
                Furniture.status == "approved",
                in_open_shop(Furniture),
            )
        )
        for f in result.scalars().all():
            found[("f", f.id)] = CatalogItem(f.name_uz, "dona", f.price_uzs or None, f.store_id)
    return found


def _conflict(code: str, message: str, **extra) -> HTTPException:
    """A 409 the client can act on: a code to branch on, a sentence to show, and the details."""
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail={"code": code, "message": message, **extra})


async def _resolve_lines(
    db: DbSession, lines: list[OrderLineCreate]
) -> tuple[list[CatalogItem], uuid.UUID | None]:
    """The authoritative catalog item for every line, in order: name, unit and price come from
    the catalog, never from the client, so a line that references nothing is refused — it would
    be a price the client simply made up."""
    if any(line.material_id is None and line.furniture_id is None for line in lines):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Har bir qator katalogdagi material yoki mebelga bog'langan bo'lishi kerak.",
        )
    material_ids = {line.material_id for line in lines if line.material_id is not None}
    furniture_ids = {line.furniture_id for line in lines if line.furniture_id is not None}
    found = await _lookup_catalog(db, material_ids, furniture_ids)

    if any(("m", mid) not in found for mid in material_ids):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Noto'g'ri material ID.")
    if any(("f", fid) not in found for fid in furniture_ids):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Noto'g'ri mebel ID.")

    items = [found[_key(line.material_id, line.furniture_id)] for line in lines]
    unpriced = list(dict.fromkeys(i.name for i in items if not i.price))
    if unpriced:
        # No price on file means there is nothing to charge: ask the shop.
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=translate_detail("Narxi belgilanmagan, buyurtma berib bo'lmaydi: {items}.", items=', '.join(unpriced)),
        )

    empty = [(line, item) for line, item in zip(lines, items) if not item.in_stock]
    if empty:
        names = ", ".join(dict.fromkeys(item.name for _, item in empty))
        raise _conflict(
            "out_of_stock",
            translate_detail("Bu mahsulotlar hozir do'konda yo'q: {items}. Ularni savatdan olib tashlang.", items=names),
            items=[
                {"material_id": _s(line.material_id), "furniture_id": _s(line.furniture_id), "product_name": item.name}
                for line, item in empty
            ],
        )

    # One order goes to one shop: it is that shop that fulfils it and moves its
    # status along, so items of several shops cannot share an order.
    store_ids = {i.store_id for i in items}
    if len(store_ids) > 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitta buyurtmada faqat bitta do'kon mahsulotlari bo'lishi mumkin.",
        )
    return items, next(iter(store_ids), None)


def _s(value) -> str | None:
    return str(value) if value is not None else None


def order_fingerprint(body: OrderCreate) -> str:
    """What makes two checkouts "the same order": the shop, the items and their quantities, and
    where and how to deliver. Names, units and prices the client sends are not part of it (the
    server takes those from the catalog), so a retry after confirming a new price still matches."""
    canonical = {
        "dealer_name": body.dealer_name.strip(),
        "delivery_address": body.delivery_address,
        "phone": body.phone,
        "payment_method": body.payment_method,
        "lines": sorted(
            [_s(line.material_id), _s(line.furniture_id), format(round(line.quantity, 2), ".2f")]
            for line in body.lines
        ),
    }
    return hashlib.sha256(json.dumps(canonical, sort_keys=True).encode()).hexdigest()


async def _order_by_key(db: DbSession, user_id: uuid.UUID, key: uuid.UUID) -> Order | None:
    result = await db.execute(
        select(Order)
        .where(Order.user_id == user_id, Order.idempotency_key == key)
        .options(selectinload(Order.lines))
    )
    return result.scalar_one_or_none()


def _replay(existing: Order, fingerprint: str) -> OrderOut:
    """The order a retry already made, or a 409 when the key was used for a different order."""
    if existing.request_fingerprint != fingerprint:
        raise _conflict(
            "idempotency_conflict",
            translate_detail("Bu buyurtma kaliti boshqa tarkibdagi buyurtma uchun ishlatilgan. Sahifani yangilab, qayta urinib ko'ring."),
        )
    return OrderOut.model_validate(existing)


@router.post(
    "/quote",
    response_model=OrderQuoteOut,
    summary="Current price, name, unit and availability of cart lines (nothing is ordered)",
)
async def quote_lines(body: OrderQuoteRequest, current_user: CurrentUser, db: DbSession) -> OrderQuoteOut:
    material_ids = {line.material_id for line in body.lines if line.material_id is not None}
    furniture_ids = {line.furniture_id for line in body.lines if line.furniture_id is not None}
    found = await _lookup_catalog(db, material_ids, furniture_ids)
    out: list[QuoteLineOut] = []
    for line in body.lines:
        item = None
        if line.material_id is not None or line.furniture_id is not None:
            item = found.get(_key(line.material_id, line.furniture_id))
        if item is None:
            out.append(QuoteLineOut(material_id=line.material_id, furniture_id=line.furniture_id,
                                    available=False, reason="not_found"))
            continue
        reason = None if item.price and item.in_stock else ("unpriced" if not item.price else "out_of_stock")
        out.append(QuoteLineOut(
            material_id=line.material_id, furniture_id=line.furniture_id, available=reason is None,
            reason=reason, product_name=item.name, unit=item.unit, unit_price_uzs=item.price,
            store_id=item.store_id,
        ))
    return OrderQuoteOut(lines=out)


@router.post(
    "",
    response_model=OrderOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create an order for the current user; total_uzs is computed server-side",
    responses={
        200: {"description": "A retry with the same idempotency_key: the order already made"},
        409: {"description": "detail.code: price_changed | out_of_stock | idempotency_conflict"},
    },
)
async def create_order(
    body: OrderCreate,
    response: Response,
    current_user: Annotated[User, Depends(registered_user("order"))],
    db: DbSession,
) -> OrderOut:
    fingerprint = order_fingerprint(body) if body.idempotency_key is not None else None
    if body.idempotency_key is not None:
        existing = await _order_by_key(db, current_user.id, body.idempotency_key)
        if existing is not None:
            response.status_code = status.HTTP_200_OK
            return _replay(existing, fingerprint)

    items, store_id = await _resolve_lines(db, body.lines)

    changed = [
        {
            "material_id": _s(line.material_id), "furniture_id": _s(line.furniture_id),
            "product_name": item.name, "expected_unit_price_uzs": line.expected_unit_price_uzs,
            "unit_price_uzs": item.price,
        }
        for line, item in zip(body.lines, items)
        if line.expected_unit_price_uzs is not None and line.expected_unit_price_uzs != item.price
    ]
    if changed:
        raise _conflict(
            "price_changed",
            translate_detail("Ba'zi mahsulotlar narxi o'zgardi. Yangi narxlarni ko'rib, buyurtmani qayta tasdiqlang."),
            lines=changed,
        )

    total_uzs = round(sum(item.price * line.quantity for line, item in zip(body.lines, items)))

    order = Order(
        user_id=current_user.id,
        dealer_name=body.dealer_name,
        store_id=store_id,
        total_uzs=total_uzs,
        status="accepted",
        payment_status="unpaid",
        delivery_address=body.delivery_address,
        phone=body.phone,
        payment_method=body.payment_method,
        idempotency_key=body.idempotency_key,
        request_fingerprint=fingerprint,
        lines=[
            OrderLine(
                material_id=line.material_id,
                furniture_id=line.furniture_id,
                product_name=item.name,
                unit=item.unit,
                unit_price_uzs=item.price,
                quantity=line.quantity,
            )
            for line, item in zip(body.lines, items)
        ],
    )
    if body.idempotency_key is None:
        db.add(order)
        await db.flush()
    else:
        # Two retries racing past the lookup: the unique key lets one in; the other gets its order.
        try:
            async with db.begin_nested():
                db.add(order)
                await db.flush()
        except IntegrityError:
            existing = await _order_by_key(db, current_user.id, body.idempotency_key)
            if existing is None:
                raise
            response.status_code = status.HTTP_200_OK
            return _replay(existing, fingerprint)
    # Pull server-generated created_at without expiring the in-memory lines.
    await db.refresh(order, attribute_names=["created_at", "payment_status"])
    logger.info(
        "order_created",
        order_id=str(order.id),
        user_id=str(current_user.id),
        total_uzs=total_uzs,
        line_count=len(body.lines),
    )
    notify_admin(db, "order", {
        "order_id": str(order.id),
        "store_name": order.dealer_name if order.store_id is not None else None,
        "total_uzs": total_uzs,
        "line_count": len(body.lines),
    })
    return OrderOut.model_validate(order)


@router.get(
    "",
    response_model=list[OrderOut],
    summary="List current user's orders, newest first",
)
async def list_orders(
    current_user: CurrentUser,
    db: DbSession,
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=50, ge=1, le=100),
) -> list[OrderOut]:
    offset = (page - 1) * per_page
    result = await db.execute(
        select(Order)
        .where(Order.user_id == current_user.id)
        .options(selectinload(Order.lines))
        .order_by(Order.created_at.desc())
        .offset(offset)
        .limit(per_page)
    )
    orders = result.scalars().all()
    return [OrderOut.model_validate(order) for order in orders]


@router.get(
    "/{order_id}",
    response_model=OrderOut,
    summary="Get a single order owned by the current user",
)
async def get_order(
    order_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbSession,
) -> OrderOut:
    result = await db.execute(
        select(Order)
        .where(Order.id == order_id, Order.user_id == current_user.id)
        .options(selectinload(Order.lines))
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Order not found"
        )
    return OrderOut.model_validate(order)


@router.post(
    "/{order_id}/cancel",
    response_model=OrderOut,
    summary="Cancel one of the current user's orders, while the shop has not yet started on it",
)
async def cancel_order(
    order_id: uuid.UUID,
    body: OrderCancel,
    current_user: CurrentUser,
    db: DbSession,
) -> OrderOut:
    # Locked: a cancel racing the shop's "start gathering" must see one outcome, not both.
    result = await db.execute(
        select(Order)
        .where(Order.id == order_id, Order.user_id == current_user.id)
        .options(selectinload(Order.lines))
        .with_for_update(of=Order)
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Buyurtma topilmadi")

    reason = (body.reason or "").strip() or "Xaridor bekor qildi"
    if change_status(order, "cancelled", by="buyer", cancellable=BUYER_CAN_CANCEL, reason=reason):
        await db.flush()
        logger.info("order_cancelled", order_id=str(order.id), user_id=str(current_user.id), by="buyer")
    return OrderOut.model_validate(order)
