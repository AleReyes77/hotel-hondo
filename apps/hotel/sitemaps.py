from __future__ import annotations

from django.contrib.sitemaps import Sitemap
from django.urls import reverse

from apps.hotel.models import ActiveQuerySet, RoomType


class RoomSitemap(Sitemap):  # type: ignore[type-arg]
    priority = 0.8

    def items(self) -> ActiveQuerySet:
        return RoomType.objects.active()


class PageSitemap(Sitemap):  # type: ignore[type-arg]
    priority = 1.0

    def items(self) -> list[str]:
        return ["hotel:home", "bookings:book"]

    def location(self, item: str) -> str:
        return reverse(item)


SITEMAPS = {"paginas": PageSitemap, "habitaciones": RoomSitemap}
