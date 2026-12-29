"""El sitio visto desde fuera: páginas, API, formularios y cabeceras."""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any

import pytest
from django.conf import settings as site
from django.contrib.staticfiles import finders
from django.test import Client
from django.utils import timezone

from apps.bookings.models import Booking
from apps.bookings.services import BookingRequest, create_booking
from apps.hotel.models import RoomType, RoomUnit

Payload = Callable[..., dict[str, Any]]
Ask = Callable[..., BookingRequest]
JSON = {"Accept": "application/json"}

PAGES = [
    "/",
    "/habitaciones/arrecife/",
    "/habitaciones/fondo/",
    "/reservar/",
    "/reservar/?habitacion=no-existe",
    "/mi-reserva/",
    "/privacidad/",
    "/creditos/",
    "/robots.txt",
    "/sitemap.xml",
    "/salud/",
]


@pytest.mark.parametrize("path", PAGES)
def test_pages_answer(client: Client, catalog: None, path: str) -> None:
    assert client.get(path).status_code == 200


@pytest.mark.parametrize("path", ["/habitaciones/atico/", "/nada/", "/api/calendario/atico/"])
def test_unknown_addresses_are_404(client: Client, catalog: None, path: str) -> None:
    assert client.get(path).status_code == 404


@pytest.mark.parametrize("path", ["/", "/habitaciones/fondo/", "/reservar/", "/creditos/"])
def test_html_respects_its_own_security_policy(client: Client, catalog: None, path: str) -> None:
    response = client.get(path)
    html = response.content.decode()
    policy = response["Content-Security-Policy"]
    nonce = re.search(r"'nonce-([^']+)'", policy)

    assert nonce
    assert "unsafe" not in policy
    assert " style=" not in html
    assert not re.search(r"\son[a-z]+=", html, re.IGNORECASE)
    for tag in re.findall(r"<script\b[^>]*>", html, re.IGNORECASE):
        assert "src=" in tag or "ld+json" in tag or f'nonce="{nonce[1]}"' in tag
    assert response["X-Frame-Options"] == "DENY"
    assert "camera=()" in response["Permissions-Policy"]
    assert response["Cross-Origin-Resource-Policy"] == "same-origin"


@pytest.mark.parametrize("path", ["/", "/habitaciones/veril/", "/reservar/", "/creditos/"])
def test_every_linked_file_exists(client: Client, catalog: None, path: str) -> None:
    """Una foto que falte rompería la publicación: en producción cada archivo lleva su huella."""
    html = client.get(path).content.decode()
    files = {match.split("?")[0] for match in re.findall(r"/static/([^\s\"',)]+)", html)}
    missing = [name for name in files if not name.endswith("/") and not finders.find(name)]
    assert files
    assert missing == []


def test_images_use_modern_formats() -> None:
    """Fotos en WebP o AVIF; el icono es un dibujo vectorial."""
    images = (site.BASE_DIR / "static" / "img").rglob("*.*")
    assert {image.suffix for image in images} <= {".webp", ".avif", ".svg"}


def test_images_describe_themselves(client: Client, catalog: None) -> None:
    html = client.get("/").content.decode()
    images = re.findall(r"<img\b[^>]*>", html)
    assert len(images) > 8
    assert all(re.search(r'alt="[^"]{8,}"', tag) for tag in images)


def test_structured_data_is_valid_json(client: Client, catalog: None) -> None:
    html = client.get("/").content.decode()
    match = re.search(r'<script type="application/ld\+json">(.+?)</script>', html, re.DOTALL)
    assert match
    data = json.loads(match[1])
    assert [node["@type"] for node in data["@graph"]] == ["Hotel", "FAQPage"]


# --- Reservar ------------------------------------------------------------------------------------


def test_book_with_javascript(client: Client, payload: Payload) -> None:
    response = client.post("/reservar/", payload(extras=["lancha", "cena"]), headers=JSON)
    assert response.status_code == 201
    booking = Booking.objects.get()
    assert response.json() == {"url": booking.get_absolute_url(), "code": booking.code}
    assert booking.extras.count() == 2
    page = client.get(response.json()["url"])
    assert booking.code in page.content.decode()


