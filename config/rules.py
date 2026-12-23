"""Reglas de negocio del hotel, con tipos y en un solo lugar."""

from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True, slots=True)
class HotelRules:
    currency: str = "USD"
    tax_rate: Decimal = Decimal("0.15")
    weekend_multiplier: Decimal = Decimal("1.15")
    # (noches mínimas, descuento), de mayor a menor.
    long_stay_discounts: tuple[tuple[int, Decimal], ...] = (
        (7, Decimal("0.15")),
        (5, Decimal("0.10")),
    )
    max_nights: int = 21
    booking_window_days: int = 540
    free_cancellation_days: int = 7
    # Comisión típica de un portal de reservas. Solo se usa para mostrar el ahorro en el panel.
    portal_commission: Decimal = Decimal("0.18")
