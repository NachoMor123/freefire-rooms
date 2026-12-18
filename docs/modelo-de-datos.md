# Modelo de datos — Salas Argentina

Esquema lógico implementado en migraciones aditivas `0001`, `0002` y `0003`. Las tablas históricas de Firebase se preservan intactas.

## sa_players

Un perfil por ID de Free Fire:
- `free_fire_id TEXT PRIMARY KEY`.
- `nickname TEXT`: nickname original Unicode.
- `whatsapp TEXT`: 10 dígitos locales.
- `mp_alias TEXT`: privado para administración.
- `share_contact INTEGER`: consentimiento para mostrar WhatsApp a jugadores inscriptos.
- `created_at TEXT`, `updated_at TEXT`.

El alias nunca se devuelve al roster de jugadores. El WhatsApp solo se entrega cuando `share_contact = 1`.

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

Solo contiene inscripciones de la sala activa:
- `id TEXT PRIMARY KEY`.
- `room_id TEXT NOT NULL`.
- `free_fire_id TEXT NOT NULL`.
- `seat_number INTEGER NOT NULL`: asiento estable entre 1 y 48.
- `registered_at TEXT NOT NULL`.
- `UNIQUE(room_id, free_fire_id)`.
- Índice único por `(room_id, seat_number)`.

El Worker asigna el próximo asiento dentro de una única sentencia de inserción, usando `MAX(seat_number) + 1`; D1 aplica las restricciones de duplicado, rango y capacidad. Los reintentos de una inscripción existente recuperan el mismo asiento y no emiten un nuevo aviso.

La migración `0003_seats_youtube.sql` agrega el número de asiento y el ID de YouTube, y asigna asientos a inscripciones preexistentes según su orden original.

Al cerrar la sala, D1 elimina sala e inscripciones mediante `ON DELETE CASCADE`; conserva perfiles y sesiones. No existe historial de salas ni historial de participación.

## Telegram

El Worker usa destinos independientes:
- `TELEGRAM_CHAT_ID`: chat privado de administración.
- `TELEGRAM_PUBLIC_CHAT_ID`: canal público de anuncios, donde el bot publica lugares ocupados, sala completa y estados.

Los mensajes públicos no contienen nickname, ID de Free Fire, WhatsApp, alias ni contraseñas. Los avisos de inscripción se emiten solo tras una inserción nueva; los duplicados no generan otra notificación. Un aviso de inscripción confirma el registro, no un pago.

## YouTube

ADMIN acepta un enlace opcional de YouTube. El Worker valida dominio y formato y almacena únicamente el ID del vídeo. La vista pública genera el iframe desde `youtube-nocookie.com` y ofrece abrir el directo en YouTube.

## Kills y premios

No crear tablas de kills ni rankings. Free Fire es la fuente de verdad y la administración verifica manualmente los resultados. El alias de Mercado Pago es un dato privado de perfil, no una confirmación de pago ni una orden de transferencia.

## Tablas históricas

No borrar, renombrar ni recrear las tablas históricas `players`, `rooms`, `room_seats`, `registrations`, `payment_events` ni `admin_settings`.
