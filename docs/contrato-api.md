# Contrato API — Salas Argentina

Contrato vigente para el frontend y Cloudflare Worker.

## Formato común

- Entorno de staging: `https://freefire-rooms-api-staging.barbervip.workers.dev`.
- Respuestas JSON UTF-8, sin caché.
- Errores con HTTP adecuado y campos `error` y `message`.
- Nunca enviar secretos de Mercado Pago, Telegram o administración al navegador.
- Las rutas de jugador usan `Authorization: Bearer <player_token>`, salvo creación de sesión y Webhook de Mercado Pago.

## Jugador

### POST /v1/player/session

Entrada: `{ "freeFireId": "..." }`. Emite o reemplaza la credencial de dispositivo; D1 almacena únicamente su hash.

### GET /v1/me y PUT /v1/me

Leer y guardar el perfil del jugador autenticado. El guardado valida nickname, ID de sesión, WhatsApp, alias y consentimiento. Al confirmar el cambio puede emitir una notificación privada a Telegram. El perfil no guarda correo electrónico del pagador.

## Sala activa

### GET /v1/rooms/active

Devuelve la única sala activa o `null`. La respuesta incluye:
- datos públicos de la sala y `registeredCount`;
- `youtubeVideoId` si hay un directo configurado;
- ID y contraseña del juego solo cuando el token pertenece a un jugador inscripto.

El contador agregado es público; no entrega una lista de jugadores ni credenciales de acceso al juego.

### GET /v1/rooms/active/roster?limit=10&cursor=...

Requiere una sesión válida y que el jugador esté inscripto en la sala activa. Devuelve nickname, ID, WhatsApp autorizado y `seatNumber`, ordenados por asiento. Nunca devuelve alias de Mercado Pago ni credenciales de sesión.

### GET /v1/rooms/active/registrations/me

Requiere token de jugador. Devuelve si el jugador está inscripto.

## Pagos

### POST /v1/rooms/active/payments

Requiere token de jugador y perfil completo. Crea o recupera un intento de pago, reserva temporalmente el siguiente asiento libre y genera una preferencia de Checkout Pro mediante Preferences API. Devuelve:
- `paymentId`: ID interno del intento.
- `checkoutUrl`: enlace alojado de Mercado Pago.
- `seatNumber`: asiento reservado.
- `amountArs`: importe fijo de 1400.
- `expiresAt`: vencimiento inicial de la reserva.

La preferencia no envía un correo de jugador desde Salas Argentina y no excluye los medios de pago predeterminados de Checkout Pro. Dinero en cuenta no se excluye; su disponibilidad depende de Mercado Pago y de la cuenta compradora.

### GET /v1/rooms/active/payments/{paymentId}

Requiere token del mismo jugador que inició el pago. Consulta el estado directamente a Mercado Pago y devuelve el estado interno del intento.

### POST /v1/payments/mercadopago/webhook

Endpoint público de notificaciones. Valida `x-signature` y `x-request-id` usando `MP_WEBHOOK_SECRET`, consulta el pago directamente en Mercado Pago y lo vincula mediante `external_reference`. Solo crea la inscripción si el pago tiene moneda ARS, importe exacto, estado `approved` y detalle `accredited`. Los eventos repetidos son idempotentes.

### POST /v1/rooms/active/registrations

La inscripción directa sin pago está deshabilitada y devuelve `PAYMENT_REQUIRED`. Los asientos se confirman mediante el flujo de pago.

Los intentos de pago vencidos se reconcilian mediante el cron del Worker. Los pagos que Mercado Pago todavía informa como pendientes mantienen la reserva hasta que el resultado pueda resolverse.

## Administración

Todas las rutas requieren sesión administrativa validada en el Worker.

- GET /v1/admin/room — consultar la sala activa y su `youtubeVideoId`.
- PUT /v1/admin/room — crear o actualizar sala. Acepta `startAt`, `gameRoomId`, `gameRoomPassword` y `youtubeLiveUrl` opcional. El Worker valida el dominio y extrae el ID de YouTube.
- GET /v1/admin/roster — roster actual con asiento, WhatsApp y alias.
- POST /v1/admin/room/finish — finalizar sala. No permite finalizar mientras existan pagos sin resolver.
- POST /v1/admin/room/close — cerrar jornada y eliminar sala, inscripciones e intentos de pago, conservando perfiles y sesiones.

## Telegram

- `TELEGRAM_CHAT_ID`: chat privado de administración.
- `TELEGRAM_PUBLIC_CHAT_ID`: canal público.

Los anuncios públicos incluyen nickname, asiento y ocupación, pero no ID de Free Fire, WhatsApp ni alias. Al ocupar el lugar 48 se publica sala completa/cupos cerrados. Tras el pago acreditado se envían los avisos de inscripción.

## YouTube

Se aceptan enlaces HTTPS de YouTube en formatos watch, youtu.be, live, embed o shorts con ID válido. El navegador solo recibe el ID y construye un reproductor fijo; no se admite HTML arbitrario.

## Kills

No existen rutas para cargar kills, ranking ni calcular premios. Las kills se revisan manualmente dentro de Free Fire.
