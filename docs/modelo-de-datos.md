# Modelo de datos — Salas Argentina

Esquema lógico implementado en migraciones aditivas `0001`–`0003`; la migración `0004_mercadopago_payments.sql` agrega los intentos de pago. Las tablas históricas de Firebase se preservan intactas.

## sa_players

Un perfil por ID de Free Fire:
- `free_fire_id TEXT PRIMARY KEY`.
- `nickname TEXT`: nickname original Unicode.
- `whatsapp TEXT`: 10 dígitos locales.
- `mp_alias TEXT`: privado para administración.
- `share_contact INTEGER`: consentimiento para mostrar WhatsApp a jugadores inscriptos.
- `created_at TEXT`, `updated_at TEXT`.

El alias nunca se devuelve al roster de jugadores. El WhatsApp solo se entrega cuando `share_contact = 1`. Salas Argentina no agrega el correo del pagador al perfil.

## sa_player_sessions

Una credencial aleatoria activa por ID:
- `free_fire_id TEXT PRIMARY KEY`.
- `token_hash TEXT UNIQUE NOT NULL`.
- `created_at TEXT`, `last_used_at TEXT`.

El token se genera en Worker y D1 almacena solo su hash. Se mantiene el acceso simplificado por ID acordado para el producto.

## sa_active_room

Una única sala activa:
- `slot INTEGER PRIMARY KEY CHECK (slot = 1)`.
- `room_id TEXT UNIQUE NOT NULL`.
- `starts_at TEXT NOT NULL`.
- `game_room_id TEXT NOT NULL`.
- `game_room_password TEXT NOT NULL`.
- `youtube_video_id TEXT`: ID validado del vídeo/directo opcional de YouTube.
- `phase TEXT`: `published`, `playing` o `processing_payments`.
- `created_at TEXT`, `updated_at TEXT`.

Las credenciales del juego solo se devuelven a un jugador inscripto en la sala activa. El ID del vídeo de YouTube puede ser público.

## sa_room_registrations

Solo contiene inscripciones confirmadas de la sala activa:
- `id TEXT PRIMARY KEY`.
- `room_id TEXT NOT NULL`.
- `free_fire_id TEXT NOT NULL`.
- `seat_number INTEGER NOT NULL`: asiento estable entre 1 y 48.
- `registered_at TEXT NOT NULL`.
- `UNIQUE(room_id, free_fire_id)`.
- Índice único por `(room_id, seat_number)`.

El Worker asigna el asiento en el servidor y D1 aplica las restricciones de duplicado, rango y capacidad. Con Mercado Pago, esta fila se crea únicamente tras verificar que el pago correspondiente esté aprobado y acreditado. Las notificaciones de inscripción se envían después de esta inserción.

## sa_payment_intents

La migración `0004` agrega una fila por intento de checkout:
- `id TEXT PRIMARY KEY`.
- `room_id`, `free_fire_id`: sala y jugador relacionados.
- `seat_number INTEGER`: reserva temporal del asiento 1–48.
- `external_reference TEXT UNIQUE`: referencia generada por el servidor.
- `mp_preference_id TEXT UNIQUE`: identificador de preferencia Checkout Pro.
- `mp_payment_id TEXT UNIQUE`: identificador del pago verificado.
- `checkout_url TEXT`: enlace alojado de Mercado Pago.
- `amount_ars INTEGER CHECK (amount_ars = 1400)`: importe fijo.
- `status`: `pending`, `approved`, `rejected`, `cancelled`, `expired`, `refunded` o `charged_back`.
- `mp_status`, `mp_status_detail`, `expires_at`, marcas de tiempo y `confirmed_at`.

Los índices parciales impiden dos reservas pendientes para el mismo jugador o el mismo asiento. La preferencia vence inicialmente a los 20 minutos. Antes de liberar una reserva vencida, el Worker consulta los pagos asociados a la referencia externa; si Mercado Pago todavía informa un pago pendiente, el asiento se conserva para evitar sobreventa.

Al confirmar un pago, el Worker valida la referencia externa, importe exacto, moneda ARS, estado `approved` y detalle `accredited`. La operación es idempotente: una notificación repetida no crea otra inscripción ni duplica el aviso de Telegram.

Al cerrar la sala, D1 elimina sala, inscripciones e intentos de pago mediante `ON DELETE CASCADE`; conserva perfiles y sesiones. No existe historial de salas ni historial de participación.

## Telegram

El Worker usa destinos independientes:
- `TELEGRAM_CHAT_ID`: chat privado de administración.
- `TELEGRAM_PUBLIC_CHAT_ID`: canal público de anuncios.

El canal público anuncia nickname, asiento y ocupación por cada nueva inscripción confirmada; no publica ID de Free Fire, WhatsApp, alias, contraseñas ni datos de sesión. También anuncia cuando la sala se completa. El aviso "PROCESANDO PAGOS" se envía al finalizar la sala; al cerrarla no se envía aviso.

## YouTube

ADMIN acepta un enlace opcional de YouTube. El Worker valida dominio y formato y almacena únicamente el ID del vídeo. La vista pública genera el iframe desde `youtube-nocookie.com` y ofrece abrir el directo en YouTube.

## Kills y premios

No crear tablas de kills ni rankings. Free Fire es la fuente de verdad y la administración verifica manualmente los resultados. El alias de Mercado Pago es un dato privado de perfil, no una confirmación de pago ni una orden de transferencia.

## Tablas históricas

No borrar, renombrar ni recrear las tablas históricas `players`, `rooms`, `room_seats`, `registrations`, `payment_events` ni `admin_settings`.
