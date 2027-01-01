from __future__ import annotations

import logging
from pathlib import Path

import sentry_sdk
import structlog
from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.staticfiles import StaticFiles
from sqlalchemy.exc import DBAPIError

from app.config import settings
from app.core.media_types import register_media_types
from app.core import request_log, user_events
from app.i18n import localized, request_language, translate
from app.routers import (
    auth, apartments, rooms, room_scan_review, catalog, leads, media, estimate, draft_rooms, ai, ai_concepts,
    wallpapers, user_models, electrical, decoration, finishes, furniture_placements, room_state,
    orders, admin_orders, currency, admin_catalog, admin_materials, admin_norms, admin_products, room_share, mebel, mebel_studio, render, photo_model, seller, seller_materials, admin_moderation, usta_profile, usta_portfolio, account,
    shop_inquiries, devices, reports, waitlist, admin_request_logs, events, landing_downloads, app_version,
)


def _configure_structlog() -> None:
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.stdlib.PositionalArgumentsFormatter(),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.UnicodeDecoder(),
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )


logger = structlog.get_logger(__name__)

# Integrity errors that mean "the request named something impossible", as
# opposed to a conflict between concurrent writers (unique violations stay
# with the routers that expect them).
_CLIENT_INTEGRITY_CODES = {
    "23502",  # not_null_violation
    "23503",  # foreign_key_violation
}


