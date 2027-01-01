"""Made pieces: the ``user_models`` rows of furniture built in /mebel (``mebel_part`` set).

Rooms hold these rows' ids, so a piece that is gone is emptied, never deleted: it is shown and
priced nowhere, and stands in its old places again once the project is sent to the studio anew.
"""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.model_files import model_keys
from app.core.storage import storage_key_from
from app.models.user_model import UserModel


@dataclass(frozen=True)
class MadePiece:
    """What the estimate needs of a made piece's row."""

    name: str
    price_uzs: int | None
    price_incomplete: bool
    is_empty: bool


def drop_files_after_commit(db: AsyncSession, row: UserModel) -> None:
    """Queue the files *row* has now for deletion; call it before the row names others."""
    from app.routers.admin_catalog import _delete_files_after_commit  # its imports reach the estimate, which reads this module

    keys = [*model_keys(row.storage_key, row.opt_key), row.thumb_key]
    _delete_files_after_commit(db, [storage_key_from(k) for k in keys if k], "made_furniture_file_delete_failed")


def empty_made_row(db: AsyncSession, row: UserModel) -> None:
    """Take a made piece out of every room without losing its id. Once empty, it stays as it is."""
    if row.is_empty:
        return
    drop_files_after_commit(db, row)
    row.storage_key = ""
    row.opt_key = None
    row.thumb_key = None
    row.sha256 = ""
    row.size_bytes = 0
    row.mebel_state_key = None
    row.is_empty = True
    row.version += 1
