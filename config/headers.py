"""Cabeceras de seguridad que Django no pone por su cuenta."""

from collections.abc import Callable

from django.http import HttpRequest
from django.http.response import HttpResponseBase

Handler = Callable[[HttpRequest], HttpResponseBase]


def security_headers(get_response: Handler) -> Handler:
    def middleware(request: HttpRequest) -> HttpResponseBase:
        response = get_response(request)
        response["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
        # Otra web no puede incrustar las fotos ni los videos de esta.
        response["Cross-Origin-Resource-Policy"] = "same-origin"
        return response

    return middleware
