"""Carga el catálogo inicial. Se puede repetir: no duplica ni pisa precios editados."""

from __future__ import annotations

import random
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.contrib.auth.models import Group, Permission
from django.core.management.base import BaseCommand, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.bookings.models import Booking
from apps.bookings.services import BookingRequest, NoAvailabilityError, create_booking
from apps.hotel.models import Extra, RoomType, RoomUnit, Season

ROOMS: list[dict[str, Any]] = [
    {
        "slug": "arrecife",
        "name": "Arrecife",
        "depth_m": 8,
        "units": 5,
        "base_rate": 290,
        "size_m2": 32,
        "max_guests": 3,
        "bed": "Cama king y un nido junto a la ventana",
        "tagline": "La luz llega casi entera y el arrecife despierta antes que tú.",
        "view": "Coral vivo a metro y medio del cristal",
        "description": (
            "La más cercana a la superficie. Por la mañana el sol baja en rayos y los peces loro "
            "empiezan a comer coral: se oye desde la cama, como quien muerde hielo. Es la que "
            "recomendamos para una primera noche bajo el agua."
        ),
        "features": [
            "Ventana de 2,4 m",
            "Nido de lectura para un niño",
            "Ducha con luz natural",
            "Desayuno en la habitación",
        ],
    },
    {
        "slug": "veril",
        "name": "Veril",
        "depth_m": 12,
        "units": 4,
        "base_rate": 380,
        "size_m2": 38,
        "max_guests": 2,
        "bed": "Cama king girada hacia el azul",
        "tagline": "En el borde donde el fondo se corta y pasan los grandes.",
        "view": "La caída del arrecife y mar abierto",
        "description": (
            "El veril es el borde donde el fondo se acaba. A un lado queda el arrecife; al otro, "
            "nada. Por esa línea cruzan jureles, mantas y, con suerte, algo mucho más grande que "
            "la habitación."
        ),
        "features": [
            "Ventana doble de esquina",
            "Bañera frente al cristal",
            "Hidrófono con altavoz",
            "Guía de especies ilustrada",
        ],
    },
    {
        "slug": "penumbra",
        "name": "Penumbra",
        "depth_m": 16,
        "units": 3,
        "base_rate": 490,
        "size_m2": 44,
        "max_guests": 2,
        "bed": "Cama king baja, a ras del cristal",
        "tagline": "Aquí siempre parecen las seis de la tarde.",
        "view": "Pared de esponjas y meros residentes",
        "description": (
            "A dieciséis metros queda una tercera parte de la luz. Los colores se apagan, los "
            "sonidos se alejan y el cuerpo entiende que ya es de noche. Quien viene cansado suele "
            "dormir diez horas."
        ),
        "features": [
            "Ventana panorámica de 4 m",
            "Insonorización total",
            "Luz que sigue tu sueño",
            "Masaje de bienvenida",
        ],
    },
    {
        "slug": "fondo",
        "name": "Fondo",
        "depth_m": 20,
        "units": 2,
        "base_rate": 690,
        "size_m2": 62,
        "max_guests": 2,
        "bed": "Cama king frente al cristal",
        "tagline": "Solo hay dos, y ninguna otra ventana más abajo.",
        "view": "Arena blanca, rayas y plancton que brilla",
        "description": (
            "Una pared entera de cristal frente a la arena. Por la noche apagamos las luces de "
            "afuera y el plancton hace el resto: cada pez que pasa deja un rastro encendido. Solo "
            "hay dos y suelen reservarse con meses de antelación."
        ),
        "features": [
            "Pared de cristal de 6 m",
            "Esclusa privada al mar",
            "Cena en la habitación",
            "Anfitrión propio",
        ],
    },
]

