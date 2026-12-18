# Salas Argentina

Aplicación web para organizar una única sala privada de Free Fire en modo SOLO, con hasta 48 jugadores.

## Funciones del núcleo implementadas y probadas en staging

- Perfil por ID de Free Fire: nickname, WhatsApp, alias de Mercado Pago y consentimiento de contacto.
- Recuperación de perfil por ID.
- Panel administrativo con autenticación en Cloudflare Worker.
- Creación, actualización, finalización y cierre de la sala activa.
- Inscripción con control de duplicados y límite de 48 jugadores.
- Número de asiento estable del 01 al 48, asignado por el servidor.
- Credenciales del juego visibles únicamente al jugador inscripto.
- Alias de Mercado Pago visible únicamente para administración.
- Al cerrar la jornada se eliminan sala e inscripciones; los perfiles permanecen.

## Telegram y YouTube

- Telegram privado: notificaciones de perfil ya probadas; el código de avisos de inscripción y estados está implementado en staging.
- Telegram público: código para publicar cada asiento y sala completa ya implementado; falta crear el canal y configurar `TELEGRAM_PUBLIC_CHAT_ID`.
- YouTube: enlace opcional y reproductor implementados en staging; falta la prueba visual con un directo real.

Telegram usa secretos separados: `TELEGRAM_CHAT_ID` para administración y `TELEGRAM_PUBLIC_CHAT_ID` para el canal público. El bot debe ser administrador del canal con permiso para publicar.

Una inscripción registrada no significa que se haya verificado un pago. Checkout Pro y webhook de Mercado Pago no están implementados.

## Kills

Free Fire es la fuente de verdad. La app no registra, calcula ni valida automáticamente kills o rankings. La administración revisa los resultados en el juego.

## Arquitectura y staging

- Frontend estático.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Esta rama apunta al Worker y a la base D1 aislados de staging. No cambiarla a producción durante las pruebas.

Desde la carpeta del proyecto, iniciar el frontend:

```cmd
python -m http.server 5500
```

Abrir `http://localhost:5500/`.

Validaciones locales:

```cmd
cd worker
npm run typecheck
python scripts/check_migration.py
```

## Documentación

- `docs/arquitectura.md`: arquitectura y reglas del producto.
- `docs/modelo-de-datos.md`: tablas, relaciones y restricciones.
- `docs/contrato-api.md`: rutas y respuestas.
- `docs/roadmap-crecimiento.md`: alcance acotado de Telegram y YouTube.