def test_book_without_javascript(client: Client, payload: Payload) -> None:
    response = client.post("/reservar/", payload())
    assert response.status_code == 302
    assert response["Location"] == Booking.objects.get().get_absolute_url()


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"room": "atico"}, "room"),
        ({"check_in": "ayer"}, "check_in"),
        ({"check_in": "2020-01-01"}, "check_in"),
        ({"check_in": "2999-01-01", "check_out": "2999-01-02"}, "check_in"),
        ({"check_in": "9999-12-31", "check_out": "9999-12-31"}, "check_in"),
        ({"check_out": ""}, "check_out"),
        ({"guests": 3}, "guests"),
        ({"guests": 0}, "guests"),
        ({"guests": -1}, "guests"),
        ({"extras": ["yate"]}, "extras"),
        ({"guest_name": "  "}, "guest_name"),
        ({"guest_email": "ana@"}, "guest_email"),
        ({"guest_phone": "llámame"}, "guest_phone"),
        ({"notes": "a" * 601}, "notes"),
    ],
)
def test_bad_data_is_explained(
    client: Client, payload: Payload, changes: dict[str, Any], field: str
) -> None:
    response = client.post("/reservar/", payload(**changes), headers=JSON)
    assert response.status_code == 400
    assert response.json()["errors"][field]
    assert not Booking.objects.exists()


@pytest.mark.parametrize("nights", [0, -3, 22])
def test_stay_length_has_limits(client: Client, payload: Payload, soon: date, nights: int) -> None:
    data = payload(check_out=(soon + timedelta(days=nights)).isoformat())
    response = client.post("/reservar/", data, headers=JSON)
    assert response.status_code == 400
    assert "check_out" in response.json()["errors"]


def test_errors_keep_what_was_typed(client: Client, payload: Payload) -> None:
    response = client.post("/reservar/", payload(guest_email="mal", guest_name="Ana <b>Prueba"))
    html = response.content.decode()
    assert response.status_code == 400
    assert "Revisa el correo" in html
    assert 'value="Ana &lt;b&gt;Prueba"' in html


def test_sold_out_is_a_conflict(client: Client, payload: Payload) -> None:
    for _ in range(2):
        assert client.post("/reservar/", payload(), headers=JSON).status_code == 201
    response = client.post("/reservar/", payload(), headers=JSON)
    assert response.status_code == 409
    assert "acaba de ocuparse" in response.json()["errors"]["__all__"][0]


def test_forged_forms_are_rejected(payload: Payload) -> None:
    client = Client(enforce_csrf_checks=True)
    assert client.post("/reservar/", payload(), headers=JSON).status_code == 403


def test_too_many_attempts_are_slowed_down(client: Client, payload: Payload) -> None:
    bad = payload(guest_email="")
    codes = [client.post("/reservar/", bad, headers=JSON).status_code for _ in range(11)]
    assert codes == [400] * 10 + [429]
    response = client.post("/reservar/", bad)
    assert response["Retry-After"] == "60"
    assert response["Content-Type"] == "text/plain"
    assert client.get("/reservar/").status_code == 200


def test_the_limit_cannot_be_dodged_with_a_fake_header(client: Client, payload: Payload) -> None:
    bad = payload(guest_email="")
    for n in range(10):
        client.post("/reservar/", bad, headers={**JSON, "X-Forwarded-For": f"10.0.0.{n}"})
    response = client.post("/reservar/", bad, headers={**JSON, "X-Forwarded-For": "10.0.9.9"})
    assert response.status_code == 429


def test_behind_a_proxy_each_visitor_has_a_limit(
    client: Client, payload: Payload, settings: Any
) -> None:
    settings.TRUSTED_PROXIES = 1
    bad = payload(guest_email="")
    for n in range(11):  # lo que escribe el visitante a la izquierda se ignora
        spoofed = {**JSON, "X-Forwarded-For": f"1.1.1.{n}, 203.0.113.5"}
        last = client.post("/reservar/", bad, headers=spoofed)
    assert last.status_code == 429
    other = client.post("/reservar/", bad, headers={**JSON, "X-Forwarded-For": "203.0.113.6"})
    assert other.status_code == 400