EXTRAS: list[dict[str, Any]] = [
    {
        "slug": "lancha",
        "name": "Lancha desde Big Corn",
        "price": 45,
        "charge": "guest",
        "order": 1,
        "description": "Te recogemos en el aeropuerto y te llevamos al muelle. Ida y vuelta.",
    },
    {
        "slug": "cena",
        "name": "Cena en La Mesa",
        "price": 85,
        "charge": "guest",
        "order": 2,
        "description": "Seis platos a 24 metros, con el menú que traiga la lancha ese día.",
    },
    {
        "slug": "buceo-nocturno",
        "name": "Buceo nocturno",
        "price": 120,
        "charge": "guest",
        "order": 3,
        "description": "Dos inmersiones con guía y equipo. Hace falta certificación.",
    },
    {
        "slug": "salida-tarde",
        "name": "Salida a las cinco",
        "price": 90,
        "charge": "stay",
        "order": 4,
        "description": "Quédate en la habitación hasta las cinco de la tarde el último día.",
    },
]

SEASONS = [
    ("Navidad y Año Nuevo", (12, 20), (1, 5), "1.45"),
    ("Temporada seca", (2, 1), (4, 30), "1.20"),
    ("Lluvias", (9, 15), (11, 15), "0.80"),
]

# Atiende reservas y cierres, y consulta el catálogo. No cambia precios ni crea usuarios.
DESK_ROLE = "Recepción"
DESK_CAN = (
    "view_booking",
    "add_booking",
    "change_booking",
    "view_bookingextra",
    "view_closure",
    "add_closure",
    "delete_closure",
    "view_roomtype",
    "view_roomunit",
    "view_season",
    "view_extra",
)


class Command(BaseCommand):
    help = "Crea habitaciones, temporadas, extras y el grupo de recepción. Con --demo, reservas."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--demo", action="store_true", help="Añade reservas de ejemplo.")

    @transaction.atomic
    def handle(self, *args: Any, **options: Any) -> None:
        for row in ROOMS:
            data = {**row}
            units = data.pop("units")
            slug = data.pop("slug")
            room, _ = RoomType.objects.get_or_create(slug=slug, defaults=data)
            for number in range(1, units + 1):
                RoomUnit.objects.get_or_create(code=f"{room.depth_m:02}-{number}", room_type=room)
        for row in EXTRAS:
            data = {**row}
            Extra.objects.get_or_create(slug=data.pop("slug"), defaults=data)

        this_year = timezone.localdate().year
        for year in range(this_year - 1, this_year + 3):
            for name, start, end, multiplier in SEASONS:
                starts_on = date(year, *start)
                ends_on = date(year + (end < start), *end)
                Season.objects.get_or_create(
                    name=name,
                    starts_on=starts_on,
                    defaults={"ends_on": ends_on, "multiplier": Decimal(multiplier)},
                )
        group, created = Group.objects.get_or_create(name=DESK_ROLE)
        if created:  # después manda lo que se haya cambiado en el panel
            group.permissions.set(Permission.objects.filter(codename__in=DESK_CAN))
        self.stdout.write(self.style.SUCCESS("Catálogo listo."))
        if options["demo"] and not Booking.objects.exists():
            self.stdout.write(self.style.SUCCESS(f"Reservas de ejemplo: {self._demo()}."))

    def _demo(self) -> int:
        """Reservas ficticias con semilla fija, para ver el calendario y el panel con vida."""
        rng = random.Random(30)  # noqa: S311
        today = timezone.localdate()
        rooms = list(RoomType.objects.all())
        extras = list(Extra.objects.all())
        created = 0
        for number in range(70):
            check_in = today + timedelta(days=rng.randint(0, 100))
            request = BookingRequest(
                room=rng.choices(rooms, weights=[5, 4, 4, 4])[0],
                check_in=check_in,
                check_out=check_in + timedelta(days=rng.randint(1, 6)),
                guests=rng.randint(1, 2),
                extras=rng.sample(extras, rng.randint(0, 2)),
                guest_name=f"Huésped de ejemplo {number + 1}",
                guest_email=f"ejemplo{number + 1}@hotelhondo.example",
            )
            try:
                create_booking(request, notify=False)
            except NoAvailabilityError:
                continue
            created += 1
        return created
