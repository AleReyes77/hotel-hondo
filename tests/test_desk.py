"""La recepción: reservas por teléfono, cambios, cierres, ocupación, datos y permisos."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, timedelta
from typing import Any
from unittest.mock import patch

import pytest
from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Group, Permission, User
from django.core import mail
from django.test import Client
from django.utils import timezone

from apps.bookings import metrics
from apps.bookings.board import board
from apps.bookings.models import BookedNight, Booking, Closure
from apps.bookings.services import (
    BookingRequest,
    CancelledBookingError,
    NoAvailabilityError,
    cancel_booking,
    change_booking,
    close_unit,
    create_booking,
    forget_guest,
    free_units,
)
from apps.hotel.models import Extra, RoomType, RoomUnit

Ask = Callable[..., BookingRequest]
Payload = Callable[..., dict[str, Any]]
BOOKINGS = "/admin/bookings/booking/"
CLOSURES = "/admin/bookings/closure/"


@pytest.fixture
def desk(catalog: None) -> Client:
    """Una sesión con el grupo de recepción, sin ser administrador."""
    user = User.objects.create_user("recepcion", is_staff=True)
    user.groups.add(Group.objects.get(name="Recepción"))
    client = Client()
    client.force_login(user)
    return client


def closure(fondo: RoomType, start: date, nights: int = 3) -> Closure:
    unit = fondo.units.get(code="20-1")
    end = start + timedelta(days=nights - 1)
    return Closure(unit=unit, starts_on=start, ends_on=end, reason="Cambio del cristal")


# --- Cambiar una estancia ------------------------------------------------------------------------


def test_changing_dates_moves_the_nights_and_the_price(ask: Ask, soon: date) -> None:
    booking = create_booking(ask())
    later = soon + timedelta(days=20)
    extra = Extra.objects.get(slug="cena")
    changed = change_booking(
        booking, ask(check_in=later, check_out=later + timedelta(days=5), extras=[extra])
    )
    assert changed.pk == booking.pk
    assert changed.code == booking.code
    assert [night.night for night in changed.booked_nights.order_by("night")] == [
        later + timedelta(days=offset) for offset in range(5)
    ]
    assert changed.discount > 0
    assert changed.extras.get().amount == 170
    assert changed.total != booking.total


def test_extending_keeps_the_same_room(ask: Ask, soon: date) -> None:
    create_booking(ask())
    second = create_booking(ask())
    changed = change_booking(second, ask(check_out=soon + timedelta(days=4)))
    assert changed.unit == second.unit


def test_a_change_without_room_leaves_everything_as_it_was(ask: Ask, soon: date) -> None:
    busy = soon + timedelta(days=10)
    for _ in range(2):
        create_booking(ask(check_in=busy, check_out=busy + timedelta(days=2)))
    booking = create_booking(ask(extras=[Extra.objects.get(slug="cena")]))
    with pytest.raises(NoAvailabilityError):
        change_booking(booking, ask(check_in=busy, check_out=busy + timedelta(days=1)))
    booking.refresh_from_db()
    assert booking.check_in == soon
    assert booking.booked_nights.count() == 3
    assert booking.extras.count() == 1


def test_a_cancelled_booking_cannot_change(ask: Ask) -> None:
    booking = create_booking(ask())
    cancel_booking(booking)
    with pytest.raises(CancelledBookingError):
        change_booking(booking, ask())


# --- Cerrar habitaciones -------------------------------------------------------------------------


def test_a_closed_room_is_not_sold(ask: Ask, fondo: RoomType, soon: date) -> None:
    close_unit(closure(fondo, soon))
    assert [unit.code for unit in free_units(fondo, soon, soon + timedelta(days=1))] == ["20-2"]
    create_booking(ask())
    with pytest.raises(NoAvailabilityError):
        create_booking(ask())
    Closure.objects.get().delete()
    assert create_booking(ask()).unit.code == "20-1"


def test_a_sold_night_cannot_be_closed(ask: Ask, fondo: RoomType, soon: date) -> None:
    create_booking(ask())
    with pytest.raises(NoAvailabilityError):
        close_unit(closure(fondo, soon + timedelta(days=2)))
    assert not Closure.objects.exists()


def test_closed_nights_do_not_count_as_empty(ask: Ask, fondo: RoomType) -> None:
    today = timezone.localdate()
    create_booking(ask(check_in=today, check_out=today + timedelta(days=1)))
    second = RoomUnit.objects.get(code="20-2")
    close_unit(Closure(unit=second, starts_on=today, ends_on=today, reason="Limpieza"))
    result = metrics.summary(1)
    assert result.occupancy == pytest.approx(100 / 13)
    assert result.arrivals_today == 1


# --- Cuadro de ocupación -------------------------------------------------------------------------


def test_board_joins_the_nights_of_a_stay(
    ask: Ask, fondo: RoomType, soon: date, django_assert_num_queries: Any
) -> None:
    first = create_booking(ask())
    second = create_booking(
        ask(check_in=soon + timedelta(days=3), check_out=soon + timedelta(days=5))
    )
    assert first.unit == second.unit
    close_unit(
        Closure(unit=fondo.units.get(code="20-2"), starts_on=soon, ends_on=soon, reason="Luz")
    )
    with django_assert_num_queries(2):
        result = board(soon, 7)
    rows = {row.unit.code: row.cells for row in result.rows}
    assert [(cell.booking, cell.nights) for cell in rows["20-1"]] == [
        (first, 3),
        (second, 2),
        (None, 1),
        (None, 1),
    ]
    assert rows["20-2"][0].closure is not None
    assert all(sum(cell.nights for cell in cells) == 7 for cells in rows.values())


def test_board_page_lists_who_comes_and_goes(desk: Client, ask: Ask) -> None:
    today = timezone.localdate()
    day = timedelta(days=1)
    create_booking(ask(guest_name="Llega Hoy", check_in=today, check_out=today + day))
    create_booking(ask(guest_name="Sale Hoy", check_in=today - day, check_out=today))
    html = desk.get(f"{BOOKINGS}ocupacion/").content.decode()
    assert "Llegan hoy (1)" in html
    assert "Salen hoy (1)" in html
    assert "Siguen alojados (0)" in html


@pytest.mark.parametrize("start", ["", "hola", "2026-02-31", "0001-01-01", "9999-12-31"])
def test_board_ignores_odd_dates(desk: Client, start: str) -> None:
    assert desk.get(f"{BOOKINGS}ocupacion/", {"desde": start}).status_code == 200


# --- Pantallas del panel -------------------------------------------------------------------------


def test_desk_books_by_phone(
    desk: Client, payload: Payload, django_capture_on_commit_callbacks: Any
) -> None:
    assert desk.get(f"{BOOKINGS}add/?entrada=2026-12-31&tipo=fondo").status_code == 200
    with django_capture_on_commit_callbacks(execute=True):
        response = desk.post(f"{BOOKINGS}add/", payload())
    booking = Booking.objects.get()
    assert response["Location"] == f"{BOOKINGS}{booking.pk}/change/"
    assert booking.code in mail.outbox[0].subject
    assert LogEntry.objects.get().object_repr == booking.code


def test_desk_sees_why_a_booking_failed(desk: Client, payload: Payload) -> None:
    RoomUnit.objects.filter(room_type__slug="fondo").update(is_active=False)
    full = desk.post(f"{BOOKINGS}add/", payload())
    assert full.status_code == 400
    assert "No queda una misma habitación" in full.content.decode()
    assert (
        "Escribe el nombre del huésped"
        in desk.post(f"{BOOKINGS}add/", payload(guest_name="")).content.decode()
    )


def test_desk_changes_a_stay(
    desk: Client, ask: Ask, payload: Payload, django_capture_on_commit_callbacks: Any
) -> None:
    booking = create_booking(ask())
    page = f"{BOOKINGS}{booking.pk}/estancia/"
    assert booking.check_in.isoformat() in desk.get(page).content.decode()
    with django_capture_on_commit_callbacks(execute=True):
        html = desk.post(page, payload(guests=1), follow=True).content.decode()
    booking.refresh_from_db()
    assert booking.nights == 2
    assert "El total pasa de" in html
    assert "cambió" in mail.outbox[0].subject
    assert booking.get_absolute_url() in mail.outbox[0].body


def test_a_guest_already_here_can_stay_longer(desk: Client, ask: Ask, payload: Payload) -> None:
    today = timezone.localdate()
    booking = create_booking(ask(check_in=today - timedelta(days=2), check_out=today))
    data = payload(
        check_in=booking.check_in.isoformat(), check_out=(today + timedelta(days=1)).isoformat()
    )
    assert desk.post(f"{BOOKINGS}{booking.pk}/estancia/", data).status_code == 302
    before = payload(check_in=(booking.check_in - timedelta(days=1)).isoformat())
    assert desk.post(f"{BOOKINGS}{booking.pk}/estancia/", before).status_code == 400


def test_a_stay_can_change_even_if_its_room_left_the_catalog(
    desk: Client, ask: Ask, payload: Payload
) -> None:
    booking = create_booking(ask())
    RoomType.objects.filter(slug="fondo").update(is_active=False)
    assert desk.post(f"{BOOKINGS}{booking.pk}/estancia/", payload()).status_code == 302


def test_cancelled_stays_are_not_editable(desk: Client, ask: Ask) -> None:
    booking = create_booking(ask())
    page = f"{BOOKINGS}{booking.pk}/estancia/"
    with patch("apps.bookings.admin.change_booking", side_effect=CancelledBookingError):
        data = {"room": "fondo", "check_in": booking.check_in, "check_out": booking.check_out}
        late = desk.post(page, {**data, "guests": 2}, follow=True)
    assert "hace un momento" in late.content.decode()
    cancel_booking(booking)
    assert "Una reserva cancelada no se cambia" in desk.get(page, follow=True).content.decode()


def test_desk_closes_and_reopens_a_room(desk: Client, ask: Ask, soon: date) -> None:
    unit = RoomUnit.objects.get(code="20-1")
    data = {"unit": unit.pk, "starts_on": soon, "ends_on": soon, "reason": "Cristal"}
    booking = create_booking(ask())
    clash = desk.post(f"{CLOSURES}add/", data)
    assert clash.status_code == 400
    assert booking.code in clash.content.decode()

    cancel_booking(booking)
    assert desk.post(f"{CLOSURES}add/", data).status_code == 302
    assert "ya está cerrada" in desk.post(f"{CLOSURES}add/", data).content.decode()
    assert BookedNight.objects.count() == 1
    pk = Closure.objects.get().pk
    assert desk.post(f"{CLOSURES}{pk}/delete/", {"post": "yes"}).status_code == 302
    assert not BookedNight.objects.exists()


@pytest.mark.parametrize("nights", [-1, 400])
def test_closures_have_a_sensible_length(desk: Client, soon: date, nights: int) -> None:
    unit = RoomUnit.objects.get(code="20-1")
    end = soon + timedelta(days=nights)
    data = {"unit": unit.pk, "starts_on": soon, "ends_on": end, "reason": "Cristal"}
    assert desk.post(f"{CLOSURES}add/", data).status_code == 400


# --- Datos personales ----------------------------------------------------------------------------


def test_csv_opens_well_in_excel(desk: Client, ask: Ask) -> None:
    booking = create_booking(ask(guest_name="=HYPERLINK(1)", guest_phone="+505 8888 8888"))
    response = desk.post(BOOKINGS, {"action": "export_selected", "_selected_action": [booking.pk]})
    text = response.content.decode("utf-8")
    assert text.startswith("\ufeffcódigo,estado")
    assert "'=HYPERLINK(1)" in text
    assert "'+505 8888 8888" in text
    assert str(booking.total) in text


def test_forgetting_a_guest_keeps_the_accounts(ask: Ask) -> None:
    booking = create_booking(ask(guest_phone="+505 8888 8888", notes="Alergia al marisco"))
    assert forget_guest(booking) is False
    cancel_booking(booking)
    assert forget_guest(booking) is True
    total = booking.total
    booking.refresh_from_db()
    assert booking.guest_name == "Datos borrados"
    assert (booking.guest_email, booking.guest_phone, booking.notes) == ("", "", "")
    assert booking.total == total


def test_forgetting_from_the_panel_skips_pending_stays(desk: Client, ask: Ask) -> None:
    done, pending = create_booking(ask()), create_booking(ask())
    cancel_booking(done)
    action = {"action": "forget_selected", "_selected_action": [done.pk, pending.pk]}
    html = desk.post(BOOKINGS, action, follow=True).content.decode()
    assert "Reservas sin datos personales: 1" in html
    assert "Sin tocar: 1" in html


def test_nothing_is_sent_to_a_forgotten_guest(
    ask: Ask, django_capture_on_commit_callbacks: Any
) -> None:
    booking = create_booking(ask())
    Booking.objects.filter(pk=booking.pk).update(guest_email="")
    with django_capture_on_commit_callbacks(execute=True):
        cancel_booking(booking)
    assert mail.outbox == []


# --- Permisos ------------------------------------------------------------------------------------


def test_reception_does_not_touch_prices_or_see_income(desk: Client, fondo: RoomType) -> None:
    page = f"/admin/hotel/roomtype/{fondo.pk}/change/"
    assert desk.get(page).status_code == 200
    assert desk.post(page, {"base_rate": 1}).status_code == 403
    assert desk.get("/admin/auth/user/").status_code == 403
    home = desk.get("/admin/").content.decode()
    assert "Ocupación" in home
    assert "RevPAR" not in home


@pytest.mark.parametrize("page", ["ocupacion/", "add/", "{pk}/estancia/"])
def test_desk_pages_need_permission(client: Client, ask: Ask, page: str) -> None:
    url = BOOKINGS + page.format(pk=create_booking(ask()).pk)
    assert client.get(url).status_code == 302
    client.force_login(User.objects.create_user("curioso", is_staff=True))
    assert client.get(url).status_code == 403
    assert client.get(f"{CLOSURES}add/").status_code == 403


def test_a_viewer_cannot_cancel(client: Client, ask: Ask) -> None:
    booking = create_booking(ask())
    viewer = User.objects.create_user("lectura", is_staff=True)
    viewer.user_permissions.add(Permission.objects.get(codename="view_booking"))
    client.force_login(viewer)
    client.post(BOOKINGS, {"action": "cancel_selected", "_selected_action": [booking.pk]})
    booking.refresh_from_db()
    assert not booking.is_cancelled


def test_guessing_passwords_is_slowed_down(client: Client, db: None) -> None:
    data = {"username": "admin", "password": "123456"}
    codes = [client.post("/admin/login/", data).status_code for _ in range(11)]
    assert codes == [200] * 10 + [429]
    assert "5 minutos" in client.post("/admin/login/", data).content.decode()
