"""Request/response shapes for the /mebel mini-app.

Only what the engine relies on is checked here — the schema version, the
cabinet count and each cabinet's size and shelf ranges (the same limits as
frontend/src/features/mebel/engine/validate.ts). The rest of the project JSON
is the frontend's to evolve, so unknown fields are kept as they are.
"""
from __future__ import annotations

import json
import math
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_CABINETS = 30


# Size and shelf limits per cabinet type: the same as LIMITS_BY_TYPE in
# frontend/src/features/mebel/engine/validate.ts.
LIMITS_BY_TYPE: dict[str, dict[str, tuple[int, int]]] = {
    "base": {"width": (150, 1200), "height": (300, 1000), "depth": (250, 700), "shelves": (0, 4)},
    "wall": {"width": (150, 1200), "height": (300, 1000), "depth": (200, 400), "shelves": (0, 4)},
    "tall": {"width": (150, 1200), "height": (1200, 2400), "depth": (300, 650), "shelves": (0, 8)},
}


def _is_number(value: Any) -> bool:
    if not isinstance(value, (int, float)) or isinstance(value, bool):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:  # an integer past what the page can hold: it reads Infinity there
        return False


def _check_finite(value: Any) -> None:
    """Python reads NaN and Infinity in a request body; neither is JSON, and no size is one."""
    if isinstance(value, (int, float)) and not isinstance(value, bool) and not _is_number(value):
        raise ValueError("a number must be finite")
    if isinstance(value, dict):
        for v in value.values():
            _check_finite(v)
    elif isinstance(value, list):
        for v in value:
            _check_finite(v)


# The settings the engine and the settings panel read without asking whether they are there: a null
# (or a wrong shape) in one of them leaves the editor blank when the project is opened. A key left out
# is fine, the editor puts the default in (frontend/src/features/mebel/openProject.ts).
_SECTION_NUMBERS: dict[str, tuple[str, ...]] = {
    "board": ("thickness",),
    "back": ("thickness", "grooveDepth", "grooveOffset", "grooveWidth"),
    "facade": ("thickness", "gap"),
    "slide": ("narrower",),
}
_BAND_NUMBERS = ("thickness", "width")
_NUMBERS = ("railDepth", "shelfSetback", "shelfGap", "backGap", "edgeAllowance", "edgeWaste", "sheetWaste", "kerf", "trim")


def _check_numbers(where: str, section: Any, keys: tuple[str, ...]) -> None:
    if not isinstance(section, dict):
        raise ValueError(f"{where} must be an object")
    for key in keys:
        if key in section and not (_is_number(section[key]) and section[key] >= 0):
            raise ValueError(f"{where}.{key} must be a number, 0 or more")


def _check_settings(settings: Any) -> Any:
    if not isinstance(settings, dict):
        raise ValueError("settings must be an object")
    _check_numbers("settings", settings, _NUMBERS)
    for name, keys in _SECTION_NUMBERS.items():
        if name in settings:
            _check_numbers(name, settings[name], keys)
    if "edge" in settings:
        _check_numbers("edge", settings["edge"], ())
        for band in ("visible", "hidden"):
            if band in settings["edge"]:
                _check_numbers(f"edge.{band}", settings["edge"][band], _BAND_NUMBERS)
    if "sheet" in settings and settings["sheet"] is None:
        raise ValueError("sheet must be an object")
    return settings


class SheetIn(BaseModel):
    length: int = Field(ge=100, le=10000)
    width: int = Field(ge=100, le=10000)


class DefaultsIn(BaseModel):
    """The construction settings: only what the page needs to open is checked (see _check_settings),
    the rest is the frontend's."""
    model_config = ConfigDict(extra="allow")

    sheet: SheetIn | None = None

    @model_validator(mode="before")
    @classmethod
    def _opens(cls, value: Any) -> Any:
        return _check_settings(value)


class CabinetIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=64)
    # A cabinet saved before types existed is a base cabinet.
    type: Literal["base", "wall", "tall"] = "base"
    width: int
    height: int
    depth: int
    shelves: int
    doors: int | None = Field(default=None, ge=0, le=2)
    drawers: int | None = Field(default=None, ge=0, le=4)
    # the side a single door hangs on, seen from the front
    hinge: Literal["left", "right"] | None = None

    @model_validator(mode="before")
    @classmethod
    def _opens(cls, value: Any) -> Any:
        if isinstance(value, dict):
            if "position" in value:
                place = value["position"]
                if not isinstance(place, dict) or not all(_is_number(place.get(axis)) for axis in ("x", "z")):
                    raise ValueError("position must hold x and z")
            if "overrides" in value:
                _check_settings(value["overrides"])
        return value

    @model_validator(mode="after")
    def _fits_its_type(self) -> "CabinetIn":
        if self.drawers and self.type != "base":
            raise ValueError("only a base cabinet has drawers")
        for field, (lo, hi) in LIMITS_BY_TYPE[self.type].items():
            value = getattr(self, field)
            if not lo <= value <= hi:
                raise ValueError(f"{field} {value} is outside {lo}-{hi} for a {self.type} cabinet")
        return self


MAX_FREE_PARTS = 100
MAX_FREE_PIECES = 1000

Band = Literal["visible", "hidden"] | None


class FreePartEdges(BaseModel):
    L1: Band
    L2: Band
    W1: Band
    W2: Band


class FreePartIn(BaseModel):
    """A part entered by hand, belonging to no cabinet: the same limits as the engine."""
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=16)
    name: str = Field(min_length=1, max_length=60)
    length: int = Field(ge=10, le=3000)
    width: int = Field(ge=10, le=3000)
    qty: int = Field(ge=1, le=100)
    material: Literal["board", "back", "facade"]
    grain: Literal["length", "none"]
    edges: FreePartEdges


class ProjectData(BaseModel):
    model_config = ConfigDict(extra="allow")

    schemaVersion: Literal[1]
    defaults: DefaultsIn
    cabinets: list[CabinetIn] = Field(max_length=MAX_CABINETS)
    # saved before free parts existed: none
    freeParts: list[FreePartIn] = Field(default_factory=list, max_length=MAX_FREE_PARTS)

    @model_validator(mode="before")
    @classmethod
    def _numbers_are_numbers(cls, value: Any) -> Any:
        _check_finite(value)
        return value

    @model_validator(mode="after")
    def _not_empty(self) -> "ProjectData":
        if not self.cabinets and not self.freeParts:
            raise ValueError("a project needs a cabinet or a free part")
        if sum(f.qty for f in self.freeParts) > MAX_FREE_PIECES:
            raise ValueError(f"at most {MAX_FREE_PIECES} free pieces")
        return self


# The number of the workshop rules a job was cut by (frontend: engine/rules/workshop.ts), kept in the
# project's own JSON under this key. Only "Kesildi" writes it: a page neither sees nor sends it in `data`.
CUT_RULES = "cutRules"


# Beside them, the layout the job was sawn by (NestResult[] in frontend/src/features/mebel/engine/model.ts).
CUT_LAYOUT = "cutLayout"
# The largest project the editor takes gives about 0.4 MB.
MAX_CUT_LAYOUT_BYTES = 1_000_000


def split_cut(data: dict) -> tuple[dict, dict]:
    """A stored project's JSON as the page knows it, and what is kept beside it of its "Kesildi": the
    rules and the layout it was cut by, those that are there."""
    kept = {k: data[k] for k in (CUT_RULES, CUT_LAYOUT) if data.get(k) is not None}
    return {k: v for k, v in data.items() if k not in (CUT_RULES, CUT_LAYOUT)}, kept


class ProjectIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    data: ProjectData
    # The `updated_at` of the copy the edits were made on. When the project has changed since, the
    # save is refused (409) and nothing is written. Absent (a page opened before this): no check.
    expected_updated_at: datetime | None = None


class ProjectSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    updated_at: datetime
    # What tells two projects of the same name apart on the list: counted from the stored JSON.
    cabinets: int = 0
    free_parts: int = 0
    cut_at: datetime | None = None

    @model_validator(mode="before")
    @classmethod
    def _count(cls, value):
        # From an ORM row or a dict alike: every declared field as given, the counts from `data`.
        get = value.get if isinstance(value, dict) else (lambda k, d=None: getattr(value, k, d))
        data = get("data")
        if not isinstance(data, dict):
            return value
        skip = ("cabinets", "free_parts", "has_workshop_link", "cut_rules", "cut_layout")
        fields = {k: get(k) for k in cls.model_fields if k not in skip and get(k) is not None}
        out = {**fields, "cabinets": len(data.get("cabinets") or []), "free_parts": len(data.get("freeParts") or [])}
        if "has_workshop_link" in cls.model_fields:
            # The editor only needs to know a link exists; the token itself comes from POST …/workshop-link
            out["has_workshop_link"] = bool(get("workshop_token"))
        if "cut_rules" in cls.model_fields:
            out["data"], kept = split_cut(data)
            out["cut_rules"], out["cut_layout"] = kept.get(CUT_RULES), kept.get(CUT_LAYOUT)
        return out


class ProjectOut(ProjectSummary):
    data: dict
    schema_version: int
    created_at: datetime
    has_workshop_link: bool = False
    # None on a cut job: cut before the rules had numbers, or from a page opened before that
    cut_rules: int | None = None
    # None on a cut job: cut before the layout was kept, by a page that sends none, or too large to keep
    cut_layout: list[dict] | None = None


class WorkshopLinkOut(BaseModel):
    token: str


class PublicMebelProjectOut(BaseModel):
    """What a scanned label may see: the name, the construction JSON, and whether the job is cut and
    by which rules, so its drawings are the ones it was cut by. No ids, owner, timestamps or prices
    (those live in the price book, which is never returned)."""
    name: str
    data: dict
    cut: bool
    cut_rules: int | None = None


MAX_OFFCUTS = 500


class OffcutIn(BaseModel):
    """An offcut entered by hand or left by a job's layout: a sawn board rectangle."""
    model_config = ConfigDict(populate_by_name=True)

    material: Literal["board", "back", "facade"]
    material_id: str | None = Field(default=None, alias="materialId", max_length=64)
    # to 0.1 mm: HDF is sold in 2.5 mm too
    thickness: Decimal = Field(ge=1, le=50, max_digits=3, decimal_places=1)
    # as long as a sheet can be
    length: int = Field(ge=200, le=10000)
    width: int = Field(ge=200, le=10000)


class OffcutOut(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True, serialize_by_alias=True)

    id: uuid.UUID
    material: str
    material_id: str | None = Field(default=None, serialization_alias="materialId")
    thickness: float
    length: int
    width: int
    source_project_id: uuid.UUID | None = None
    created_at: datetime


class CutIn(BaseModel):
    """What "Kesildi" moves: the store offcuts the layout cut from, and the offcuts it leaves."""
    used: list[uuid.UUID] = Field(default_factory=list, max_length=MAX_OFFCUTS)
    produced: list[OffcutIn] = Field(default_factory=list, max_length=MAX_OFFCUTS)
    # The `updated_at` of the copy the layout was made from; as in ProjectIn.
    expected_updated_at: datetime | None = None
    # The number of the rules the page drew the job by. Absent (a page opened before this): the old ones.
    rules: int | None = Field(default=None, ge=1, le=1000)
    # The layout on the page, to go on showing what was sawn. One that cannot be kept is left out: the
    # job is cut all the same.
    layout: list[dict[str, Any]] | None = None

    @field_validator("layout", mode="before")
    @classmethod
    def _layout_that_can_be_kept(cls, value):
        if not isinstance(value, list) or not value or not all(isinstance(board, dict) for board in value):
            return None
        try:
            _check_finite(value)
            size = len(json.dumps(value, separators=(",", ":")))
        except (ValueError, RecursionError):
            return None
        return value if size <= MAX_CUT_LAYOUT_BYTES else None


# The band's own price per metre, in a price book since 2027-01.
BAND_PRICES = "bandPerMeter"


class PriceBookData(BaseModel):
    model_config = ConfigDict(extra="allow")

    markupPercent: float = Field(default=0, ge=0, le=300)


class SuggestIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


class PriceBookIn(BaseModel):
    data: PriceBookData
