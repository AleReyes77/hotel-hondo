"""Desarrollo: SQLite, correos por consola y sin HTTPS."""

from config.settings.base import *  # noqa: F403
from config.settings.base import BASE_DIR

DEBUG = True
SECRET_KEY = "solo-para-desarrollo-no-usar-en-produccion"  # noqa: S105
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]", "testserver"]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
        "OPTIONS": {
            # IMMEDIATE evita que dos reservas simultáneas lean lo mismo antes de escribir.
            "transaction_mode": "IMMEDIATE",
            "timeout": 10,
        },
    }
}
MAILERS = {"default": {"BACKEND": "django.core.mail.backends.console.EmailBackend"}}
