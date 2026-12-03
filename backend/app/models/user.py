from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Index, Integer, String, func, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("language IN ('uz','ru','en')", name="ck_users_language"),
        Index("ix_users_is_guest", "id", postgresql_where=text("is_guest")),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        index=True,
    )
    phone: Mapped[str | None] = mapped_column(
        String(20),
        unique=True,
        nullable=True,
        index=True,
    )
    username: Mapped[str | None] = mapped_column(
        String(50),
        unique=True,
        nullable=True,
        index=True,
    )
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # "Sign in with Google": the token's `sub` is Google's stable account id and
    # is what we look the user up by. The email is kept for display/contact
    # only -- it is never used to match or merge accounts.
    google_sub: Mapped[str | None] = mapped_column(
        String(255),
        unique=True,
        nullable=True,
        index=True,
    )
    # "Sign in with Apple": the identity token's `sub`, same rules as
    # google_sub. Apple's email may be a private-relay address.
    apple_sub: Mapped[str | None] = mapped_column(
        String(255),
        unique=True,
        nullable=True,
        index=True,
    )
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Only admins may remove shared library content (e.g. uploaded wallpapers)
    is_admin: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    # Interface language the person chose (uz / ru / en)
    language: Mapped[str] = mapped_column(
        String(5), default="uz", server_default="uz", nullable=False
    )
    # Guest mode (spec 2026-11-20): a row the app opened without sign-up.
    # It has no phone/username/sub; a sign-in upgrades it in place or merges
    # it into an existing account. Counts of "users" filter `NOT is_guest`.
    is_guest: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    # Written on /auth/guest and /auth/refresh; stale guests are cleaned up by it.
    last_seen_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # When the row became a real account (plain sign-up or a guest upgrade).
    registered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Sits in every token as `tv`; raising it ends all tokens issued before
    # (password reset, phone change). See core.security.is_current_token_version.
    token_version: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    # Relationships
    apartments: Mapped[list["Apartment"]] = relationship(  # noqa: F821
        "Apartment",
        back_populates="user",
        cascade="all, delete-orphan",
        lazy="select",
    )
    leads: Mapped[list["Lead"]] = relationship(  # noqa: F821
        "Lead",
        back_populates="user",
        cascade="all, delete-orphan",
        lazy="select",
    )

    def __repr__(self) -> str:
        return f"<User id={self.id} phone={self.phone!r}>"
