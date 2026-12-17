# Salas Argentina

Aplicación web para organizar salas privadas de Free Fire en modo SOLO, con un máximo de 48 jugadores y una única sala activa.

## Funciones implementadas

- Perfil por ID de Free Fire: nickname, WhatsApp, alias de Mercado Pago y consentimiento para compartir el contacto.
- Recuperación del perfil al volver a ingresar el ID de Free Fire.
- Panel de administración con autenticación validada en Cloudflare Worker.
- Creación, actualización, finalización y cierre de la sala activa.
- Inscripción de jugadores, control de duplicados y límite de 48 participantes.
- Roster público con nickname, ID y WhatsApp autorizado.
- Alias de Mercado Pago visible únicamente para administración.
- ID y contraseña de la sala disponibles solamente para jugadores inscriptos.
- Al cerrar la jornada se eliminan la sala y sus inscripciones; los perfiles se conservan.

## Kills y premios

Free Fire es la fuente de verdad de las kills. La aplicación no registra kills, no calcula rankings ni valida resultados automáticamente. La administración contrasta los resultados en el juego y gestiona manualmente los premios usando el ID y el alias del jugador.

## Arquitectura

- Frontend estático: GitHub Pages.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Notificaciones administrativas: integración de Telegram preparada en el Worker.

El navegador no accede directamente a D1. Los secretos administrativos y de Telegram no deben incluirse en los archivos del frontend ni en Git.

## Estado de integraciones

- **Cloudflare Worker + D1:** implementados y probados en el entorno aislado de staging.
- **Autenticación administrativa:** implementada y probada en staging.
- **Telegram:** código de notificaciones implementado; faltan configurar los secretos del bot y probar el envío real.
- **Mercado Pago:** Checkout Pro y webhook no están implementados. No hay cobros, payouts ni reembolsos automáticos.

## Entorno local de pruebas

Esta rama apunta al Worker y a la base D1 de staging. No cambiar `worker/wrangler.toml` para apuntar a producción durante las pruebas.

Desde la carpeta del proyecto, iniciar el frontend con:

```cmd
python -m http.server 5500
```

Abrir `http://localhost:5500/`. El Worker de staging permite el origen local `http://localhost:5500`.

Para validar el Worker:

```cmd
cd worker
npm run typecheck
python scripts/check_migration.py
```

Las pruebas del ciclo de sala confirmaron que al cerrar una jornada se eliminan la sala y sus inscripciones, mientras que el perfil del jugador permanece en D1.

## Documentación

- `docs/arquitectura.md`: arquitectura, reglas y decisiones del producto.
- `docs/modelo-de-datos.md`: estructura lógica de datos.
- `docs/contrato-api.md`: endpoints y contratos HTTP.