# --- Precio y calendario -------------------------------------------------------------------------


def test_the_quoted_price_is_the_price_charged(client: Client, payload: Payload) -> None:
    data = payload(extras=["cena"])
    quoted = client.get("/api/cotizar/", data).json()
    client.post("/reservar/", data, headers=JSON)
    assert quoted["available"] is True
    assert quoted["total"] == float(Booking.objects.get().total)


def test_quote_warns_when_full(client: Client, payload: Payload) -> None:
    RoomUnit.objects.filter(room_type__slug="fondo").update(is_active=False)
    assert client.get("/api/cotizar/", payload()).json()["available"] is False


def test_quote_explains_errors(client: Client, catalog: None) -> None:
    response = client.get("/api/cotizar/")
    assert response.status_code == 400
    assert set(response.json()["errors"]) == {"room", "check_in", "check_out", "guests"}


def test_calendar_month(client: Client, catalog: None) -> None:
    today = timezone.localdate()
    days = client.get("/api/calendario/fondo/").json()["days"]
    assert len(days) >= 28
    assert {day["free"] for day in days if day["date"] >= today.isoformat()} == {2}


@pytest.mark.parametrize("month", ["2020-01", "9999-12", "2027-13", "hola", ""])
def test_calendar_rejects_odd_months(client: Client, catalog: None, month: str) -> None:
    assert client.get("/api/calendario/fondo/", {"mes": month}).status_code == 400


def test_rooms_off_sale_disappear(client: Client, fondo: RoomType, payload: Payload) -> None:
    RoomType.objects.filter(pk=fondo.pk).update(is_active=False)
    assert client.get("/habitaciones/fondo/").status_code == 404
    assert "/habitaciones/fondo/" not in client.get("/").content.decode()
    assert client.post("/reservar/", payload(), headers=JSON).status_code == 400


# --- Mi reserva ----------------------------------------------------------------------------------


def test_cancel_from_the_booking_page(client: Client, ask: Ask) -> None:
    booking = create_booking(ask())
    url = booking.get_absolute_url()
    assert client.get(f"{url}cancelar/").status_code == 405
    page = client.post(f"{url}cancelar/", follow=True)
    booking.refresh_from_db()
    assert booking.is_cancelled
    assert "Reserva cancelada" in page.content.decode()


def test_late_cancellation_is_refused(client: Client, ask: Ask) -> None:
    today = timezone.localdate()
    booking = create_booking(
        ask(check_in=today + timedelta(days=6), check_out=today + timedelta(days=8))
    )
    page = client.post(f"{booking.get_absolute_url()}cancelar/", follow=True)
    booking.refresh_from_db()
    assert not booking.is_cancelled
    assert "ya pasó" in page.content.decode()


def test_last_day_to_cancel_still_counts(ask: Ask) -> None:
    today = timezone.localdate()
    booking = create_booking(
        ask(check_in=today + timedelta(days=7), check_out=today + timedelta(days=8))
    )
    assert booking.can_be_cancelled


def test_booking_page_is_private(client: Client, ask: Ask) -> None:
    response = client.get(create_booking(ask(guest_name="<script>x</script>")).get_absolute_url())
    html = response.content.decode()
    assert "no-store" in response["Cache-Control"]
    assert '<meta name="robots" content="noindex">' in html
    # «same-origin» no filtra el token fuera y, a la vez, deja funcionar el botón de cancelar.
    assert '<meta name="referrer" content="same-origin">' in html
    assert "<script>x" not in html


def test_lookup_needs_code_and_email(client: Client, ask: Ask) -> None:
    booking = create_booking(ask())
    good = {"code": booking.code.lower(), "email": "ANA@example.com"}
    assert client.post("/mi-reserva/", good)["Location"] == booking.get_absolute_url()
    wrong = client.post("/mi-reserva/", {**good, "email": "otra@example.com"})
    assert wrong.status_code == 200
    assert "No encontramos" in wrong.content.decode()


def test_the_classic_icon_address_works(client: Client, db: None) -> None:
    assert client.get("/favicon.ico")["Location"] == "/static/img/icono.svg"
