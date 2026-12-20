from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, Field, field_validator, model_validator

from app.schemas.auth import normalize_contact_phone


class OrderLineCreate(BaseModel):
    material_id: UUID | None = None
    furniture_id: UUID | None = None
    # Accepted from older clients and ignored: the name, unit and price are the catalog's.
    product_name: str | None = None
    unit: str | None = None
    unit_price_uzs: int | None = None
    # The unit price the buyer saw in the cart. When it differs from the catalog's, the order
    # is refused with 409 price_changed so the buyer confirms the new price. Optional for
    # older clients, which are simply charged the catalog price.
    expected_unit_price_uzs: int | None = Field(default=None, ge=0)
    # order_lines.quantity is Numeric(10, 2); the cap keeps a typo from
    # overflowing it, and zero or negative lines would pull the total down.
    quantity: float = Field(gt=0, le=100_000)

    @model_validator(mode="after")
    def _one_catalog_reference(self) -> "OrderLineCreate":
        if self.material_id is not None and self.furniture_id is not None:
            raise ValueError("A line is either a material or a piece of furniture, not both.")
        return self


PaymentMethod = Literal["cash", "card"]  # both paid on delivery; there is no online payment
PaymentStatus = Literal["unpaid", "paid_on_delivery"]
PAYMENT_STATUSES = ("unpaid", "paid_on_delivery")
# An order object not yet flushed has no column default applied: it is unpaid.
PaymentStatusOut = Annotated[str, BeforeValidator(lambda v: v or "unpaid")]


class OrderCreate(BaseModel):
    dealer_name: str
    lines: list[OrderLineCreate] = Field(..., min_length=1)
    delivery_address: str | None = Field(default=None, max_length=500)
    phone: str | None = Field(default=None, max_length=50)
    payment_method: PaymentMethod | None = None
    # One per checkout attempt per shop, kept by the client until that order is confirmed: a
    # retry with the same key and content returns the same order (200), other content is a 409.
    idempotency_key: UUID | None = None

    @field_validator("delivery_address")
    @classmethod
    def _blank_is_none(cls, value: str | None) -> str | None:
        """A form field left as spaces is "not given", not an address of spaces."""
        if value is None:
            return None
        value = value.strip()
        return value or None

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_contact_phone(value)


class OrderLineOut(BaseModel):
    id: UUID
    material_id: UUID | None
    furniture_id: UUID | None = None
    product_name: str
    unit: str
    unit_price_uzs: int
    quantity: float

    model_config = {"from_attributes": True}


ORDER_STATUSES = ("accepted", "gathering", "on_the_way", "delivered", "cancelled")

# A shop moves an order forward one stage at a time; there is no way back and no
# skipping, so the buyer's tracking never jumps or un-delivers.
NEXT_ORDER_STATUS = {
    "accepted": "gathering",
    "gathering": "on_the_way",
    "on_the_way": "delivered",
}


class OrderStatusUpdate(BaseModel):
    status: Literal["accepted", "gathering", "on_the_way", "delivered", "cancelled"]
    # Why, when cancelling: the buyer is shown it.
    reason: str | None = Field(default=None, max_length=300)


class OrderPaymentUpdate(BaseModel):
    payment_status: PaymentStatus


class QuoteLineIn(BaseModel):
    material_id: UUID | None = None
    furniture_id: UUID | None = None


class OrderQuoteRequest(BaseModel):
    lines: list[QuoteLineIn] = Field(..., min_length=1, max_length=200)


class QuoteLineOut(BaseModel):
    """What a cart line costs now and whether it can still be ordered.
    reason: None | 'not_found' | 'unpriced' | 'out_of_stock'."""

    material_id: UUID | None
    furniture_id: UUID | None
    available: bool
    reason: str | None = None
    product_name: str | None = None
    unit: str | None = None
    unit_price_uzs: int | None = None
    store_id: UUID | None = None


class OrderQuoteOut(BaseModel):
    lines: list[QuoteLineOut]


class OrderCancel(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


class SellerOrderOut(BaseModel):
    """An order as its shop sees it: what to bring and where. Not the buyer's account id."""

    id: UUID
    dealer_name: str
    total_uzs: int
    status: str
    delivery_address: str | None = None
    phone: str | None = None
    payment_method: str | None = None
    payment_status: PaymentStatusOut = "unpaid"
    cancelled_by: str | None = None
    cancel_reason: str | None = None
    created_at: datetime
    lines: list[OrderLineOut]

    model_config = {"from_attributes": True}


class AdminOrderOut(BaseModel):
    """An order as the administrators see it: whose it is, which shop must fulfil it, and all the details."""

    id: UUID
    user_id: UUID
    store_id: UUID | None = None
    store_name: str | None = None
    dealer_name: str
    total_uzs: int
    status: str
    delivery_address: str | None = None
    phone: str | None = None
    payment_method: str | None = None
    payment_status: PaymentStatusOut = "unpaid"
    cancelled_by: str | None = None
    cancel_reason: str | None = None
    created_at: datetime
    lines: list[OrderLineOut]


class OrderOut(BaseModel):
    id: UUID
    user_id: UUID
    dealer_name: str
    total_uzs: int
    status: str
    delivery_address: str | None = None
    phone: str | None = None
    payment_method: str | None = None
    payment_status: PaymentStatusOut = "unpaid"
    cancelled_by: str | None = None
    cancel_reason: str | None = None
    created_at: datetime
    lines: list[OrderLineOut]

    model_config = {"from_attributes": True}
