"""Guarda el sitio como archivos, para verlo con Go Live o en cualquier alojamiento simple."""

from __future__ import annotations

import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.test import Client
from django.urls import reverse
from django.utils import timezone

from apps.bookings.services import month_calendar
from apps.hotel.models import Extra, RoomType

SCRIPT = '<script src="/vista.js" defer></script>'


def copy_static(out: Path) -> None:
    """Empieza de cero, para que no quede ninguna página retirada. Solo borra copias anteriores."""
    if out.exists():
        if any(out.iterdir()) and not (out / "vista.js").exists():
            raise CommandError(f"{out} tiene otros archivos. Elige una carpeta vacía.")
        shutil.rmtree(out)
    out.mkdir(parents=True)
    shutil.copy(settings.BASE_DIR / "scripts" / "vista.js", out)
    shutil.copytree(settings.BASE_DIR / "static", out / "static")


class Command(BaseCommand):
    help = "Guarda las páginas en vista/. No incluye el panel ni datos de huéspedes."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--destino", default=settings.BASE_DIR / "vista", type=Path)

    def handle(self, *args: Any, **options: Any) -> None:
        out: Path = options["destino"]
        copy_static(out)

        rooms = list(RoomType.objects.active())
        names = ("hotel:home", "hotel:privacy", "hotel:credits", "bookings:book", "bookings:lookup")
        pages = [reverse(name) for name in names] + [room.get_absolute_url() for room in rooms]
        client = Client()
        for page in pages:
            html = client.get(page).content.decode()
            folder = out / page.strip("/")
            folder.mkdir(parents=True, exist_ok=True)
            # Antes que el resto: así ya está listo cuando la interfaz pide datos.
            text = html.replace('<meta charset="utf-8">', f'<meta charset="utf-8">\n{SCRIPT}', 1)
            (folder / "index.html").write_text(text, encoding="utf-8")
        (out / "datos.json").write_text(json.dumps(self._data(rooms)), encoding="utf-8")
        self.stdout.write(self.style.SUCCESS(f"{len(pages)} páginas guardadas. Pulsa Go Live."))

    def _data(self, rooms: list[RoomType]) -> dict[str, Any]:
        """Lo que la interfaz pediría a la API: precios, cupos y reglas. Nada personal."""
        rules = settings.HOTEL
        months = self._months(timezone.localdate(), rules.booking_window_days)
        return {
            "rooms": {
                room.slug: {
                    "guests": room.max_guests,
                    "days": [day for month in months for day in month_calendar(room, *month)],
                }
                for room in rooms
            },
            "extras": {
                extra.slug: {
                    "name": extra.name,
                    "price": float(extra.price),
                    "charge": extra.charge,
                }
                for extra in Extra.objects.active()
            },
            "discounts": [[nights, float(rate)] for nights, rate in rules.long_stay_discounts],
            "tax": float(rules.tax_rate),
        }

    def _months(self, start: date, days: int) -> list[tuple[int, int]]:
        """Cada mes en que se puede reservar, más el de la última salida."""
        window = range(days + settings.HOTEL.max_nights + 1)
        dates = (start + timedelta(days=offset) for offset in window)
        return list(dict.fromkeys((day.year, day.month) for day in dates))
