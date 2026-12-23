from __future__ import annotations

from typing import Any
from uuid import uuid4

from django import template
from django.conf import settings
from django.utils import timezone

from apps.bookings.forms import BookingForm
from apps.hotel.models import Extra, RoomType

register = template.Library()


@register.inclusion_tag("bookings/_form.html", takes_context=True)
def booking_form(
    context: dict[str, Any], form: BookingForm | None = None, room: RoomType | None = None
) -> dict[str, Any]:
    """El motor de reservas completo. Se usa en la portada, en cada habitación y en /reservar/."""
    rooms = list(RoomType.objects.active())
    form = form or BookingForm(initial={"idempotency_key": uuid4(), "guests": 2})
    slugs = [option.slug for option in rooms]
    chosen = str(form["room"].value() or (room.slug if room else ""))
    if chosen not in slugs:  # vino vacía o inventada en la dirección
        chosen = slugs[0] if slugs else ""
    return {
        "request": context.get("request"),
        "form": form,
        "rooms": rooms,
        "chosen": chosen,
        "chosen_extras": form["extras"].value() or [],
        "extras": Extra.objects.active(),
        "today": timezone.localdate(),
        "rules": settings.HOTEL,
        "demo": settings.DEMO_MODE,
    }
