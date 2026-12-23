"""Precios: funciones puras, así que no hace falta base de datos."""

from __future__ import annotations

import random
from datetime import date, timedelta
from decimal import Decimal

import pytest

from apps.bookings.pricing import long_stay_discount, nightly_rate, quote
from apps.hotel.models import Extra, RoomType, Season

ROOM = RoomType(slug="veril", name="Veril", base_rate=Decimal("380"), max_guests=2)
MONDAY = date(2027, 6, 7)
FRIDAY = date(2027, 6, 11)
SUNDAY = date(2027, 6, 13)


def season(start: date, end: date, multiplier: str) -> Season:
    return Season(name="x", starts_on=start, ends_on=end, multiplier=Decimal(multiplier))


def extra(price: str, charge: str) -> Extra:
    return Extra(slug=charge, name=charge, price=Decimal(price), charge=charge)


@pytest.mark.parametrize(
    ("night", "expected"),
    [
        (MONDAY, "380"),
        (FRIDAY, "437"),  # 380 x 1.15
        (FRIDAY + timedelta(days=1), "437"),
        (SUNDAY, "380"),
    ],
)
def test_weekend_nights_cost_more(night: date, expected: str) -> None:
    assert nightly_rate(ROOM, night, []) == Decimal(expected)


def test_highest_season_wins_and_both_ends_are_included() -> None:
    seasons = [
        season(MONDAY, MONDAY + timedelta(days=2), "1.20"),
        season(MONDAY + timedelta(days=2), MONDAY + timedelta(days=3), "1.50"),
    ]
    rates = [nightly_rate(ROOM, MONDAY + timedelta(days=n), seasons) for n in range(-1, 4)]
    assert rates == [Decimal(n) for n in (380, 456, 456, 570, 570)]


def test_low_season_lowers_the_price() -> None:
    assert nightly_rate(ROOM, MONDAY, [season(MONDAY, MONDAY, "0.80")]) == Decimal("304")


@pytest.mark.parametrize(
    ("nights", "rate"),
    [(1, "0"), (4, "0"), (5, "0.10"), (6, "0.10"), (7, "0.15"), (21, "0.15")],
)
def test_long_stay_discount_steps(nights: int, rate: str) -> None:
    assert long_stay_discount(nights) == Decimal(rate)


def test_full_receipt_adds_up() -> None:
    extras = [extra("45", "guest"), extra("30", "night"), extra("90", "stay")]
    result = quote(ROOM, MONDAY, MONDAY + timedelta(days=5), 2, extras=extras, seasons=[])

    assert len(result.nights) == 5
    assert result.nights_total == Decimal("1957.00")  # 4 x 380 + 437
    assert result.discount == Decimal("195.70")
    assert [line.amount for line in result.extras] == [Decimal(90), Decimal(150), Decimal(90)]
    assert result.tax == Decimal("313.70")  # 15 % de 2,091.30, redondeado
    assert result.total == Decimal("2405.00")


def test_receipt_always_balances() -> None:
    """Para cualquier estancia, las líneas suman exactamente el total que se cobra."""
    rng = random.Random(7)  # noqa: S311
    for _ in range(400):
        room = RoomType(base_rate=Decimal(rng.randint(5000, 99999)) / 100)
        check_in = MONDAY + timedelta(days=rng.randint(0, 400))
        extras = [
            extra(str(Decimal(rng.randint(0, 9999)) / 100), rng.choice(["stay", "night", "guest"]))
            for _ in range(rng.randint(0, 3))
        ]
        q = quote(
            room,
            check_in,
            check_in + timedelta(days=rng.randint(1, 21)),
            rng.randint(1, 3),
            extras=extras,
            seasons=[season(MONDAY, MONDAY + timedelta(days=200), "1.37")],
        )
        assert q.nights_total == sum(rate for _, rate in q.nights)
        assert q.total == q.nights_total - q.discount + q.extras_total + q.tax
        assert q.total == q.total.quantize(Decimal("0.01"))
        assert 0 <= q.discount < q.nights_total
