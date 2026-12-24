# Arquitectura

```
config/            Configuración por entorno, rutas y reglas de negocio (rules.py)
apps/hotel/        Catálogo: habitaciones, temporadas, extras, páginas y `poblar`
apps/bookings/     Precios, disponibilidad, reservas, correos y panel de recepción
templates/         HTML. Todo el contenido se lee sin JavaScript
frontend/src/gl/   El mar en 3D: superficie, torre, peces, medusas y fondo
frontend/src/ui/   Calendario, formulario, menú, linterna, sonido, títulos
frontend/src/lib/  Cálculos puros y probados: profundidad, color del agua, fechas
```

## Reservas

**Nunca se vende dos veces la misma noche.** Cada noche ocupada es una fila (`BookedNight`) con una restricción única de habitación y fecha. Si dos personas reservan a la vez, la base de datos deja pasar a una y la otra recibe un aviso con el calendario actualizado. No depende de bloqueos en memoria, así que vale igual con uno o con veinte procesos.

**El precio lo decide el servidor.** El navegador solo muestra lo que responde `/api/cotizar/`; al reservar se calcula otra vez. El importe se guarda en la reserva: cambiar una tarifa no altera las anteriores.

**Un doble clic no duplica.** El formulario lleva una clave única. La misma clave con la misma estancia devuelve la reserva ya hecha.

**Un cambio es todo o nada.** Al cambiar una estancia se sueltan sus noches, se buscan las nuevas y se recalcula el precio en una sola transacción. Si no hay cupo, la base de datos lo deshace y la reserva queda como estaba.

**Una reparación ocupa noches igual que un huésped.** Un cierre (`Closure`) escribe en la misma tabla `BookedNight`, así que la misma restricción impide venderlas. Cada noche tiene un solo dueño, reserva o cierre, y lo comprueba la base de datos.

**Los correos salen después de guardar**, con las tareas de Django (`django.tasks`). Ahora se ejecutan en el momento; para enviarlos en segundo plano se cambia `TASKS` en la configuración y no hay que tocar el resto.

## Interfaz

**La profundidad manda.** Cada sección declara sus metros en el HTML (`data-depth`). Con eso se calculan el color del agua, la cámara, el ancho de las letras y el profundímetro.

**Todo tiene un plan B.** Sin WebGL quedan una foto fija del mar en la portada, el degradado y las demás fotos. Sin JavaScript funcionan la lectura y la reserva, con campos de fecha normales. Con «reducir movimiento» no hay zoom, partículas en marcha ni video automático.

**Un mar filmado.** Las olas y la luz de la portada son una sola grabación en bucle (`static/video/mar`): arriba, el mar a ras de agua; abajo, el sol visto desde el fondo. El shader las une en la línea del agua y las tiñe según la profundidad. Cada medusa es una celda de otro video. Los peces y la mantarraya son fotos recortadas sobre cuerpos curvos que nadan. `footage.ts` muestra primero un cuadro fijo, pone el video cuando ya corre y lo detiene cuando deja de verse.

**Fluidez.** La escena mide su propio ritmo y ajusta la resolución, no el contenido; si aun así no alcanza, detiene las grabaciones en su último cuadro. Lo que no se ve no se dibuja, y los shaders se compilan durante la carga. En pantallas táctiles los títulos se comprimen con transformaciones, porque cambiar el ancho de la letra obliga a recalcular la página en cada cuadro.

## Seguridad

- Política de contenido estricta (CSP) con un código distinto por visita; nada se carga de otros dominios.
- Cada reserva se abre con un enlace imposible de adivinar, y buscarla exige código y correo.
- Límite de intentos por visitante en reservas, búsquedas y entrada al panel. Con varios procesos, el contador vive en la base de datos o en Redis.
- Permisos por grupo: la recepción no cambia precios, no ve ingresos ni crea usuarios. Cada cambio queda en el historial, sin datos del huésped.
- Borrar los datos de un huésped conserva fechas e importes, y no se permite con la estancia pendiente.
- La descarga para Excel neutraliza las celdas que podrían ejecutarse como fórmula.
- En producción: HTTPS obligatorio, HSTS y cookies seguras. Falta una variable y el sitio no arranca.

## Crecer

El sitio no guarda nada en el proceso: se pueden levantar varias copias de `web` detrás de un balanceador, con la misma base de datos. El siguiente paso razonable es poner los archivos de `static/` en una CDN; ya llevan un hash en el nombre y pueden guardarse para siempre.
