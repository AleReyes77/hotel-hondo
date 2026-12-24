# Hotel Hondo

![Portada: la palabra HONDO medio hundida en el mar, con las dos O convertidas en ventanas redondas](docs/portada.webp)

Un hotel con catorce habitaciones entre 8 y 20 metros bajo el mar, frente a Little Corn Island, en el Caribe de Nicaragua. Bajar por la página es bajar por el agua: la luz se apaga, el rojo desaparece y la presión aprieta las letras, hasta tocar fondo a 32 metros. En el camino se eligen habitación y fechas, y se reserva.

> Hotel Hondo es ficticio. Las reservas quedan guardadas, pero no se cobra nada ni existe el hotel. El propio sitio lo avisa.

| Parte | Con qué está hecha |
| --- | --- |
| Servidor | Python 3.14, Django 6.1, Gunicorn, WhiteNoise |
| Datos | PostgreSQL en producción, SQLite en desarrollo |
| Escena | Three.js 0.188 y shaders GLSL propios |
| Movimiento | GSAP con ScrollTrigger y SplitText, Lenis |
| Interfaz | TypeScript sin framework, Vite 8 |

## Empezar

Hace falta Node 22 o posterior y Python 3.13 o posterior. En Windows, Python se usa dentro de WSL; el comando se encarga solo.

```powershell
npm install
npm start
```

El sitio abre en http://localhost:5550. En VS Code basta con **F5** («Abrir en el navegador»). El primer arranque crea el entorno de Python, la base de datos, el catálogo y unas reservas de ejemplo.

**Go Live** también funciona, con una copia en archivos: `npm run vista` la guarda en `vista/`. Se ve igual y calcula precios, pero no guarda reservas ni tiene panel, porque Go Live no ejecuta Python. Hay que repetir el comando después de cambiar el sitio.

## El panel de recepción

Está en `/admin/`. Antes hay que crear un usuario:

```bash
~/.venvs/hotel-hondo/bin/python manage.py createsuperuser
```

| Qué se hace | Dónde |
| --- | --- |
| Ver quién llega, quién sale y qué está libre las próximas cuatro semanas | Reservas, «Ver la ocupación» |
| Anotar una reserva por teléfono | Reservas, «Añadir», o una casilla libre del cuadro |
| Cambiar fechas, habitación, huéspedes o extras, con el precio recalculado | La ficha de la reserva, «Cambiar estancia» |
| Sacar una habitación de la venta por una reparación | Cierres por mantenimiento |
| Descargar reservas para Excel, cancelarlas o borrar los datos de un huésped | Acciones de la lista de reservas |
| Editar precios, temporadas y extras | Hotel |

La portada del panel muestra la ocupación, el precio medio, el ingreso por habitación disponible y la comisión que se habría llevado un portal. El grupo **Recepción**, que se crea solo, atiende reservas y cierres, pero no cambia precios ni ve ingresos.

## Trabajar en el código

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Recompila la interfaz con cada cambio |
| `npm run vista` | Guarda la copia para Go Live |
| `npm test` | Pruebas de la interfaz |
| `npm run typecheck` | Revisa los tipos de TypeScript |
| `pytest -n auto` | Pruebas del servidor (instala antes `requirements-dev.txt`) |
| `ruff check .` y `mypy .` | Estilo y tipos de Python |

Con `DATABASE_URL` apuntando a PostgreSQL, `pytest` corre las mismas pruebas allí, incluidas las de reservas simultáneas.

La estructura y las decisiones están en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md). Los precios base, el impuesto, los descuentos y los plazos se cambian en [config/rules.py](config/rules.py) y en el panel.

## Publicar

Con Docker:

```bash
cp .env.example .env     # completa SECRET_KEY y POSTGRES_PASSWORD
docker compose up --build --wait
```

El sitio queda en http://localhost:8000. Con un dominio, pon delante un proxy con HTTPS y ajusta `ALLOWED_HOSTS`, `SITE_URL`, `SECURE_SSL_REDIRECT=True` y `TRUSTED_PROXIES=1`.

Sin Docker, el orden es: `npm ci && npm run build`, `pip install -r requirements.txt`, y con las variables de `.env.example` más `DATABASE_URL` y `DJANGO_SETTINGS_MODULE=config.settings.prod`: `migrate`, `createcachetable`, `poblar`, `collectstatic` y `gunicorn config.wsgi`.

Antes de abrirlo a clientes reales faltan tres decisiones que no son de código: conectar un cobro en línea, usar un servidor de correo propio y revisar el aviso de privacidad con las leyes del país.

## Créditos y licencia

Fotos, video y tipografías: [docs/CREDITOS.md](docs/CREDITOS.md). El código y el diseño son de Alejandro Reyes, con todos los derechos reservados: ver [LICENSE](LICENSE).
