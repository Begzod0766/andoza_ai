from __future__ import annotations

import hashlib
import re

from typing import List, Optional

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Fixed origins used by WebView-based native app shells (Capacitor/WKWebView).
# These are always CORS-allowed (see Settings.CORS_ORIGINS below) and are also
# used by the auth router to decide whether a request came from the native
# app (which needs JWTs in the response body) vs. a browser (cookies only).
NATIVE_APP_ORIGINS = frozenset({"capacitor://localhost", "http://localhost"})

# .env.example's SECRET_KEY starts with this; the settings refuse it.
_SECRET_KEY_PLACEHOLDER_PREFIX = "change-me"
# sha256 of keys that were published in the repository (refused too).
_LEAKED_SECRET_KEY_SHA256 = frozenset({
    "c7d2684786ae28410edeb01a8931451f23956c75755c19cc8b57ce9a65663b04",
})


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ------------------------------------------------------------------ #
    # Database
    # ------------------------------------------------------------------ #
    DATABASE_URL: str  # postgresql+asyncpg://user:pass@host/db

    # ------------------------------------------------------------------ #
    # Redis / Celery
    # ------------------------------------------------------------------ #
    REDIS_URL: str = "redis://localhost:6379/0"

    # ------------------------------------------------------------------ #
    # JWT / Auth
    # ------------------------------------------------------------------ #
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # "Sign in with Google": OAuth client IDs whose ID tokens we accept
    # (comma-separated). An ID token's `aud` must be one of these. The Android
    # app requests its token with the WEB client ID as serverClientId, so the
    # web ID covers web + Android; the iOS app's tokens carry the iOS client ID.
    # Client IDs are public (they ship inside the apps), so the production ones
    # are the default. Set it empty to turn Google sign-in off (503).
    GOOGLE_CLIENT_IDS: str = (
        "632412937266-ruq48osgghaa4jn0fk8vjd7mr270ccb0.apps.googleusercontent.com,"
        "632412937266-nb16ekesaj9ubuahnmio29187nu5uhre.apps.googleusercontent.com"
    )

    @property
    def GOOGLE_CLIENT_ID_LIST(self) -> List[str]:
        return [c.strip() for c in self.GOOGLE_CLIENT_IDS.split(",") if c.strip()]

    # "Sign in with Apple": accepted `aud` values of Apple identity tokens
    # (comma-separated). For the native iOS app that is its bundle id
    # (uz.andozaai.app). A web Services ID can be added here later. Empty =
    # Apple sign-in off (503).
    APPLE_CLIENT_IDS: str = "uz.andozaai.app"

    @property
    def APPLE_CLIENT_ID_LIST(self) -> List[str]:
        return [c.strip() for c in self.APPLE_CLIENT_IDS.split(",") if c.strip()]

    # Push notifications: path to the Firebase service-account JSON (mounted
    # as a file, never committed). Empty or missing file = pushes are off.
    FIREBASE_CREDENTIALS_FILE: str = ""

    # Read-only secret volume mounted exclusively by the default worker.
    # Neither store uses the push credentials or the mobile signing account.
    APPLE_REPORTS_FILE: str = "/run/store-reports/store-apple.json"
    PLAY_REPORTS_FILE: str = "/run/store-reports/store-play.json"

    # Admin notifications in Telegram (app/services/admin_notify.py): a new shop
    # application, uploaded products, a new order... Either empty = off.
    TELEGRAM_ADMIN_BOT_TOKEN: str = ""
    TELEGRAM_ADMIN_CHAT_ID: str = ""
    # Seconds a burst of events of one kind (one shop's uploads) is collected
    # before it goes out as one message.
    ADMIN_NOTIFY_DEBOUNCE_S: int = 180

    # ------------------------------------------------------------------ #
    # SMS Gateway  (Eskiz or Playmobile)
    # ------------------------------------------------------------------ #
    SMS_PROVIDER: str = "eskiz"        # "eskiz" | "playmobile"
    SMS_SENDER_ID: str = "AndozaAI"

    # Eskiz credentials
    ESKIZ_EMAIL: str = ""
    ESKIZ_PASSWORD: str = ""

    # Playmobile credentials
    PLAYMOBILE_URL: str = "https://send.smsxabar.uz/broker-api/send"
    PLAYMOBILE_LOGIN: str = ""
    PLAYMOBILE_PASSWORD: str = ""

    # ------------------------------------------------------------------ #
    # S3-compatible object storage
    # ------------------------------------------------------------------ #
    S3_BUCKET: str = "andoza-ai-media"
    S3_REGION: str = "us-east-1"
    S3_ACCESS_KEY: str = ""
    S3_SECRET_KEY: str = ""
    # Leave blank to use AWS S3; set to e.g. https://s3.uz for MinIO/local
    S3_ENDPOINT_URL: str = ""

    # ------------------------------------------------------------------ #
    # Local media storage
    #
    # Used whenever S3 credentials are absent, so a fresh checkout can accept
    # uploads without any cloud setup. Files are served from MEDIA_URL_PREFIX.
    # Keep MEDIA_ROOT on a mounted volume — it holds user uploads.
    # ------------------------------------------------------------------ #
    MEDIA_ROOT: str = "/app/media"
    MEDIA_URL_PREFIX: str = "/media"

    # Absolute public origin the API is reachable at, e.g.
    # "https://andozaai.uz". Optional escape hatch: when set, media
    # URLs are built from it instead of from the incoming request, so they are
    # correct no matter what the proxy forwards. Leave empty to derive the
    # origin from the request (see app/core/storage.py::absolute_media_url).
    PUBLIC_BASE_URL: str = ""

    @property
    def s3_configured(self) -> bool:
        """True when object storage is usable; otherwise uploads go to disk.

        Placeholder values from `.env.example` ("your-access-key") count as
        unconfigured — uploading against them fails with a confusing 502.
        """
        key = self.S3_ACCESS_KEY.strip()
        secret = self.S3_SECRET_KEY.strip()
        if not key or not secret:
            return False
        return not key.startswith("your-") and not secret.startswith("your-")

    # ------------------------------------------------------------------ #
    # Observability
    # ------------------------------------------------------------------ #
    SENTRY_DSN: Optional[str] = None
    # The Sentry issues page, e.g. https://andoza.sentry.io/issues/ — the
    # request log links a 5xx to `?query=request_id:<id>` there. Unset: no link.
    SENTRY_ISSUES_URL: Optional[str] = None
    # Request log (spec 2026-12-05-sorovlar-jurnali): every /api/ request's
    # route template, status and duration, kept REQUEST_LOG_RETENTION_DAYS.
    REQUEST_LOG_ENABLED: bool = True
    REQUEST_LOG_RETENTION_DAYS: int = 14
    # Studio user events (spec 2026-12-09-studio-user-events): named, PII-free
    # actions from the web Studio, kept USER_EVENTS_RETENTION_DAYS.
    USER_EVENTS_ENABLED: bool = True
    USER_EVENTS_RETENTION_DAYS: int = 90

    # ------------------------------------------------------------------ #
    # Rate limiting / OTP caps
    # ------------------------------------------------------------------ #
    TRUST_PROXY_HEADERS: bool = False
    OTP_GLOBAL_DAILY_LIMIT: int = 2000

    # ------------------------------------------------------------------ #
    # Guest mode (spec 2026-11-20): POST /auth/guest opens a session with no
    # sign-up. Off by default. Leave TRUST_PROXY_HEADERS off: in production
    # uvicorn's --proxy-headers already makes request.client.host the real
    # client IP, while the flag would trust the client-written first
    # X-Forwarded-For entry and let it dodge the per-IP limits. Before turning
    # guests on, check that two networks give two IPs (docs/CONFIGURATION.md).
    # ------------------------------------------------------------------ #
    GUEST_MODE_ENABLED: bool = False
    GUEST_REFRESH_TOKEN_EXPIRE_DAYS: int = 90
    GUEST_IP_RATE_LIMIT: int = 30          # guests per IP per hour
    GUEST_INSTALL_RATE_LIMIT: int = 3      # guests per app install per day
    GUEST_GLOBAL_DAILY_LIMIT: int = 5000   # guests in all per day
    GUEST_CLEANUP_EMPTY_DAYS: int = 14     # idle guest with no room
    GUEST_CLEANUP_IDLE_DAYS: int = 100     # any idle guest

    # ------------------------------------------------------------------ #
    # Mobile app update policy (GET /api/v1/app/version, spec
    # andoza_ai_mobile docs/superpowers/specs/2026-12-17-app-update-prompt-design.md).
    # MIN: an installed app below it shows a blocking "update" screen.
    # LATEST (optional): the iPhone app's "new version" prompt uses it instead
    # of the App Store lookup. "X.Y" or "X.Y.Z"; empty = not set (no forcing).
    # ------------------------------------------------------------------ #
    APP_MIN_VERSION_IOS: str = ""
    APP_MIN_VERSION_ANDROID: str = ""
    APP_LATEST_VERSION_IOS: str = ""
    APP_LATEST_VERSION_ANDROID: str = ""

    # ------------------------------------------------------------------ #
    # AI features
    # ------------------------------------------------------------------ #
    AI_FEATURES_ENABLED: bool = False

    # ------------------------------------------------------------------ #
    # Presentation demo stores (app/seed_demo_stores.py)
    # ------------------------------------------------------------------ #
    # On: the deploy seeds the demo stores once, into a database that has none
    # yet and has never had them removed. docker-compose.prod.yml turns it on.
    DEMO_STORES: bool = False
    # OpenAI-compatible LLM provider — see app/services/llm.py.
    # Leave OPENAI_BASE_URL empty for api.openai.com; point it at another
    # OpenAI-compatible endpoint to switch providers, e.g. Google Gemini:
    #   OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
    #   OPENAI_API_KEY=<Gemini key>  AI_MODEL_*=gemini-2.5-flash
    OPENAI_API_KEY: str = ""
    OPENAI_BASE_URL: str = ""
    AI_MODEL_BUILDER: str = "gpt-4-turbo"
    AI_MODEL_EXPLAINER: str = "gpt-4-mini"
    # Reads photos (room finish analysis). Empty = a cheap default of the active provider.
    AI_MODEL_VISION: str = ""
    # A new or re-pictured shop wallpaper/floor is described for the AI designer in the background
    # (app.tasks.product_describe): colours from the pixels always; its pattern by one paid vision call
    # only when this is on (the owner decides; the backfill script has its own --vision).
    AI_DESCRIBE_VISION: bool = False

    # Market prices — Gemini with Google Search finds a shop's real price for a
    # material (app/services/market_prices.py). Off until a billing-enabled key
    # is set: Google does not offer Search grounding on the free tier. The
    # estimate works without it, from catalog prices.
    MARKET_PRICES_ENABLED: bool = False
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.8-flash"
    # Refreshes (not lookups) a user may ask for per day, and how long a found
    # price is reused before the web is searched again.
    MARKET_PRICES_DAILY_LIMIT: int = 10
    MARKET_PRICE_CACHE_DAYS: int = 5
    # Most lines looked up per refresh (each is one billed search on a cache miss).
    MARKET_PRICE_MAX_LINES: int = 15
    # A found price more than this many times above or below the catalog price is
    # distrusted and ignored: it is probably another product or a mis-read page.
    MARKET_PRICE_MAX_DEVIATION: float = 3.0

    # Tripo — 3D model from a photo (pay as you go, 1 credit = $0.01; a textured
    # model is ~30 credits). MODEL_FROM_PHOTO_DAILY_LIMIT caps each user's models
    # per day (0 turns the feature off). TRIPO_MODEL must be one of the ids Tripo
    # lists as allowed — its docs name "tripo-v3.1", which the API rejects.
    TRIPO_API_KEY: str = ""
    TRIPO_API_URL: str = "https://openapi.tripo3d.ai/v3"
    TRIPO_MODEL: str = "v3.1-20260211"
    # Most triangles a built model may have (0 = Tripo's own adaptive count, which
    # for a textured chair came out at 1.4 million triangles / 44 MB). 50 000 is
    # Tripo's own figure for game-ready assets and looks the same at room scale.
    TRIPO_FACE_LIMIT: int = 50000
    MODEL_FROM_PHOTO_DAILY_LIMIT: int = 10

    # MyArchitectAI — photorealistic renders of a studio screenshot. Every call
    # is billed to this one key, so RENDER_DAILY_LIMIT caps each user's renders
    # per day (0 turns the feature off). Render, relight and 4K each count one, and
    # the 360 button renders at once, so one room is several calls: 30 a day.
    MYARCHITECT_API_KEY: str = ""
    MYARCHITECT_API_URL: str = "https://api.myarchitectai.com/v1"
    RENDER_DAILY_LIMIT: int = 30
    # Each "design from an inspiration image" is one paid vision call; this caps a
    # user's tries per day, in its own pool (not the text designer's).
    IMAGE_DESIGN_DAILY_LIMIT: int = 10
    # «3 variantli dizayn» (spec 2026-12-18 «AI o'zi chizgan ilhom»): one tap = 1 text + 3 image +
    # 3 vision calls, counted once in its own pool. 0 turns it off: the panel gives the single design.
    AI_CONCEPT_DAILY_LIMIT: int = 5
    # The model that draws the inspiration pictures: an OpenAI image model (gpt-image-*) on
    # OPENAI_API_KEY, or a Gemini one (gemini-*-image, imagen-*) on GEMINI_API_KEY.
    AI_IMAGE_MODEL: str = "gpt-image-2"
    # OpenAI's low | medium | high (ignored by Gemini).
    AI_IMAGE_QUALITY: str = "low"
    # Days a set and its pictures are kept.
    AI_INSPIRATION_RETENTION_DAYS: int = 30

    # ------------------------------------------------------------------ #
    # Application
    # ------------------------------------------------------------------ #
    ENVIRONMENT: str = "development"
    # Interactive API docs (/docs, /redoc, /openapi.json). They list every
    # endpoint and schema, admin ones included: set false on a public server.
    API_DOCS_ENABLED: bool = True
    CORS_ORIGINS_STR: str = "http://localhost:3000,http://localhost:5173,http://localhost:8081,http://localhost:8082"

    @property
    def CORS_ORIGINS(self) -> List[str]:
        raw = self.CORS_ORIGINS_STR.strip()
        if raw.startswith("["):
            import json
            origins = json.loads(raw)
        else:
            origins = [o.strip() for o in raw.split(",") if o.strip()]
        # Native mobile app WebView origins (Capacitor / WKWebView) must always
        # be allowed, independent of the deployment's CORS_ORIGINS_STR — the
        # browser/WebView enforces CORS on these fixed origins.
        for origin in NATIVE_APP_ORIGINS:
            if origin not in origins:
                origins.append(origin)
        return origins

    # ------------------------------------------------------------------ #
    # Validators
    # ------------------------------------------------------------------ #
    @field_validator(
        "APP_MIN_VERSION_IOS",
        "APP_MIN_VERSION_ANDROID",
        "APP_LATEST_VERSION_IOS",
        "APP_LATEST_VERSION_ANDROID",
    )
    @classmethod
    def _app_version_format(cls, v: str) -> str:
        v = (v or "").strip()
        if v and not re.fullmatch(r"\d+(\.\d+){1,2}", v):
            raise ValueError(f"app version must look like 1.0 or 1.0.10, got {v!r}")
        return v

    @field_validator("SECRET_KEY")
    @classmethod
    def require_real_secret_key(cls, value: str) -> str:
        """Refuse a key anyone could know: shorter than 32 characters, or the
        placeholder from .env.example (the repository is public). Generate one
        with `openssl rand -hex 32`."""
        if (
            len(value) < 32
            or value.lower().startswith(_SECRET_KEY_PLACEHOLDER_PREFIX)
            or hashlib.sha256(value.encode()).hexdigest() in _LEAKED_SECRET_KEY_SHA256
        ):
            raise ValueError(
                "SECRET_KEY is a placeholder or shorter than 32 characters; "
                "generate one with: openssl rand -hex 32"
            )
        return value

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def ensure_async_driver(cls, value: str) -> str:
        """Ensure the URL uses the asyncpg driver."""
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+asyncpg://", 1)
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+asyncpg://", 1)
        return value


settings = Settings()  # type: ignore[call-arg]
