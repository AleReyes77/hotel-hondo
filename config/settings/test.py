"""Pruebas: SQLite, o PostgreSQL si se define DATABASE_URL."""

import os
import tempfile
from pathlib import Path

import dj_database_url

from config.settings.dev import *  # noqa: F403
from config.settings.dev import DATABASES

DEBUG = False
# Las pruebas leen los archivos originales, no una carpeta ya publicada.
STATIC_ROOT = Path(tempfile.gettempdir()) / "hotel-hondo-static"
STATIC_ROOT.mkdir(exist_ok=True)
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# En un archivo, y no en memoria: las pruebas de concurrencia abren varias conexiones reales.
TEST_FILE = Path(tempfile.gettempdir()) / "hotel-hondo-test.sqlite3"
DATABASES = {"default": {**DATABASES["default"], "TEST": {"NAME": TEST_FILE}}}

if url := os.environ.get("DATABASE_URL"):
    DATABASES = {"default": {**dj_database_url.parse(url)}}
