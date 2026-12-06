"""apartment.renovation_stage holds the mobile card's web Studio stage (QA K3).

The Studio has 8 stages for an ordinary room and 10 for a bathroom or a kitchen
(Demontaj first, + Quvurlar, Jihozlar; frontend/src/lib/phases.ts), so the app saves 1..10.
"""
import pytest
from pydantic import ValidationError

from app.schemas.apartment import ApartmentUpdate


@pytest.mark.parametrize("stage", [1, 7, 8, 9, 10])
def test_stage_1_to_10_is_accepted(stage):
    assert ApartmentUpdate(renovation_stage=stage).renovation_stage == stage


@pytest.mark.parametrize("stage", [0, -1, 11])
def test_stage_outside_1_to_10_is_rejected(stage):
    with pytest.raises(ValidationError):
        ApartmentUpdate(renovation_stage=stage)


def test_stage_left_out_stays_unset():
    assert ApartmentUpdate(name="Uy").renovation_stage is None
