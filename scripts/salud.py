"""Comprobación de salud del contenedor: termina con error si el sitio no responde."""

import http.client
import os
import sys

host = os.environ["ALLOWED_HOSTS"].split(",")[0].strip().lstrip(".")
connection = http.client.HTTPConnection("127.0.0.1", 8000, timeout=3)
connection.request("GET", "/salud/", headers={"Host": host})
sys.exit(connection.getresponse().status != 200)
