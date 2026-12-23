"""Validación de lo que envía el visitante."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from django import forms
from django.conf import settings
from django.utils import timezone

from apps.bookings.services import BookingRequest
from apps.hotel.models import Extra, RoomType


class StayForm(forms.Form):
    """Habitación, fechas, huéspedes y extras: lo justo para dar un precio."""

    room = forms.ModelChoiceField(
        RoomType.objects.active(),
        to_field_name="slug",
        label="Habitación",
        error_messages={
            "required": "Elige una habitación.",
            "invalid_choice": "Esa habitación no existe.",
        },
    )
    check_in = forms.DateField(
        label="Entrada", error_messages={"required": "Elige el día de entrada."}
    )
    check_out = forms.DateField(
        label="Salida", error_messages={"required": "Elige el día de salida."}
    )
    guests = forms.IntegerField(label="Huéspedes", min_value=1, max_value=12)
    extras = forms.ModelMultipleChoiceField(
        Extra.objects.active(), to_field_name="slug", required=False, label="Extras"
    )

    def clean(self) -> dict[str, Any]:
        data = super().clean() or self.cleaned_data
        check_in, check_out = data.get("check_in"), data.get("check_out")
        room, guests = data.get("room"), data.get("guests")
        today = timezone.localdate()
        limits = settings.HOTEL

        if check_in and check_in < today:
            self.add_error("check_in", "La entrada no puede ser una fecha pasada.")
        elif check_in and check_in > today + timedelta(days=limits.booking_window_days):
            self.add_error("check_in", "Todavía no abrimos reservas para esa fecha.")
        if check_in and check_out:
            nights = (check_out - check_in).days
            if nights < 1:
                self.add_error(
                    "check_out", "La salida debe ser al menos un día después de la entrada."
                )
            elif nights > limits.max_nights:
                self.add_error("check_out", f"La estancia máxima es de {limits.max_nights} noches.")
        if room and guests and guests > room.max_guests:
            self.add_error("guests", f"{room.name} admite hasta {room.max_guests} huéspedes.")
        return data

    def to_request(self) -> BookingRequest:
        return BookingRequest(**{**self.cleaned_data, "extras": list(self.cleaned_data["extras"])})


class BookingForm(StayForm):
    """La estancia más los datos de quien reserva."""

    guest_name = forms.CharField(
        label="Nombre completo",
        min_length=3,
        max_length=120,
        error_messages={"required": "Escribe tu nombre."},
    )
    guest_email = forms.EmailField(
        label="Correo",
        error_messages={
            "required": "Escribe tu correo.",
            "invalid": "Revisa el correo: falta algo.",
        },
    )
    guest_phone = forms.RegexField(
        r"^[+\d][\d\s().-]{6,28}$",
        label="Teléfono (opcional)",
        required=False,
        error_messages={"invalid": "Usa solo números, espacios y el signo +."},
    )
    notes = forms.CharField(
        label="¿Algo que debamos saber? (opcional)",
        max_length=600,
        required=False,
        widget=forms.Textarea,
    )
    idempotency_key = forms.UUIDField(required=False, widget=forms.HiddenInput)


class LookupForm(forms.Form):
    code = forms.CharField(
        label="Código de reserva",
        min_length=8,
        max_length=8,
        error_messages={
            "required": "Escribe el código.",
            "min_length": "El código tiene 8 caracteres.",
        },
    )
    email = forms.EmailField(
        label="Correo con el que reservaste", error_messages={"required": "Escribe tu correo."}
    )

    def clean_code(self) -> str:
        return str(self.cleaned_data["code"]).upper()
