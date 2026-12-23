"""El panel del hotel y la carga de datos."""

from __future__ import annotations

from collections.abc import Callable
from decimal import Decimal

import pytest
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.test import Client

from apps.bookings.models import BookedNight, Booking
from apps.bookings.services import BookingRequest, create_booking
from apps.hotel.models import Extra, RoomType, RoomUnit, Season
from config import env

Ask = Callable[..., BookingRequest]


@pytest.mark.parametrize(
    "path",
    [
        "",
        "bookings/booking/",
        "hotel/roomtype/",
        "hotel/season/",
        "hotel/extra/",
    ],
)
def test_panel_pages_open(admin_client: Client, ask: Ask, path: str) -> None:
    create_booking(ask())
    assert admin_client.get(f"/admin/{path}").status_code == 200


def test_panel_home_shows_the_numbers(admin_client: Client, ask: Ask) -> None:
    create_booking(ask())
    html = admin_client.get("/admin/").content.decode()
    assert "Ocupación" in html
    assert "RevPAR" in html


def test_bookings_are_cancelled_never_deleted(admin_client: Client, ask: Ask) -> None:
    booking = create_booking(ask())
    page = f"/admin/bookings/booking/{booking.pk}/"
    assert admin_client.get(f"{page}change/").status_code == 200
    assert admin_client.get(f"{page}delete/").status_code == 403
    assert admin_client.get("/admin/bookings/booking/add/").status_code == 403
    admin_client.post(
        "/admin/bookings/booking/",
        {"action": "cancel_selected", "_selected_action": [booking.pk]},
    )
    booking.refresh_from_db()
    assert booking.is_cancelled
    assert not BookedNight.objects.exists()


def test_panel_is_closed_to_visitors(client: Client, db: None) -> None:
    assert client.get("/admin/")["Location"].startswith("/admin/login/")


def test_loading_the_catalog_twice_changes_nothing(catalog: None) -> None:
    RoomType.objects.filter(slug="fondo").update(base_rate=Decimal("700"))
    before = [model.objects.count() for model in (RoomType, RoomUnit, Season, Extra)]
    call_command("poblar", verbosity=0)
    assert [model.objects.count() for model in (RoomType, RoomUnit, Season, Extra)] == before
    assert before[:2] == [4, 14]
    assert RoomType.objects.get(slug="fondo").base_rate == Decimal("700")


def test_demo_bookings_are_clearly_fake(db: None) -> None:
    call_command("poblar", demo=True, verbosity=0)
    assert Booking.objects.count() > 40
    assert not Booking.objects.exclude(guest_email__endswith=".example").exists()
    total = Booking.objects.count()
    call_command("poblar", demo=True, verbosity=0)
    assert Booking.objects.count() == total


def test_environment_fails_early(monkeypatch: pytest.MonkeyPatch, tmp_path: object) -> None:
    with pytest.raises(ImproperlyConfigured, match="FALTA_ESTA"):
        env.text("FALTA_ESTA")
    monkeypatch.setenv("PUERTO", "ochenta")
    with pytest.raises(ImproperlyConfigured, match="PUERTO"):
        env.number("PUERTO", 1)
    monkeypatch.setenv("ACTIVO", "sí")
    assert env.flag("ACTIVO") is True
    monkeypatch.setenv("HOSTS", "a.com, b.com,")
    assert env.items("HOSTS") == ["a.com", "b.com"]
