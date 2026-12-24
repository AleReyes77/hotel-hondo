"""Correos al huésped, como tareas de Django.

En desarrollo se ejecutan al momento. En producción basta con cambiar `TASKS` a un backend con
cola para que la página no espere al servidor de correo.
"""

from django.conf import settings
from django.core.mail import send_mail
from django.tasks import task
from django.template.loader import render_to_string

from apps.bookings.models import Booking


def _send(booking_id: int, template: str, subject: str) -> None:
    booking = Booking.objects.select_related("room_type", "unit").get(pk=booking_id)
    if not booking.guest_email:  # sus datos ya se borraron
        return
    send_mail(
        subject=subject.format(code=booking.code),
        message=render_to_string(template, {"booking": booking, "site": settings.SITE_URL}),
        from_email=None,
        recipient_list=[booking.guest_email],
    )


@task
def send_confirmation(booking_id: int) -> None:
    _send(booking_id, "emails/confirmation.txt", "Tu reserva en Hotel Hondo: {code}")


@task
def send_change(booking_id: int) -> None:
    _send(booking_id, "emails/change.txt", "Tu reserva {code} cambió")


@task
def send_cancellation(booking_id: int) -> None:
    _send(booking_id, "emails/cancellation.txt", "Reserva {code} cancelada")
