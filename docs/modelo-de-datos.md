# Modelo de datos objetivo para Salas Argentina

Este documento es diseño, no SQL ejecutable. La D1 actual contiene tablas históricas con Firebase y correo. La primera migración nueva debe crear tablas con prefijo `sa_` para no renombrar, borrar ni alterar las tablas antiguas. El backup local de D1 debe conservarse.

## sa_players

Un perfil central por ID de Free Fire. No es un directorio público: los perfiles solo se muestran cuando forman parte del roster de la sala activa.

- `free_fire_id TEXT PRIMARY KEY`: identificador del jugador en Free Fire, tratado como texto.
- `nickname TEXT`: nickname original Unicode, sin transliteración ni normalización.
- `whatsapp TEXT`: 10 dígitos locales, sin prefijo internacional.
- `mp_alias TEXT`: alias privado para administración.
- `share_contact INTEGER`: consentimiento explícito para mostrar WhatsApp en el roster.
- `created_at TEXT`, `updated_at TEXT`.

El alias nunca se devuelve en endpoints públicos. El WhatsApp solo se devuelve en el roster público si `share_contact = 1`.

## sa_player_sessions

Una credencial aleatoria activa por ID de Free Fire.

- `free_fire_id TEXT PRIMARY KEY`.
- `token_hash TEXT UNIQUE NOT NULL`: hash de la credencial; nunca almacenar el token en claro.
- `created_at TEXT`, `last_used_at TEXT`.

Al solicitar una sesión con un ID, el Worker genera un token aleatorio, reemplaza el hash anterior y devuelve el token una sola vez. Si se pierde el almacenamiento local, el jugador vuelve a ingresar el ID y obtiene una credencial nueva. No hay correo, contraseña ni código de recuperación.

La emisión basada solo en el ID es una decisión deliberada de simplicidad y no demuestra propiedad del perfil de juego ni del alias de Mercado Pago. Los cambios de alias deben revisarse manualmente antes de liquidar premios.

## sa_active_room

Representa la única sala activa. El esquema debe imponer una sola fila (por ejemplo, una columna singleton con CHECK igual a 1).

- `slot INTEGER PRIMARY KEY CHECK (slot = 1)`.
- `room_id TEXT UNIQUE NOT NULL`.
- `starts_at TEXT NOT NULL`.
- `game_room_id TEXT NOT NULL`.
- `game_room_password TEXT NOT NULL`.
- `phase TEXT CHECK (phase IN ('published','playing','processing_payments'))`.
- `created_at TEXT`, `updated_at TEXT`.

Los datos de acceso a la sala se sirven únicamente a un jugador ya inscripto. Nunca devolver la contraseña del juego al roster público.

## sa_room_registrations

Contiene únicamente inscripciones de la sala activa.

- `id TEXT PRIMARY KEY`.
- `room_id TEXT NOT NULL`.
- `free_fire_id TEXT NOT NULL`.
- `registered_at TEXT NOT NULL`.
- `UNIQUE(room_id, free_fire_id)`.

Crear índices por `room_id, registered_at` y restricciones para impedir más de 48 inscripciones. La operación de inscripción debe ser atómica para evitar que dos solicitudes simultáneas ocupen el último lugar.

Al cerrar la jornada, después de completar la revisión y liquidación manual, eliminar las inscripciones y la fila de sala activa. No conservar historial de salas ni un directorio de participación. Los perfiles de `sa_players` pueden permanecer para reutilizar los datos en futuras jornadas.

## Kills y premios

No crear tablas de kills, ranking ni resultados. Las kills se consultan en Free Fire y se asocian al ID real del jugador. La aplicación solo organiza la inscripción y muestra los datos necesarios para que administración contraste el ID y gestione manualmente el premio.

El alias de Mercado Pago es un dato de perfil privado, no una confirmación de pago ni una orden de transferencia.

## Mercado Pago (etapa separada)

Si se activa el cobro de inscripción, agregar un modelo de pagos separado, con identificador de operación único e idempotencia para webhooks. El estado del pago debe separarse del estado de la sala y de la inscripción. No implementar transferencias automáticas de premios ni reembolsos automáticos. Mantener el registro necesario para resolver pagos pendientes o importes por devolver antes de cerrar definitivamente la jornada.

## Compatibilidad con la D1 existente

La D1 actual posee tablas `players`, `rooms`, `room_seats`, `registrations`, `payment_events` y `admin_settings` creadas para la arquitectura anterior con `firebase_uid` y `email`. La migración nueva debe crear las tablas `sa_*` en paralelo. No ejecutar DROP, RENAME ni recrear tablas históricas. No aplicar migraciones a producción hasta revisar el SQL y probarlo contra una copia.
