from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import date, timedelta
from typing import Any

import pytest
from django.core.cache import cache
from django.core.management import call_command
from django.utils import timezone

from apps.bookings.services import BookingRequest
from apps.hotel.models import RoomType


@pytest.fixture(autouse=True)
def clean_cache() -> Iterator[None]:
    """Los límites de peticiones viven en la caché: cada prueba empieza de cero."""
    cache.clear()
    yield


@pytest.fixture
def catalog(db: None) -> None:
    call_command("poblar", verbosity=0)


@pytest.fixture
def fondo(catalog: None) -> RoomType:
    """La habitación más escasa: solo hay dos."""
    return RoomType.objects.get(slug="fondo")


@pytest.fixture
def soon() -> date:
    return timezone.localdate() + timedelta(days=30)


@pytest.fixture
def ask(fondo: RoomType, soon: date) -> Callable[..., BookingRequest]:
    def build(**changes: Any) -> BookingRequest:
        data: dict[str, Any] = {
            "room": fondo,
            "check_in": soon,
            "check_out": soon + timedelta(days=3),
            "guests": 2,
            "extras": [],
            "guest_name": "Ana Prueba",
            "guest_email": "ana@example.com",
        }
        return BookingRequest(**{**data, **changes})

    return build


@pytest.fixture
def payload(catalog: None, soon: date) -> Callable[..., dict[str, Any]]:
    """Lo que envía el formulario."""

    def build(**changes: Any) -> dict[str, Any]:
        data = {
            "room": "fondo",
            "check_in": soon.isoformat(),
            "check_out": (soon + timedelta(days=2)).isoformat(),
            "guests": 2,
            "guest_name": "Ana Prueba",
            "guest_email": "ana@example.com",
        }
        return {**data, **changes}

    return build
