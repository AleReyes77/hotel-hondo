"""Casos de uso: consultar disponibilidad, reservar y cancelar."""

from __future__ import annotations

import calendar
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from functools import partial
from typing import Any
from uuid import UUID, uuid4

from django.db import IntegrityError, transaction
from django.db.models import Count, QuerySet
from django.utils import timezone

from apps.bookings import tasks
from apps.bookings.models import BookedNight, Booking, BookingExtra
from apps.bookings.pricing import Quote, nightly_rate, nights_between, quote
from apps.hotel.models import Extra, RoomType, RoomUnit, Season


class NoAvailabilityError(Exception):
    """No queda ninguna habitación libre para todas las noches pedidas."""


@dataclass(frozen=True, slots=True)
class BookingRequest:
    room: RoomType
    check_in: date
    check_out: date
    guests: int
    extras: Sequence[Extra]
    guest_name: str = ""
    guest_email: str = ""
    guest_phone: str = ""
    notes: str = ""
    idempotency_key: UUID | None = None


def seasons_between(start: date, end: date) -> QuerySet[Season]:
    return Season.objects.filter(starts_on__lte=end, ends_on__gte=start)


def free_units(room: RoomType, check_in: date, check_out: date) -> QuerySet[RoomUnit]:
    busy = BookedNight.objects.filter(night__gte=check_in, night__lt=check_out).values("unit_id")
    return RoomUnit.objects.filter(room_type=room, is_active=True).exclude(pk__in=busy)


def quote_for(request: BookingRequest) -> Quote:
    return quote(
        request.room,
        request.check_in,
        request.check_out,
        request.guests,
        extras=request.extras,
        seasons=seasons_between(request.check_in, request.check_out),
    )


def month_calendar(room: RoomType, year: int, month: int) -> list[dict[str, Any]]:
    """Precio y habitaciones libres de cada noche del mes. Cuesta tres consultas, no una por día."""
    first = date(year, month, 1)
    last = date(year, month, calendar.monthrange(year, month)[1])
    units = RoomUnit.objects.filter(room_type=room, is_active=True)
    total = units.count()
    busy = dict(
        BookedNight.objects.filter(unit__in=units, night__range=(first, last))
        .values_list("night")
        .annotate(n=Count("pk"))
    )
    seasons = list(seasons_between(first, last))
    today = timezone.localdate()
    return [
        {
            "date": day.isoformat(),
            "rate": int(nightly_rate(room, day, seasons)),
            "free": max(total - busy.get(day, 0), 0) if day >= today else 0,
        }
        for day in nights_between(first, last + timedelta(days=1))
    ]


@transaction.atomic
def create_booking(request: BookingRequest, *, notify: bool = True) -> Booking:
    """Crea la reserva o lanza `NoAvailabilityError`.

    Se intenta con cada habitación libre. Si otra persona se adelanta entre la consulta y la
    escritura, el índice único rechaza la noche repetida y se pasa a la siguiente.
    """
    if previous := _already_created(request):
        if _same_stay(previous, request):
            return previous
        # Volvió atrás en el navegador y pidió otra estancia con el mismo formulario.
        request = replace(request, idempotency_key=uuid4())

    price = quote_for(request)
    for unit in free_units(request.room, request.check_in, request.check_out):
        try:
            with transaction.atomic():
                booking = _store(request, unit, price)
        except IntegrityError:
            continue
        if notify:
            transaction.on_commit(partial(tasks.send_confirmation.enqueue, booking.pk))
        return booking
    # Un doble clic pudo crear la misma reserva mientras se probaban habitaciones.
    if previous := _already_created(request):
        return previous
    raise NoAvailabilityError


def _already_created(request: BookingRequest) -> Booking | None:
    if request.idempotency_key is None:
        return None
    return Booking.objects.filter(idempotency_key=request.idempotency_key).first()


def _same_stay(booking: Booking, request: BookingRequest) -> bool:
    return (
        not booking.is_cancelled
        and booking.room_type_id == request.room.pk
        and booking.check_in == request.check_in
        and booking.check_out == request.check_out
        and booking.guest_email == request.guest_email
    )


def _store(request: BookingRequest, unit: RoomUnit, price: Quote) -> Booking:
    booking = Booking.objects.create(
        idempotency_key=request.idempotency_key,
        room_type=request.room,
        unit=unit,
        check_in=request.check_in,
        check_out=request.check_out,
        guests=request.guests,
        guest_name=request.guest_name,
        guest_email=request.guest_email,
        guest_phone=request.guest_phone,
        notes=request.notes,
        nights_total=price.nights_total,
        discount=price.discount,
        extras_total=price.extras_total,
        tax=price.tax,
        total=price.total,
    )
    BookedNight.objects.bulk_create(
        BookedNight(unit=unit, night=night, booking=booking) for night, _ in price.nights
    )
    BookingExtra.objects.bulk_create(
        BookingExtra(booking=booking, extra=line.extra, name=line.extra.name, amount=line.amount)
        for line in price.extras
    )
    return booking


@transaction.atomic
def cancel_booking(booking: Booking) -> bool:
    """Cancela y libera las noches. Devuelve False si ya estaba cancelada."""
    changed = Booking.objects.filter(pk=booking.pk, status=Booking.Status.CONFIRMED).update(
        status=Booking.Status.CANCELLED, cancelled_at=timezone.now()
    )
    if not changed:
        return False
    BookedNight.objects.filter(booking=booking).delete()
    transaction.on_commit(partial(tasks.send_cancellation.enqueue, booking.pk))
    booking.refresh_from_db()
    return True
