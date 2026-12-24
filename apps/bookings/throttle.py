"""Límite de peticiones por visitante, para frenar abusos en los formularios."""

from __future__ import annotations

from collections.abc import Callable
from functools import wraps
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.http import HttpRequest, HttpResponse, JsonResponse

View = Callable[..., HttpResponse]


def client_ip(request: HttpRequest) -> str:
    """IP real del visitante, contando solo los proxies que son nuestros."""
    hops = settings.TRUSTED_PROXIES
    if hops:
        chain = [ip.strip() for ip in request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")]
        if len(chain) >= hops and chain[-hops]:
            return str(chain[-hops])
    return str(request.META.get("REMOTE_ADDR", ""))


def throttle(scope: str, limit: int, seconds: int, method: str = "POST") -> Callable[[View], View]:
    def decorator(view: View) -> View:
        @wraps(view)
        def wrapper(request: HttpRequest, *args: Any, **kwargs: Any) -> HttpResponse:
            if request.method != method:
                return view(request, *args, **kwargs)
            key = f"throttle:{scope}:{client_ip(request)}"
            cache.add(key, 0, seconds)
            try:
                count = cache.incr(key)
            except ValueError:  # la clave venció entre las dos llamadas
                count = 1
            if count > limit:
                minutes = max(1, round(seconds / 60))
                wait = "un minuto" if minutes == 1 else f"{minutes} minutos"
                message = f"Demasiados intentos seguidos. Espera {wait} y vuelve a probar."
                response: HttpResponse
                if request.headers.get("Accept", "").startswith("application/json"):
                    response = JsonResponse({"errors": {"__all__": [message]}}, status=429)
                else:
                    response = HttpResponse(message, content_type="text/plain", status=429)
                response["Retry-After"] = str(seconds)
                return response
            return view(request, *args, **kwargs)

        return wrapper

    return decorator