def create_app() -> FastAPI:
    app = FastAPI(
        title="andoza.ai API",
        version="1.0.0",
        docs_url="/docs" if settings.API_DOCS_ENABLED else None,
        redoc_url="/redoc" if settings.API_DOCS_ENABLED else None,
        openapi_url="/openapi.json" if settings.API_DOCS_ENABLED else None,
    )

    # ------------------------------------------------------------------
    # CORS
    # ------------------------------------------------------------------
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )
    # Outermost of ours (added last): times the whole request, CORS included.
    app.add_middleware(request_log.RequestLogMiddleware)

    # ------------------------------------------------------------------
    # Routers
    # ------------------------------------------------------------------
    app.include_router(auth.router, prefix="/api/v1", tags=["auth"])
    app.include_router(apartments.router, prefix="/api/v1", tags=["apartments"])
    app.include_router(rooms.router, prefix="/api/v1", tags=["rooms"])
    app.include_router(room_scan_review.router, prefix="/api/v1", tags=["rooms"])
    app.include_router(catalog.router, prefix="/api/v1", tags=["catalog"])
    app.include_router(leads.router, prefix="/api/v1", tags=["leads"])
    app.include_router(media.router, prefix="/api/v1", tags=["media"])
    app.include_router(estimate.router, prefix="/api/v1", tags=["estimate"])
    app.include_router(estimate.estimates_router, prefix="/api/v1", tags=["estimate"])
    app.include_router(draft_rooms.router, prefix="/api/v1", tags=["draft-rooms"])
    app.include_router(ai.router, prefix="/api/v1", tags=["ai"])
    app.include_router(ai_concepts.router, prefix="/api/v1", tags=["ai"])
    app.include_router(render.router, prefix="/api/v1", tags=["render"])
    app.include_router(photo_model.router, prefix="/api/v1", tags=["photo-model"])
    app.include_router(seller.router, prefix="/api/v1", tags=["seller"])
    app.include_router(seller_materials.router, prefix="/api/v1", tags=["seller"])
    app.include_router(admin_moderation.router, prefix="/api/v1", tags=["admin-moderation"])
    app.include_router(usta_profile.router, prefix="/api/v1", tags=["usta"])
    app.include_router(usta_portfolio.router, prefix="/api/v1", tags=["usta"])
    app.include_router(usta_portfolio.public_router, prefix="/api/v1", tags=["ustalar"])
    app.include_router(account.router, prefix="/api/v1", tags=["account"])
    app.include_router(devices.router, prefix="/api/v1", tags=["devices"])
    app.include_router(reports.router, prefix="/api/v1", tags=["reports"])
    app.include_router(reports.admin_router, prefix="/api/v1", tags=["admin-reports"])
    app.include_router(shop_inquiries.router, prefix="/api/v1", tags=["shops"])
    app.include_router(shop_inquiries.seller_router, prefix="/api/v1", tags=["seller"])
    app.include_router(wallpapers.router, prefix="/api/v1", tags=["wallpapers"])
    app.include_router(user_models.router, prefix="/api/v1", tags=["user-models"])
    app.include_router(electrical.router, prefix="/api/v1", tags=["electrical"])
    app.include_router(decoration.router, prefix="/api/v1", tags=["decoration"])
    app.include_router(finishes.router, prefix="/api/v1", tags=["finishes"])
    app.include_router(furniture_placements.router, prefix="/api/v1", tags=["furniture"])
    app.include_router(room_state.router, prefix="/api/v1", tags=["room-state"])
    app.include_router(orders.router, prefix="/api/v1", tags=["orders"])
    app.include_router(admin_orders.router, prefix="/api/v1", tags=["admin-orders"])
    app.include_router(currency.router, prefix="/api/v1", tags=["currency"])
    app.include_router(app_version.router, prefix="/api/v1", tags=["app-version"])
    app.include_router(admin_catalog.router, prefix="/api/v1", tags=["admin-catalog"])
    app.include_router(admin_norms.router, prefix="/api/v1", tags=["admin-norms"])
    app.include_router(admin_materials.router, prefix="/api/v1", tags=["admin-materials"])
    app.include_router(admin_products.router, prefix="/api/v1", tags=["admin-products"])
    app.include_router(room_share.router, prefix="/api/v1", tags=["room-share"])
    app.include_router(room_share.public_router, prefix="/api/v1", tags=["room-share"])
    app.include_router(mebel.router, prefix="/api/v1", tags=["mebel"])
    app.include_router(mebel.public_router, prefix="/api/v1", tags=["mebel"])
    app.include_router(mebel_studio.router, prefix="/api/v1", tags=["mebel"])
    app.include_router(waitlist.router, prefix="/api/v1", tags=["waitlist"])
    app.include_router(waitlist.admin_router, prefix="/api/v1", tags=["admin-waitlist"])
    app.include_router(admin_request_logs.router, prefix="/api/v1", tags=["admin-request-logs"])
    app.include_router(events.router, prefix="/api/v1", tags=["events"])
    app.include_router(events.admin_router, prefix="/api/v1", tags=["admin-user-events"])
    app.include_router(landing_downloads.router, prefix="/api/v1", tags=["admin-user-events"])

    # ------------------------------------------------------------------
    # Uploaded media (wallpapers, photos) when object storage is not set up.
    # Mounted unconditionally so a library uploaded locally keeps serving
    # even after S3 credentials are added later.
    # ------------------------------------------------------------------
    media_root = Path(settings.MEDIA_ROOT)
    media_root.mkdir(parents=True, exist_ok=True)
    # .glb / .webp / .usdz with their real Content-Type, not application/octet-stream.
    register_media_types()
    app.mount(
        settings.MEDIA_URL_PREFIX,
        StaticFiles(directory=str(media_root)),
        name="media",
    )

    # ------------------------------------------------------------------
    # Startup
    # ------------------------------------------------------------------
    @app.on_event("startup")
    async def on_startup() -> None:
        _configure_structlog()

        if settings.SENTRY_DSN:
            sentry_sdk.init(
                dsn=settings.SENTRY_DSN,
                environment=settings.ENVIRONMENT,
                traces_sample_rate=0.2,
            )
        if settings.REQUEST_LOG_ENABLED:
            request_log.start_writer()
        if settings.USER_EVENTS_ENABLED:
            user_events.start_writer()

    @app.on_event("shutdown")
    async def on_shutdown() -> None:
        await request_log.stop_writer()
        await user_events.stop_writer()

    # ------------------------------------------------------------------
    # Health check
    # ------------------------------------------------------------------
    @app.get("/health", tags=["system"])
    async def health_check() -> dict:
        return {"status": "ok", "environment": settings.ENVIRONMENT}

    # ------------------------------------------------------------------
    # Exception handlers
    # ------------------------------------------------------------------
    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        detail = exc.detail
        if isinstance(detail, str) and request.headers.get("accept-language"):
            detail = translate(detail, request_language(request))
        elif isinstance(detail, dict) and isinstance(detail.get("message"), str) and request.headers.get("accept-language"):
            # A structured error ({code, message, ...}): only the sentence is for people.
            detail = {**detail, "message": translate(detail["message"], request_language(request))}
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": detail},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = []
        for error in exc.errors():
            error_dict = {
                "loc": list(error.get("loc", [])),
                "msg": str(error.get("msg", "")),
                "type": str(error.get("type", "")),
            }
            errors.append(error_dict)
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": errors},
        )

    @app.exception_handler(DBAPIError)
    async def db_error_handler(request: Request, exc: DBAPIError) -> JSONResponse:
        """A value Postgres refuses (unknown enum value, NUL byte, number or
        text too big for its column, NULL into NOT NULL, an id pointing at
        nothing) is bad input that got past the schemas: answer 422, not 500.
        Anything else is a real server fault and is re-raised as one."""
        pgcode = str(getattr(exc.orig, "pgcode", "") or "")
        if not (pgcode.startswith("22") or pgcode in _CLIENT_INTEGRITY_CODES):
            raise exc
        logger.warning("db_rejected_input", path=request.url.path, pgcode=pgcode)
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={"detail": localized(request, "Noto'g'ri qiymat yuborildi.")},
        )

    @app.exception_handler(404)
    async def not_found_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_404_NOT_FOUND,
            content={"detail": "Not found"},
        )

    return app


app = create_app()
