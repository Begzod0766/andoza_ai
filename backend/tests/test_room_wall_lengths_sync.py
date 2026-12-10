"""A polygon room's wall lengths follow its outline.

The room a user measured with an Android phone (prod 9fda9652, 2026-12-10)
arrived with two 0.25 m jog walls saved as 0.51 m: the mobile app clamps every
wall to at least 0.51 m. The studio draws a polygon room from its vertices, so
the lengths disagreed with what was drawn — perimeter, estimate and the
openings on those walls all read the wrong number."""
import math

import pytest

from app.schemas.room import RoomCreate, RoomGeometry, edge_lengths
from app.services.room_geometry import compute_metrics

# The reported room, as stored on prod.
VERTS = [(0, 0), (4.64, 0), (4.22, 2.99), (1.82, 2.99), (1.82, 2.28), (1.57, 2.28), (1.57, 2.54), (0, 2.54)]
SENT = [4.64, 3.02, 2.4, 0.71, 0.51, 0.51, 1.57, 2.54]


def _geom(lengths=SENT, ids=None, verts=VERTS) -> RoomGeometry:
    ids = ids or [str(i) for i in range(len(lengths))]
    return RoomGeometry(
        walls=[{"id": i, "length": l, "elements": []} for i, l in zip(ids, lengths)],
        vertices=verts,
    )


def test_the_reported_rooms_lengths_are_rebuilt_from_its_vertices():
    g = _geom()
    lengths = [w.length for w in g.walls]
    assert lengths[4] == pytest.approx(0.25)
    assert lengths[5] == pytest.approx(0.26)
    # The slanted wall keeps its true length, not its run along an axis.
    assert lengths[1] == pytest.approx(math.hypot(0.42, 2.99), abs=1e-3)
    for i, w in enumerate(g.walls):
        (x1, z1), (x2, z2) = VERTS[i], VERTS[(i + 1) % len(VERTS)]
        assert w.length == pytest.approx(math.hypot(x2 - x1, z2 - z1), abs=1e-3)


def test_perimeter_matches_the_outline():
    g = _geom()
    m = compute_metrics(g, 2.51)
    assert m["perimeter"] == pytest.approx(15.39, abs=0.01)  # was 15.90 from the clamped lengths
    assert m["floor_area"] == pytest.approx(12.36, abs=0.01)


def test_an_opening_keeps_its_fraction_along_the_wall():
    g = RoomGeometry(
        walls=[
            {"id": str(i), "length": l,
             "elements": [{"type": "eshik", "width": 0.3, "height": 2.0, "position": 0.3}] if i == 4 else []}
            for i, l in enumerate(SENT)
        ],
        vertices=VERTS,
    )
    assert g.walls[4].elements[0].position == pytest.approx(0.3)


def test_room_create_stores_the_rebuilt_lengths():
    body = RoomCreate(name="Mening xonam", ceiling_h=2.51, geometry=_geom().model_dump())
    assert body.geometry.walls[4].length == pytest.approx(0.25)


def test_a_legacy_abcd_rectangle_is_left_alone():
    g = _geom(lengths=[4.0, 3.0, 4.0, 3.0], ids=["A", "B", "C", "D"],
              verts=[(0, 0), (4.1, 0), (4.1, 3.1), (0, 3.1)])
    assert [w.length for w in g.walls] == [4.0, 3.0, 4.0, 3.0]


def test_counts_that_do_not_pair_up_are_left_alone():
    g = _geom(lengths=SENT[:7], verts=VERTS)
    assert [w.length for w in g.walls] == SENT[:7]


def test_a_near_degenerate_edge_stays_readable():
    verts = [(0, 0), (4, 0), (4, 3), (4.0, 3.01), (0, 3.01)]
    g = _geom(lengths=[4, 3, 0.51, 4, 3.01], verts=verts)
    assert g.walls[2].length > 0.05
    # …and the stored geometry validates again on the next read.
    RoomGeometry.model_validate(g.model_dump())


def test_edge_lengths_rounds_to_the_millimetre():
    assert edge_lengths([(0, 0), (1.23456, 0), (0, 1)])[0] == 1.235
