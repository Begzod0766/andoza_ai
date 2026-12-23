from __future__ import annotations

from datetime import datetime
import math
from typing import Literal
from uuid import UUID
import uuid

from pydantic import BaseModel, Field, model_serializer, model_validator

from app.services.floor_polygon import clean_floor_polygon, lines_up
from app.services.room_type import ROOM_TYPES  # noqa: F401  (re-exported for callers)

RoomType = Literal[
    "mehmonxona", "yotoqxona", "bolalar", "oshxona", "kabinet", "hammom", "balkon", "dahliz", "ofis", "sinf",
]


MAX_SILL_M = 6.0  # = the max ceiling_h; the room's own ceiling is the real limit


class WallElement(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), description="Unique opening identifier")
    type: Literal["eshik", "deraza", "balkon"]
    width: float = Field(ge=0.3, le=5.0)
    height: float = Field(ge=0.3, le=3.5)
    # Up to the highest ceiling a room may have (RoomCreate.ceiling_h le=6.0):
    # a clerestory window just under a 4.4 m ceiling has a ~3.6 m sill (prod,
    # 2026-12-11). The real bound is the room's own ceiling — RoomCreate checks
    # (and on create fits) `sill_height + height <= ceiling_h`.
    sill_height: float = Field(default=0.0, ge=0.0, le=MAX_SILL_M)
    # Where the opening's CENTRE sits along the wall, as a 0..1 fraction of the
    # wall's length, measured from `vertices[i]` toward `vertices[i + 1]` —
    # i.e. from `walls[i]`'s own start corner (see RoomGeometry.vertices below).
    # 0.0 = centred on the start corner, 0.5 = centred on the wall, 1.0 = on the
    # end corner.
    #
    # CENTRE, not left edge. Both ends of the wire have to agree on this or a
    # 900 mm door lands 450 mm from where it was measured, so, explicitly:
    #   * `room_scan_converter.convert_captured_room` writes the scanned
    #     surface's centre;
    #   * the studio store (`frontend/src/store/roomStore.ts`) keeps its own
    #     millimetre `position` as the opening's LEFT EDGE and converts at the
    #     API boundary (`apiPositionToStoreMm` / `storeElementToApiPosition` in
    #     `frontend/src/lib/wallPositions.ts`) — a store value is never a
    #     `WallElement.position` and vice versa;
    #   * the Flutter mirror (`lib/features/room_scan/room_scan_converter.dart`)
    #     writes the centre too.
    #
    # Centre rather than left edge because it stays meaningful at the ends of
    # the range: an opening straddling a corner, or one wider than its wall,
    # still has exactly one centre, whereas the valid left-edge fractions shrink
    # to [0, 1 - width/length] and empty out entirely once the opening is wider
    # than the wall — a stored 1.0 would then mean "wholly off the wall".
    position: float = Field(default=0.5, ge=0.0, le=1.0)
    # Window type picked in the studio (see frontend windowStyles catalog).
    # Free-form on purpose: the catalog grows in the client, and an unknown id
    # simply falls back to the default sash layout there.
    style_id: str | None = Field(default=None, max_length=40)
    # Casement leaves for a window without an explicit style.
    sashes: int | None = Field(default=None, ge=1, le=2)
    # ── Door type and swing, from the mobile AR scanner (andoza_ai_mobile #112).
    # All optional: rooms saved before these existed carry none, and the studio
    # then draws its old default (one leaf, hung on the left as seen from inside,
    # opening into the room).
    #
    # `hinge` is stated along the WALL'S OWN position axis, not as left/right,
    # because left/right depends on which side you stand and on which way the
    # outline winds; start/end does not:
    #   * "start" — the jamb nearer `vertices[i]` (position 0);
    #   * "end"   — the jamb nearer `vertices[i + 1]`.
    # For a sliding door it is the side the leaf slides toward. The studio turns
    # it into its own left/right per wall (frontend/src/lib/doorKinds.ts).
    open_angle: int | None = Field(default=None, ge=0, le=110)
    door_kind: Literal["opening", "hinged", "double_hinged", "sliding", "double_sliding"] | None = None
    hinge: Literal["start", "end"] | None = None
    # in = opens into this room, out = away from it, both = double-acting.
    swing: Literal["in", "out", "both"] | None = None
    # ── A shop's door or window picked for this opening in the Studio («Do'kondan tanlang»,
    # 2026-12-14): the product (a `materials` row of category eshik, or deraza for a window or a
    # balcony door) the estimate prices by the piece, and its photo the Studio draws on the leaf
    # or in the window. Both absent on an opening with a built-in style.
    shop_material_id: str | None = Field(
        default=None, pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    shop_photo_url: str | None = Field(default=None, max_length=500, pattern=r"^(https?://|/)\S+$")

    @model_validator(mode="after")
    def _door_fields_only_on_doors(self) -> "WallElement":
        # A window has no leaf to hang or swing: drop door-only details rather
        # than reject the whole room for them. Balcony doors keep theirs.
        if self.type == "deraza":
            self.open_angle = None
            self.door_kind = None
            self.hinge = None
            self.swing = None
        return self


class Wall(BaseModel):
    id: str
    # A wall of a room's outline. A polygon room can have a short jog — the
    # cut a neighbour gets when a room grows into it is as deep as the push —
    # so only a sliver is refused here. A wall added on its own (WallCreate)
    # keeps the half-metre minimum.
    length: float = Field(gt=0.05, lt=25.0)
    elements: list[WallElement] = []


class WallCreate(BaseModel):
    """Body of POST /rooms/{id}/walls; the id is generated when not given."""

    id: str | None = None
    length: float = Field(gt=0.5, lt=25.0)
    elements: list[WallElement] = []


class WallUpdate(BaseModel):
    """Body of PATCH /rooms/{id}/walls/{wall_id}: only what is sent changes."""

    length: float | None = Field(default=None, gt=0.5, lt=25.0)
    elements: list[WallElement] | None = None


class RoomGeometry(BaseModel):
    # Minimum 3 walls.  Legacy rectangular rooms use exactly 4 walls
    # (index 0=A, 1=B, 2=C, 3=D).  N-wall polygon rooms may have more.
    walls: list[Wall] = Field(min_length=3)
    # Ordered polygon vertices in the floor plane (metres, counter-clockwise).
    # For legacy 4-wall rooms, auto-populated from walls[0].length × walls[1].length
    # by _normalize_polygon so callers don't need to supply them.
    vertices: list[tuple[float, float]] | None = None
    # The floor's own outline as RoomPlan measured it (iOS 17 `floors`): metres,
    # in the frame of `vertices`. Optional, from LiDAR scans only. When present
    # the floor (and ceiling) area comes from it — an L-shaped room whose wall
    # loop was traced badly still gets its real area — and the Studio draws the
    # floor and ceiling from it. A polygon that is not a simple 1..400 m²
    # outline lining up with the walls is dropped here, never refused
    # (app/services/floor_polygon.py). Left out of model_dump when absent, so
    # rooms without one are stored exactly as before.
    floor_polygon: list[tuple[float, float]] | None = None

    @model_validator(mode="after")
    def _normalize_polygon(self) -> "RoomGeometry":
        """Auto-compute rectangular vertices for legacy 4-wall rooms, and make a
        polygon room's wall lengths agree with its outline."""
        if self.vertices is None and len(self.walls) == 4:
            a = self.walls[0].length
            b = self.walls[1].length
            self.vertices = [(0.0, 0.0), (a, 0.0), (a, b), (0.0, b)]
        else:
            sync_wall_lengths_to_vertices(self)
        if self.floor_polygon is not None:
            floor = clean_floor_polygon(self.floor_polygon)
            self.floor_polygon = floor if floor and lines_up(floor, self.vertices) else None
        return self

    @model_serializer(mode="wrap")
    def _omit_absent_floor(self, handler):
        data = handler(self)
        if isinstance(data, dict) and data.get("floor_polygon") is None:
            data.pop("floor_polygon", None)
        return data


# How far an opening's top may poke above the ceiling before it counts —
# the tolerance the old strict check used.
_HEIGHT_SLACK_M = 0.01
_MIN_OPENING_M = 0.3  # WallElement's own minimum width / height


def fit_openings(geometry: RoomGeometry, ceiling_h: float) -> None:
    """Make every opening fit its room, in place, instead of refusing the room.

    Used where a room is created from measured data — RoomCreate (the phone's
    scan / drawing / wizard, the Studio's new room) and the room-scan upload,
    which re-converts the raw scan. A PATCH of an existing room does NOT call
    it: there a value that does not fit is a mistake the editor should see, so
    ``compute_metrics`` keeps refusing it.

    * An opening taller than the room (``height + sill_height`` over the
      ceiling) is cut to the ceiling. If its sill leaves less than the minimum
      opening, the sill is lowered so that ``_MIN_OPENING_M`` still fits.
    * Openings that together cover more than their wall (the check in
      ``compute_metrics``) are first narrowed to the wall's length, then shrunk
      in proportion, and only if that still cannot fit — a wall too short for
      even minimum-size openings — the largest are dropped. Such an opening was
      pinned to the wrong wall by the scan; keeping the room matters more.

    A room that already fits is left exactly as sent.
    """
    for wall in geometry.walls:
        for el in wall.elements:
            _fit_height(el, ceiling_h)
        _fit_area(wall, ceiling_h)


def _fit_height(el: WallElement, ceiling_h: float) -> None:
    if el.height + el.sill_height <= ceiling_h + _HEIGHT_SLACK_M:
        return
    if el.sill_height > ceiling_h - _MIN_OPENING_M:
        el.sill_height = max(0.0, ceiling_h - _MIN_OPENING_M)
    el.height = max(_MIN_OPENING_M, min(el.height, ceiling_h - el.sill_height))


def _elements_area(wall: Wall) -> float:
    return sum(el.width * el.height for el in wall.elements)


def _fit_area(wall: Wall, ceiling_h: float) -> None:
    wall_area = wall.length * ceiling_h
    if _elements_area(wall) <= wall_area:
        return
    for el in wall.elements:
        el.width = max(_MIN_OPENING_M, min(el.width, wall.length))
    total = _elements_area(wall)
    if total > wall_area:
        # A hair under the exact ratio, so float rounding cannot leave the
        # sum a few ulps over and drop an opening below for nothing.
        scale = wall_area / total * 0.999
        for el in wall.elements:
            el.width = max(_MIN_OPENING_M, el.width * scale)
    while wall.elements and _elements_area(wall) > wall_area:
        largest = max(wall.elements, key=lambda e: e.width * e.height)
        wall.elements.remove(largest)


# Below the Wall minimum (gt=0.05) a stored room could no longer be read back,
# so a near-degenerate edge keeps a length just above it. The studio skips an
# edge under a centimetre anyway (lib/polyEdges).
_MIN_SYNCED_WALL_M = 0.051


def is_legacy_abcd(walls: list) -> bool:
    ids = [w.id if hasattr(w, "id") else w.get("id") for w in walls]
    return ids == ["A", "B", "C", "D"]


def edge_lengths(vertices: list) -> list[float]:
    """Length of each outline edge i → i+1 (metres, rounded to the millimetre)."""
    n = len(vertices)
    out = []
    for i in range(n):
        x1, z1 = vertices[i]
        x2, z2 = vertices[(i + 1) % n]
        out.append(max(round(math.hypot(x2 - x1, z2 - z1), 3), _MIN_SYNCED_WALL_M))
    return out


def sync_wall_lengths_to_vertices(geometry: "RoomGeometry") -> bool:
    """A polygon room is drawn from its vertices (the studio's NWallRoomShell:
    walls, floor, cornice, skirting), so the outline is the one source of truth
    and each ``walls[i].length`` is rewritten to the edge ``vertices[i] →
    vertices[i + 1]``. The mobile app clamps every wall to at least 0.51 m
    (andoza_ai_mobile lib/utils/room_geometry_mapper.dart), so a 0.25 m jog
    used to be saved as 0.51 m: the perimeter, the estimate and the openings'
    positions on that wall all read the wrong number.

    Left alone: a legacy A/B/C/D rectangle (drawn from its lengths, its
    vertices are generated from them) and a geometry whose wall and vertex
    counts differ (no edge to pair a wall with). Openings are stored as a 0..1
    fraction of their wall, so they stay where they are on the wall.
    Returns whether any length changed."""
    verts = geometry.vertices
    if not verts or len(verts) != len(geometry.walls) or is_legacy_abcd(geometry.walls):
        return False
    changed = False
    for wall, length in zip(geometry.walls, edge_lengths(verts)):
        if abs(wall.length - length) > 1e-6:
            wall.length = length
            changed = True
    return changed


class RoomCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    ceiling_h: float = Field(ge=1.8, le=6.0)
    geometry: RoomGeometry
    room_type: RoomType | None = None

    @model_validator(mode="after")
    def fit_elements_to_room(self) -> "RoomCreate":
        # A new room is fitted, not refused: one opening that a LiDAR scan
        # measured a few cm too tall, or pinned to a short jog of the outline,
        # used to 422 the WHOLE room (prod, 2026-12-10, App Store 1.0.7). Edits
        # (PATCH) keep the strict checks — see fit_openings.
        fit_openings(self.geometry, self.ceiling_h)
        return self


class RoomUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    ceiling_h: float | None = Field(default=None, ge=1.8, le=6.0)
    geometry: RoomGeometry | None = None
    surfaces: dict | None = None
    furniture_layout: list | None = None
    state: dict | None = None
    # Absent leaves the stored type alone; an explicit null clears it.
    room_type: RoomType | None = None
    # The updated_at the caller last read. When it is not the room's current one the PATCH is
    # refused (409) and nothing is written. Absent: no check.
    expected_updated_at: datetime | None = None


class RoomOut(BaseModel):
    id: UUID
    apartment_id: UUID
    name: str
    room_type: str | None = None
    ceiling_h: float | None
    geometry: dict | None
    surfaces: dict | None
    furniture_layout: list | None
    state: dict | None
    room_scan: dict | None = None
    floor_area: float | None
    net_wall_area: float | None
    perimeter: float | None
    openings_count: int
    updated_at: datetime
    # Resolved to an absolute URL by the router (not read straight off the
    # ORM's thumbnail_key, which is a bare storage key for local dev).
    thumbnail_url: str | None = None

    model_config = {"from_attributes": True}
