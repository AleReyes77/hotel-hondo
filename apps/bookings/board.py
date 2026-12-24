"""Cuadro de ocupación: qué hay en cada habitación, noche por noche."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from itertools import groupby

from django.db.models import QuerySet

from apps.bookings.models import BookedNight, Booking, Closure
from apps.bookings.pricing import WEEKEND
from apps.hotel.models import RoomUnit


@dataclass(frozen=True, slots=True)
class Cell:
    """Una casilla del cuadro: una noche libre, o varias seguidas con el mismo dueño."""

    day: date
    nights: int
    booking: Booking | None = None
    closure: Closure | None = None

    @property
    def is_weekend(self) -> bool:
        return self.day.weekday() in WEEKEND


@dataclass(frozen=True, slots=True)
class Row:
    unit: RoomUnit
    cells: tuple[Cell, ...]


@dataclass(frozen=True, slots=True)
class Board:
    days: tuple[date, ...]
    rows: tuple[Row, ...]


def board(start: date, length: int) -> Board:
    """Cuesta dos consultas, haya las habitaciones que haya."""
    days = tuple(start + timedelta(days=offset) for offset in range(length))
    taken = {
        (night.unit_id, night.night): night
        for night in BookedNight.objects.filter(night__range=(days[0], days[-1])).select_related(
            "booking", "closure"
        )
    }

    def owner(unit: RoomUnit, day: date) -> Booking | Closure | date:
        night = taken.get((unit.pk, day))
        # Un día libre es su propio dueño: así no se junta con el siguiente.
        return (night.booking or night.closure or day) if night else day

    def row(unit: RoomUnit) -> Row:
        cells = []
        for who, group in groupby(days, key=lambda day: owner(unit, day)):
            stretch = list(group)
            cells.append(
                Cell(
                    day=stretch[0],
                    nights=len(stretch),
                    booking=who if isinstance(who, Booking) else None,
                    closure=who if isinstance(who, Closure) else None,
                )
            )
        return Row(unit, tuple(cells))

    units = RoomUnit.objects.select_related("room_type").order_by("room_type__depth_m", "code")
    return Board(days, tuple(row(unit) for unit in units))


def arrivals(day: date) -> QuerySet[Booking]:
    return _confirmed().filter(check_in=day)


def departures(day: date) -> QuerySet[Booking]:
    return _confirmed().filter(check_out=day)


def sleeping(day: date) -> QuerySet[Booking]:
    """Quienes ya estaban y siguen: ni llegan ni se van ese día."""
    return _confirmed().filter(check_in__lt=day, check_out__gt=day)


def _confirmed() -> QuerySet[Booking]:
    bookings = Booking.objects.filter(status=Booking.Status.CONFIRMED)
    return bookings.select_related("room_type", "unit").order_by("unit__code")
