"""Result types of the estimate: one line item and the rolled-up estimate.

Split out of app/services/smeta.py (2026-12-20) without any change to the code."""
from __future__ import annotations

from dataclasses import dataclass, field


# ---------------------------------------------------------------------------
# Result types
# ---------------------------------------------------------------------------

@dataclass
class ComputedLine:
    """A single line item in the smeta."""
    label: str
    formula: str
    qty: float
    unit: str
    unit_price_uzs: int
    subtotal_uzs: int
    category: str = ""
    material_id: str | None = None
    store_name: str | None = None
    # The shop (Store.id) a line's price came from, and its product's photo — set wherever a
    # line is priced from a shop's Material / Furniture / Wallpaper row (see _source). Saved
    # estimates from before these existed simply lack them.
    store_id: str | None = None
    image_url: str | None = None
    is_approximate: bool = False
    warning: str | None = None
    # Set only on a line compute_estimate genuinely cannot price on its own
    # (no deterministic catalog price exists for it at all — see the
    # "texture" wall-covering line below). The router's async post-pass
    # (app.services.smeta_ai) looks for these, asks an LLM prompted as an
    # experienced builder for a realistic ballpark, and backfills
    # unit_price_uzs/subtotal_uzs when one comes back — otherwise the line
    # stays at 0 with this context intact, never blocking the estimate.
    needs_ai_price: bool = False
    ai_price_context: str | None = None
    # Set only when app.services.market_prices replaced the price with one
    # found on a real shop page: where it came from and when it was checked.
    price_source: str | None = None
    source_url: str | None = None
    price_checked_at: str | None = None
    # What the market lookup made of this line, when one ran: found / not_found /
    # service_error / limit (app.services.market_prices). None when it was not looked up.
    market_status: str | None = None


@dataclass
class ComputedEstimate:
    """Returned by compute_estimate(); not yet persisted.

    total_exact_uzs / total_approx_uzs split the line items by
    ``is_approximate`` — a fallback-priced furniture item or a prep line
    with no matching Norm row are real spend the user will actually incur,
    just priced less precisely than a line backed by a real catalog
    Material. ``total_uzs`` is their sum (the full expected spend); it used
    to silently drop the approximate portion, which understated the total
    and (via app.services.delta) could collapse delta_savings_uzs to 0
    whenever the only thing distinguishing two stages was an
    approximately-priced prep line.
    """
    lines: list[ComputedLine] = field(default_factory=list)
    total_exact_uzs: int = 0
    total_approx_uzs: int = 0
    total_uzs: int = 0
    total_min: int = 0
    total_max: int = 0
    # has_electrical says whether an electrical line exists at all (none when
    # no point is placed, since phone QA 2026-12 K11), and electrical_confirmed
    # whether one is backed by real placed points or a measured run.
    has_electrical: bool = False
    electrical_confirmed: bool = False
