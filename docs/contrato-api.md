# Contrato API — Salas Argentina

Contrato vigente para el frontend y Cloudflare Worker.

## Formato común

- Entorno de staging: `https://freefire-rooms-api-staging.barbervip.workers.dev`.
- Respuestas JSON UTF-8, sin caché.
- Errores con HTTP adecuado y campos `error` y `message`.
- Nunca enviar secretos de Telegram o administración al navegador.
- Las rutas de jugador usan `Authorization: Bearer <player_token>`, salvo creación de sesión y lecturas explícitamente públicas.

## Jugador

### POST /v1/player/session

Entrada: `{ "freeFireId": "..." }`. Emite o reemplaza la credencial de dispositivo; D1 almacena únicamente su hash.

### GET /v1/me y PUT /v1/me

Leer y guardar el perfil del jugador autenticado. El guardado valida nickname, ID de sesión, WhatsApp, alias y consentimiento. Al confirmar el cambio puede emitir una notificación privada a Telegram.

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

### POST /v1/rooms/active/registrations

Requiere token y perfil completo. Inscribe el ID autenticado y devuelve:
- `seatNumber`: número estable del 1 al 48;
- `registeredCount`: ocupación actual;
- `alreadyRegistered`: indica si era una inscripción previa.

D1 rechaza duplicados y la inscripción número 49. Los reintentos devuelven el asiento ya asignado. Solo una inserción nueva emite avisos a Telegram. El endpoint no verifica pagos ni debe presentarse como confirmación de pago.

## Administración

Todas las rutas requieren sesión administrativa validada en el Worker.

- GET /v1/admin/room — consultar la sala activa y su `youtubeVideoId`.
- PUT /v1/admin/room — crear o actualizar sala. Acepta `startAt`, `gameRoomId`, `gameRoomPassword` y `youtubeLiveUrl` opcional. El Worker valida el dominio y extrae el ID de YouTube.
- GET /v1/admin/roster — roster actual con asiento, WhatsApp y alias.
- POST /v1/admin/room/finish — finalizar sala.
- POST /v1/admin/room/close — cerrar jornada y eliminar sala e inscripciones, conservando perfiles.

La publicación, finalización y cierre generan avisos de estado en los destinos Telegram configurados.

## Telegram

- `TELEGRAM_CHAT_ID`: chat privado de administración.
- `TELEGRAM_PUBLIC_CHAT_ID`: canal público.

Los anuncios públicos incluyen asiento y ocupación, pero no datos personales. Al ocupar el lugar 48 se publica sala completa/cupos cerrados.

## YouTube

Se aceptan enlaces HTTPS de YouTube en formatos watch, youtu.be, live, embed o shorts con ID válido. El navegador solo recibe el ID y construye un reproductor fijo; no se admite HTML arbitrario.

## Kills y pagos

No existen rutas para cargar kills, ranking ni calcular premios. Las kills se revisan manualmente dentro de Free Fire. Mercado Pago Checkout Pro y webhook no forman parte de este alcance implementado; el alias es solo un dato de perfil y los mensajes de Telegram no confirman pagos.
