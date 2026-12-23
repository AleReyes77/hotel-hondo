from __future__ import annotations

from typing import Any

from django.db import connection
from django.http import HttpRequest, HttpResponse, HttpResponseRedirect, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.templatetags.static import static
from django.views.decorators.http import require_safe

from apps.hotel.content import OUTINGS, QUESTIONS
from apps.hotel.models import RoomType


def hotel_schema(request: HttpRequest, rooms: list[RoomType]) -> dict[str, Any]:
    rates = [room.base_rate for room in rooms]
    return {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "Hotel",
                "name": "Hotel Hondo",
                "url": request.build_absolute_uri("/"),
                "image": request.build_absolute_uri(static("img/vista-fondo-1600.webp")),
                "address": {
                    "@type": "PostalAddress",
                    "addressLocality": "Little Corn Island",
                    "addressCountry": "NI",
                },
                "geo": {"@type": "GeoCoordinates", "latitude": 12.295, "longitude": -82.97},
                "priceRange": f"US${min(rates):.0f}–{max(rates):.0f}" if rates else None,
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": question.ask,
                        "acceptedAnswer": {"@type": "Answer", "text": question.answer},
                    }
                    for question in QUESTIONS
                ],
            },
        ],
    }


@require_safe
def home(request: HttpRequest) -> HttpResponse:
    rooms = list(RoomType.objects.active())
    context = {
        "rooms": rooms,
        "questions": QUESTIONS,
        "outings": OUTINGS,
        "schema": hotel_schema(request, rooms),
    }
    return render(request, "hotel/home.html", context)


@require_safe
def room(request: HttpRequest, slug: str) -> HttpResponse:
    rooms = list(RoomType.objects.active())
    current = get_object_or_404(RoomType.objects.active(), slug=slug)
    position = rooms.index(current)
    context = {
        "room": current,
        "deeper": rooms[position + 1] if position + 1 < len(rooms) else None,
        "shallower": rooms[position - 1] if position else None,
    }
    return render(request, "hotel/room.html", context)


@require_safe
def privacy(request: HttpRequest) -> HttpResponse:
    return render(request, "hotel/privacy.html")


@require_safe
def credits(request: HttpRequest) -> HttpResponse:
    return render(request, "hotel/credits.html")


@require_safe
def robots(request: HttpRequest) -> HttpResponse:
    lines = [
        "User-agent: *",
        "Disallow: /admin/",
        "Disallow: /reserva/",
        "Disallow: /api/",
        f"Sitemap: {request.build_absolute_uri('/sitemap.xml')}",
    ]
    return HttpResponse("\n".join(lines) + "\n", content_type="text/plain; charset=utf-8")


@require_safe
def health(request: HttpRequest) -> JsonResponse:
    """Para el balanceador: responde bien solo si la base también responde."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


@require_safe
def favicon(request: HttpRequest) -> HttpResponseRedirect:
    """El panel y algunos navegadores piden el icono por su nombre de siempre."""
    return HttpResponseRedirect(static("img/icono.svg"))
