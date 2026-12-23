"""Reservar, cancelar y consultar cupo. Aquí vive la garantía de no vender dos veces una noche."""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal
from threading import Barrier
from typing import Any
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core import mail
from django.db import IntegrityError, connection, transaction

from apps.bookings import metrics
from apps.bookings.models import BookedNight, Booking
from apps.bookings.services import (
    BookingRequest,
    NoAvailabilityError,
    cancel_booking,
    create_booking,
    free_units,
    month_calendar,
)
from apps.hotel.models import RoomType, RoomUnit

Ask = Callable[..., BookingRequest]


def test_sells_every_unit_and_then_stops(ask: Ask) -> None:
    first, second = create_booking(ask()), create_booking(ask())
    assert first.unit != second.unit
    with pytest.raises(NoAvailabilityError):
        create_booking(ask())
    assert Booking.objects.count() == 2


def test_checkout_day_is_free_for_the_next_guest(ask: Ask, soon: date) -> None:
    RoomUnit.objects.filter(code="20-2").update(is_active=False)
    create_booking(ask())
    after = create_booking(
        ask(check_in=soon + timedelta(days=3), check_out=soon + timedelta(days=4))
    )
    before = create_booking(ask(check_in=soon - timedelta(days=2), check_out=soon))
    assert after.unit == before.unit


def test_one_shared_night_is_enough_to_block(ask: Ask, soon: date) -> None:
    RoomUnit.objects.filter(code="20-2").update(is_active=False)
    create_booking(ask())
    with pytest.raises(NoAvailabilityError):
        create_booking(ask(check_in=soon + timedelta(days=2), check_out=soon + timedelta(days=5)))


def test_the_database_itself_rejects_a_repeated_night(ask: Ask) -> None:
    booking = create_booking(ask())
    night = booking.booked_nights.first()
    assert night is not None
    with pytest.raises(IntegrityError), transaction.atomic():
        BookedNight.objects.create(unit=night.unit, night=night.night, booking=booking)


def test_price_is_frozen_when_sold(ask: Ask, fondo: RoomType) -> None:
    booking = create_booking(ask())
    before = booking.total
    RoomType.objects.filter(pk=fondo.pk).update(base_rate=Decimal("9999"))
    booking.refresh_from_db()
    assert booking.total == before


def test_repeating_the_same_request_returns_the_same_booking(ask: Ask) -> None:
    key = uuid4()
    assert create_booking(ask(idempotency_key=key)) == create_booking(ask(idempotency_key=key))
    assert Booking.objects.count() == 1


def test_going_back_to_book_other_dates_creates_another_booking(ask: Ask, soon: date) -> None:
    key = uuid4()
    first = create_booking(ask(idempotency_key=key))
    later = ask(
        idempotency_key=key, check_in=soon + timedelta(days=9), check_out=soon + timedelta(days=10)
    )
    second = create_booking(later)
    assert second != first
    assert second.check_in == later.check_in


def test_cancelling_frees_the_nights_only_once(ask: Ask, fondo: RoomType, soon: date) -> None:
    booking = create_booking(ask())
    assert free_units(fondo, soon, soon + timedelta(days=1)).count() == 1
    assert cancel_booking(booking) is True
    assert booking.is_cancelled
    assert booking.cancelled_at is not None
    assert free_units(fondo, soon, soon + timedelta(days=1)).count() == 2
    assert cancel_booking(booking) is False


def test_calendar_counts_free_units(
    ask: Ask, fondo: RoomType, soon: date, django_assert_num_queries: Any
) -> None:
    create_booking(ask())
    with django_assert_num_queries(3):
        days = {day["date"]: day for day in month_calendar(fondo, soon.year, soon.month)}
    assert days[soon.isoformat()]["free"] == 1
    assert days[soon.isoformat()]["rate"] > 0


def test_past_days_are_never_offered(fondo: RoomType) -> None:
    assert {day["free"] for day in month_calendar(fondo, 2020, 2)} == {0}
    assert len(month_calendar(fondo, 2020, 2)) == 29


def test_guest_gets_an_email(ask: Ask, django_capture_on_commit_callbacks: Any) -> None:
    with django_capture_on_commit_callbacks(execute=True):
        booking = create_booking(ask())
    assert [message.to for message in mail.outbox] == [["ana@example.com"]]
    assert booking.code in mail.outbox[0].subject
    assert booking.get_absolute_url() in mail.outbox[0].body
    with django_capture_on_commit_callbacks(execute=True):
        cancel_booking(booking)
    assert "cancelada" in mail.outbox[1].subject


def test_a_broken_mail_server_does_not_lose_the_booking(
    ask: Ask, django_capture_on_commit_callbacks: Any
) -> None:
    with (
        patch("apps.bookings.tasks.send_mail", side_effect=OSError("sin red")),
        django_capture_on_commit_callbacks(execute=True),
    ):
        booking = create_booking(ask())
    assert Booking.objects.filter(pk=booking.pk, status="confirmed").exists()


def test_summary_spreads_income_over_the_nights_inside_the_window(ask: Ask, soon: date) -> None:
    """Una estancia de 3 noches que empieza el día 29 solo aporta una noche a los próximos 30."""
    booking = create_booking(
        ask(check_in=soon - timedelta(days=1), check_out=soon + timedelta(days=2))
    )
    result = metrics.summary(30)
    net = booking.nights_total - booking.discount
    assert result.revenue == pytest.approx(net / 3)
    assert result.average_rate == pytest.approx(net / 3)
    assert result.occupancy == pytest.approx(100 / (14 * 30))
    assert result.saved_commission == booking.total * Decimal("0.18")


# --- Varias personas a la vez, con conexiones reales ---------------------------------------------


def _together(requests: list[BookingRequest]) -> list[Booking | None]:
    gate = Barrier(len(requests))

    def attempt(request: BookingRequest) -> Booking | None:
        try:
            gate.wait(timeout=10)
            return create_booking(request, notify=False)
        except NoAvailabilityError:
            return None
        finally:
            connection.close()

    with ThreadPoolExecutor(len(requests)) as pool:
        return list(pool.map(attempt, requests))


@pytest.mark.django_db(transaction=True)
def test_ten_people_racing_for_two_rooms(ask: Ask) -> None:
    results = _together([ask(guest_email=f"p{n}@example.com") for n in range(10)])
    winners = [booking for booking in results if booking]
    assert len(winners) == 2
    assert len({booking.unit_id for booking in winners}) == 2
    assert BookedNight.objects.count() == 6


@pytest.mark.django_db(transaction=True)
def test_a_nervous_double_click_books_once(ask: Ask) -> None:
    key = uuid4()
    results = _together([ask(idempotency_key=key) for _ in range(6)])
    assert None not in results
    assert len({booking.pk for booking in results if booking}) == 1
    assert Booking.objects.count() == 1
