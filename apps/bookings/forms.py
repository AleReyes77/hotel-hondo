"""Validación de lo que envía el visitante."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, ClassVar, cast

from django import forms
from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from apps.bookings.models import BookedNight, Booking, Closure
from apps.bookings.services import BookingRequest
from apps.hotel.models import Extra, RoomType

MAX_CLOSED_NIGHTS = 366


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

    def first_day(self) -> date:
        return timezone.localdate()

    def clean(self) -> dict[str, Any]:
        data = super().clean() or self.cleaned_data
        check_in, check_out = data.get("check_in"), data.get("check_out")
        room, guests = data.get("room"), data.get("guests")
        today = timezone.localdate()
        limits = settings.HOTEL

        if check_in and check_in < self.first_day():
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


# --- Recepción -----------------------------------------------------------------------------------


def desk_widgets(form: forms.BaseForm) -> None:
    """Calendario del navegador para las fechas y casillas para los extras."""
    for name in ("check_in", "check_out", "starts_on", "ends_on"):
        if name in form.fields:
            form.fields[name].widget = forms.DateInput(format="%Y-%m-%d", attrs={"type": "date"})
    extras = form.fields.get("extras")
    if isinstance(extras, forms.ModelMultipleChoiceField):
        extras.widget = forms.CheckboxSelectMultiple()
        extras.widget.choices = extras.choices


class DeskBookingForm(BookingForm):
    """La misma reserva, anotada por la recepción: por teléfono o en el mostrador."""

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        desk_widgets(self)
        self.fields["notes"].label = "Notas (opcional)"
        # Aquí no lee el huésped, sino quien lo atiende.
        for name, message in (
            ("guest_name", "Escribe el nombre del huésped."),
            ("guest_email", "Escribe el correo del huésped."),
        ):
            self.fields[name].error_messages["required"] = message


class ChangeStayForm(StayForm):
    """Cambia una estancia vendida. Quien ya está alojado conserva su día de entrada."""

    def __init__(self, *args: Any, booking: Booking, **kwargs: Any) -> None:
        self.booking = booking
        extras = [line.extra.slug for line in booking.extras.select_related("extra")]
        stay = {
            "room": booking.room_type.slug,
            "check_in": booking.check_in,
            "check_out": booking.check_out,
            "guests": booking.guests,
            "extras": extras,
        }
        super().__init__(*args, **{**kwargs, "initial": stay})
        # Lo que ya compró sigue siendo válido aunque hoy no esté a la venta.
        kept = Q(is_active=True) | Q(slug__in=[booking.room_type.slug, *extras])
        for name, model in (("room", RoomType), ("extras", Extra)):
            field = cast("forms.ModelChoiceField[Any]", self.fields[name])
            field.queryset = model.objects.filter(kept)
        desk_widgets(self)

    def first_day(self) -> date:
        return min(super().first_day(), self.booking.check_in)


class ClosureForm(forms.ModelForm):  # type: ignore[type-arg]
    class Meta:
        model = Closure
        fields: ClassVar = ["unit", "starts_on", "ends_on", "reason"]

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        desk_widgets(self)

    def clean(self) -> dict[str, Any]:
        data = super().clean() or self.cleaned_data
        unit, start, end = data.get("unit"), data.get("starts_on"), data.get("ends_on")
        if not (unit and start and end):
            return data
        if end < start:
            self.add_error("ends_on", "La última noche no puede ser anterior a la primera.")
        elif (end - start).days >= MAX_CLOSED_NIGHTS:
            self.add_error("ends_on", f"Un cierre dura como mucho {MAX_CLOSED_NIGHTS} noches.")
        else:
            taken = BookedNight.objects.filter(unit=unit, night__range=(start, end))
            codes = sorted({code for code in taken.values_list("booking__code", flat=True) if code})
            if codes:
                self.add_error(None, f"Antes hay que mover estas reservas: {', '.join(codes)}.")
            elif taken.exists():
                self.add_error(None, "Esa habitación ya está cerrada alguno de esos días.")
        return data
