"""Cálculo de precios. Solo funciones puras: reciben datos y devuelven un presupuesto."""

from __future__ import annotations

from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.conf import settings

from apps.hotel.models import Extra, RoomType, Season

CENT = Decimal("0.01")
UNIT = Decimal("1")
WEEKEND = {4, 5}  # noches de viernes y sábado


def money(value: Decimal, step: Decimal = CENT) -> Decimal:
    return value.quantize(step, rounding=ROUND_HALF_UP)


def nights_between(check_in: date, check_out: date) -> Iterator[date]:
    for offset in range((check_out - check_in).days):
        yield check_in + timedelta(days=offset)


@dataclass(frozen=True, slots=True)
class ExtraLine:
    extra: Extra
    amount: Decimal


@dataclass(frozen=True, slots=True)
class Quote:
    nights: tuple[tuple[date, Decimal], ...]
    nights_total: Decimal
    discount_rate: Decimal
    discount: Decimal
    extras: tuple[ExtraLine, ...]
    extras_total: Decimal
    tax: Decimal
    total: Decimal

    def as_json(self) -> dict[str, Any]:
        return {
            "nights": [{"date": day.isoformat(), "rate": float(rate)} for day, rate in self.nights],
            "nightsTotal": float(self.nights_total),
            "discountRate": float(self.discount_rate),
            "discount": float(self.discount),
            "extras": [
                {"name": line.extra.name, "amount": float(line.amount)} for line in self.extras
            ],
            "extrasTotal": float(self.extras_total),
            "tax": float(self.tax),
            "total": float(self.total),
        }


def nightly_rate(room: RoomType, night: date, seasons: Iterable[Season]) -> Decimal:
    """Tarifa de una noche, sin impuestos y redondeada al dólar."""
    multiplier = max(
        (s.multiplier for s in seasons if s.starts_on <= night <= s.ends_on), default=UNIT
    )
    if night.weekday() in WEEKEND:
        multiplier *= settings.HOTEL.weekend_multiplier
    return money(room.base_rate * multiplier, UNIT)


def long_stay_discount(nights: int) -> Decimal:
    for minimum, rate in settings.HOTEL.long_stay_discounts:
        if nights >= minimum:
            return rate
    return Decimal(0)


def extra_amount(extra: Extra, *, nights: int, guests: int) -> Decimal:
    times = {Extra.Charge.STAY: 1, Extra.Charge.NIGHT: nights, Extra.Charge.GUEST: guests}
    return money(extra.price * times[Extra.Charge(extra.charge)])


def quote(
    room: RoomType,
    check_in: date,
    check_out: date,
    guests: int,
    *,
    extras: Sequence[Extra],
    seasons: Iterable[Season],
) -> Quote:
    seasons = list(seasons)
    nights = tuple(
        (night, nightly_rate(room, night, seasons)) for night in nights_between(check_in, check_out)
    )
    nights_total = sum((rate for _, rate in nights), Decimal(0))
    discount_rate = long_stay_discount(len(nights))
    discount = money(nights_total * discount_rate)
    lines = tuple(
        ExtraLine(extra, extra_amount(extra, nights=len(nights), guests=guests)) for extra in extras
    )
    extras_total = sum((line.amount for line in lines), Decimal(0))
    taxable = nights_total - discount + extras_total
    tax = money(taxable * settings.HOTEL.tax_rate)
    return Quote(
        nights=nights,
        nights_total=money(nights_total),
        discount_rate=discount_rate,
        discount=discount,
        extras=lines,
        extras_total=money(extras_total),
        tax=tax,
        total=money(taxable + tax),
    )
