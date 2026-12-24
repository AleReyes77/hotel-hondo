"""Reservas. La base de datos garantiza que una misma noche nunca se venda dos veces."""

from __future__ import annotations

import secrets
import uuid
from datetime import date, timedelta
from typing import ClassVar

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.urls import reverse
from django.utils import timezone

from apps.hotel.models import Extra, RoomType, RoomUnit

# Sin 0/O ni 1/I/L: el código se dicta por teléfono.
CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))


class Booking(models.Model):
    class Status(models.TextChoices):
        CONFIRMED = "confirmed", "confirmada"
        CANCELLED = "cancelled", "cancelada"

    token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    code = models.CharField("código", max_length=8, unique=True, default=new_code, editable=False)
    idempotency_key = models.UUIDField(unique=True, null=True, editable=False)
    status = models.CharField(
        "estado", max_length=10, choices=Status, default=Status.CONFIRMED, db_index=True
    )

    room_type = models.ForeignKey(RoomType, on_delete=models.PROTECT, verbose_name="tipo")
    unit = models.ForeignKey(RoomUnit, on_delete=models.PROTECT, verbose_name="habitación")
    check_in = models.DateField("entrada", db_index=True)
    check_out = models.DateField("salida")
    guests = models.PositiveSmallIntegerField("huéspedes")

    guest_name = models.CharField("nombre", max_length=120)
    guest_email = models.EmailField("correo")
    guest_phone = models.CharField("teléfono", max_length=30, blank=True)
    notes = models.TextField("notas", max_length=600, blank=True)

    # El precio se guarda como se vendió: cambiar una tarifa no altera reservas pasadas.
    nights_total = models.DecimalField("alojamiento", max_digits=10, decimal_places=2)
    discount = models.DecimalField("descuento", max_digits=10, decimal_places=2)
    extras_total = models.DecimalField("extras", max_digits=10, decimal_places=2)
    tax = models.DecimalField("impuestos", max_digits=10, decimal_places=2)
    total = models.DecimalField("total", max_digits=10, decimal_places=2)

    created_at = models.DateTimeField("creada", auto_now_add=True)
    cancelled_at = models.DateTimeField("cancelada", null=True, blank=True)

    class Meta:
        verbose_name = "reserva"
        verbose_name_plural = "reservas"
        ordering: ClassVar = ["-created_at"]
        constraints: ClassVar = [
            models.CheckConstraint(
                condition=Q(check_out__gt=F("check_in")), name="booking_dates_in_order"
            ),
            models.CheckConstraint(condition=Q(guests__gte=1), name="booking_guests_min_one"),
            models.CheckConstraint(condition=Q(total__gte=0), name="booking_total_not_negative"),
        ]

    def __str__(self) -> str:
        # Sin el nombre: este texto queda en el historial del panel aunque se borren los datos.
        return self.code

    def get_absolute_url(self) -> str:
        return reverse("bookings:detail", kwargs={"token": self.token})

    @property
    def nights(self) -> int:
        return (self.check_out - self.check_in).days

    @property
    def free_cancellation_until(self) -> date:
        return self.check_in - timedelta(days=settings.HOTEL.free_cancellation_days)

    @property
    def is_cancelled(self) -> bool:
        return self.status == self.Status.CANCELLED

    @property
    def can_be_cancelled(self) -> bool:
        return not self.is_cancelled and timezone.localdate() <= self.free_cancellation_until


class BookingExtra(models.Model):
    booking = models.ForeignKey(Booking, on_delete=models.CASCADE, related_name="extras")
    extra = models.ForeignKey(Extra, on_delete=models.PROTECT, verbose_name="extra")
    name = models.CharField("nombre", max_length=80)
    amount = models.DecimalField("importe", max_digits=10, decimal_places=2)

    class Meta:
        verbose_name = "extra reservado"
        verbose_name_plural = "extras reservados"
        ordering: ClassVar = ["pk"]
        constraints: ClassVar = [
            models.UniqueConstraint(fields=["booking", "extra"], name="booking_extra_once"),
        ]

    def __str__(self) -> str:
        return self.name


class Closure(models.Model):
    """Días en que una habitación no se vende: una reparación, una limpieza a fondo."""

    unit = models.ForeignKey(RoomUnit, on_delete=models.PROTECT, verbose_name="habitación")
    starts_on = models.DateField("primera noche")
    ends_on = models.DateField("última noche")
    reason = models.CharField("motivo", max_length=120)
    created_at = models.DateTimeField("creado", auto_now_add=True)

    class Meta:
        verbose_name = "cierre"
        verbose_name_plural = "cierres por mantenimiento"
        ordering: ClassVar = ["-starts_on"]
        constraints: ClassVar = [
            models.CheckConstraint(
                condition=Q(ends_on__gte=F("starts_on")), name="closure_dates_in_order"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.unit} · {self.reason}"


class BookedNight(models.Model):
    """Una noche ocupada de una habitación, por una reserva o por un cierre.

    Una fila por noche permite que un simple índice único impida la doble venta, en SQLite y en
    PostgreSQL, sin bloqueos ni comprobaciones previas que fallen cuando dos personas reservan a
    la vez.
    """

    unit = models.ForeignKey(RoomUnit, on_delete=models.PROTECT, related_name="booked_nights")
    night = models.DateField("noche", db_index=True)
    booking = models.ForeignKey(
        Booking, on_delete=models.CASCADE, null=True, related_name="booked_nights"
    )
    closure = models.ForeignKey(
        Closure, on_delete=models.CASCADE, null=True, related_name="booked_nights"
    )

    class Meta:
        verbose_name = "noche ocupada"
        verbose_name_plural = "noches ocupadas"
        constraints: ClassVar = [
            models.UniqueConstraint(fields=["unit", "night"], name="one_booking_per_unit_night"),
            models.CheckConstraint(
                condition=Q(booking__isnull=False, closure__isnull=True)
                | Q(booking__isnull=True, closure__isnull=False),
                name="night_has_one_owner",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.unit} · {self.night}"
