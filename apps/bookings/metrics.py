"""Indicadores hoteleros de los próximos días, para la portada del panel."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db.models import Count, F, Sum
from django.utils import timezone

from apps.bookings.models import BookedNight, Booking
from apps.hotel.models import RoomUnit


@dataclass(frozen=True, slots=True)
class Summary:
    days: int
    occupancy: float  # % de noches vendidas
    average_rate: Decimal  # ADR: ingreso medio por noche vendida
    revenue_per_room: Decimal  # RevPAR: ingreso medio por noche disponible
    revenue: Decimal
    saved_commission: Decimal
    arrivals_today: int


def summary(days: int = 30) -> Summary:
    today = timezone.localdate()
    taken = BookedNight.objects.filter(night__gte=today, night__lt=today + timedelta(days=days))
    sold = taken.filter(booking__isnull=False)
    nights = sold.count()
    # Una habitación en reparación no se puede vender: no cuenta como noche vacía.
    closed = taken.filter(closure__isnull=False, unit__is_active=True).count()
    available = RoomUnit.objects.active().count() * days - closed
    # El precio neto de cada reserva se reparte por igual entre sus noches.
    revenue = Decimal(0)
    for row in (
        sold.values("booking")
        .annotate(n=Count("pk"), net=F("booking__nights_total") - F("booking__discount"))
        .values("n", "net", "booking__check_in", "booking__check_out")
    ):
        stay = (row["booking__check_out"] - row["booking__check_in"]).days
        revenue += row["net"] * row["n"] / stay
    upcoming = Booking.objects.filter(status=Booking.Status.CONFIRMED, check_in__gte=today)
    total = upcoming.aggregate(total=Sum("total"))["total"] or Decimal(0)
    return Summary(
        days=days,
        occupancy=100 * nights / available if available else 0,
        average_rate=revenue / nights if nights else Decimal(0),
        revenue_per_room=revenue / available if available else Decimal(0),
        revenue=revenue,
        saved_commission=total * settings.HOTEL.portal_commission,
        arrivals_today=upcoming.filter(check_in=today).count(),
    )
