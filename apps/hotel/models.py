"""Catálogo del hotel: tipos de habitación, unidades físicas, temporadas y extras."""

from __future__ import annotations

from typing import ClassVar

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.urls import reverse


class ActiveQuerySet(models.QuerySet):  # type: ignore[type-arg]
    def active(self) -> ActiveQuerySet:
        return self.filter(is_active=True)


class RoomType(models.Model):
    """Un tipo de habitación. La profundidad es su rasgo principal y define el orden."""

    slug = models.SlugField("identificador", unique=True)
    name = models.CharField("nombre", max_length=60)
    depth_m = models.PositiveSmallIntegerField("profundidad (m)", unique=True)
    tagline = models.CharField("frase", max_length=140)
    description = models.TextField("descripción")
    view = models.CharField("vista", max_length=140)
    bed = models.CharField("cama", max_length=80)
    size_m2 = models.PositiveSmallIntegerField("superficie (m²)")
    max_guests = models.PositiveSmallIntegerField("huéspedes", validators=[MinValueValidator(1)])
    base_rate = models.DecimalField("tarifa base por noche", max_digits=8, decimal_places=2)
    features = models.JSONField("incluye", default=list, blank=True)
    is_active = models.BooleanField("a la venta", default=True)

    objects = ActiveQuerySet.as_manager()

    class Meta:
        verbose_name = "tipo de habitación"
        verbose_name_plural = "tipos de habitación"
        ordering: ClassVar = ["depth_m"]
        constraints: ClassVar = [
            models.CheckConstraint(condition=Q(base_rate__gt=0), name="roomtype_rate_positive"),
            models.CheckConstraint(condition=Q(max_guests__gte=1), name="roomtype_guests_min_one"),
        ]

    def __str__(self) -> str:
        return f"{self.name} ({self.depth_m} m)"

    def get_absolute_url(self) -> str:
        return reverse("hotel:room", kwargs={"slug": self.slug})


class RoomUnit(models.Model):
    """Una habitación física. Las reservas ocupan unidades, no tipos."""

    room_type = models.ForeignKey(
        RoomType, on_delete=models.PROTECT, related_name="units", verbose_name="tipo"
    )
    code = models.CharField("código", max_length=8, unique=True)
    is_active = models.BooleanField("disponible", default=True)

    objects = ActiveQuerySet.as_manager()

    class Meta:
        verbose_name = "habitación"
        verbose_name_plural = "habitaciones"
        ordering: ClassVar = ["code"]

    def __str__(self) -> str:
        return self.code


class Season(models.Model):
    """Un periodo con su propio multiplicador. Si dos se cruzan, gana el más alto."""

    name = models.CharField("nombre", max_length=60)
    starts_on = models.DateField("desde")
    ends_on = models.DateField("hasta (incluido)")
    multiplier = models.DecimalField("multiplicador", max_digits=4, decimal_places=2)

    class Meta:
        verbose_name = "temporada"
        verbose_name_plural = "temporadas"
        ordering: ClassVar = ["starts_on"]
        constraints: ClassVar = [
            models.CheckConstraint(
                condition=Q(ends_on__gte=F("starts_on")), name="season_dates_in_order"
            ),
            models.CheckConstraint(
                condition=Q(multiplier__gt=0), name="season_multiplier_positive"
            ),
        ]

    def __str__(self) -> str:
        return self.name


class Extra(models.Model):
    """Un servicio que se suma a la estancia."""

    class Charge(models.TextChoices):
        STAY = "stay", "por estancia"
        NIGHT = "night", "por noche"
        GUEST = "guest", "por persona"

    slug = models.SlugField("identificador", unique=True)
    name = models.CharField("nombre", max_length=80)
    description = models.CharField("descripción", max_length=180)
    price = models.DecimalField("precio", max_digits=8, decimal_places=2)
    charge = models.CharField("se cobra", max_length=5, choices=Charge)
    order = models.PositiveSmallIntegerField("orden", default=0)
    is_active = models.BooleanField("a la venta", default=True)

    objects = ActiveQuerySet.as_manager()

    class Meta:
        verbose_name = "extra"
        verbose_name_plural = "extras"
        ordering: ClassVar = ["order", "name"]
        constraints: ClassVar = [
            models.CheckConstraint(condition=Q(price__gte=0), name="extra_price_not_negative"),
        ]

    def __str__(self) -> str:
        return self.name
