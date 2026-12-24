"""Reservas en una hoja de cálculo."""

from __future__ import annotations

import csv
from collections.abc import Iterable

from django.http import HttpResponse
from django.utils import timezone

from apps.bookings.models import Booking

COLUMNS = (
    "código",
    "estado",
    "habitación",
    "tipo",
    "entrada",
    "salida",
    "noches",
    "huéspedes",
    "nombre",
    "correo",
    "teléfono",
    "alojamiento",
    "descuento",
    "extras",
    "impuestos",
    "total",
    "creada",
)


def safe(text: str) -> str:
    """Excel ejecuta lo que empieza por estos signos: un apóstrofo lo deja como texto."""
    return f"'{text}" if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


def bookings_csv(bookings: Iterable[Booking]) -> HttpResponse:
    name = f"reservas-{timezone.localdate():%Y-%m-%d}.csv"
    response = HttpResponse(content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{name}"'
    response.write("\ufeff")  # sin esta marca, Excel estropea las tildes
    sheet = csv.writer(response)
    sheet.writerow(COLUMNS)
    for booking in bookings:
        sheet.writerow(
            [
                booking.code,
                booking.get_status_display(),
                booking.unit.code,
                booking.room_type.name,
                booking.check_in.isoformat(),
                booking.check_out.isoformat(),
                booking.nights,
                booking.guests,
                safe(booking.guest_name),
                safe(booking.guest_email),
                safe(booking.guest_phone),
                booking.nights_total,
                booking.discount,
                booking.extras_total,
                booking.tax,
                booking.total,
                timezone.localtime(booking.created_at).strftime("%Y-%m-%d %H:%M"),
            ]
        )
    return response
