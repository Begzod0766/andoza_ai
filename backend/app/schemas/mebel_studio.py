"""Shapes of a furniture project's model in the 3D Studio (app.routers.mebel_studio)."""
from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, TypeAdapter

Part = Literal["floor", "wall"]

# Not a rule about prices: past it the estimate's sums no longer fit their columns.
_MAX_PRICE_UZS = 10 ** 15


def _metres():
    return Field(gt=0, le=10, allow_inf_nan=False)


class StudioPieceIn(BaseModel):
    """One half of the project, an entry of the ``pieces`` form field (a JSON list)."""

    part: Part
    name: str = Field(min_length=1, max_length=120)
    price_uzs: int | None = Field(ge=0, le=_MAX_PRICE_UZS)
    price_incomplete: bool = False
    size_w_m: float = _metres()
    size_d_m: float = _metres()
    size_h_m: float = _metres()
    has_base: bool = False


PIECES = TypeAdapter(list[StudioPieceIn])


class StudioPieceOut(BaseModel):
    model_id: UUID
    part: Part
    state_key: str | None  # None when empty
    version: int
    is_empty: bool


class StudioModelOut(BaseModel):
    pieces: list[StudioPieceOut]  # floor first; [] = never sent
