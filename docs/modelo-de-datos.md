# Modelo lógico propuesto para D1

Este documento describe las entidades esperadas; no es una migración SQL ejecutable. Antes de generar SQL hay que inspeccionar las tablas ya existentes en la base freefire-rooms-db y reconciliar nombres, columnas e índices.

## Entidades propuestas

### players
id interno estable, firebase_uid único, nickname Unicode original, free_fire_id separado, created_at y updated_at.

### rooms
id interno, starts_at, game_room_id, game_room_password, status (active/closed), created_by, created_at y closed_at.

### registrations
id, room_id, player_id, status, payment_reference y created_at. Restricción única (room_id, player_id). En producción el acceso se habilita solo tras confirmar el pago.

### results
id, room_id, player_id, kills, recorded_by, created_at y updated_at. Restricción única (room_id, player_id), para actualizar el marcador sin duplicarlo.

### payment_events
Identificador externo de pago/evento único, estado, payload mínimo auditado y timestamps. La unicidad permite procesar webhooks de forma idempotente.

### admin_settings
UID o configuración del administrador. Los permisos no se deciden en JavaScript del navegador.

## Invariantes
- Máximo 48 inscripciones por sala.
- Una sola sala activa.
- Nunca marcar un pago como aprobado por una simple redirección del navegador.
- Webhooks validados e idempotentes.
- Cerrar sala no borra su roster ni resultados.
- El ranking se agrupa por fecha local de competencia y sala; el historial no se pisa al cambiar de día.

## Nickname y espacios invisibles
El nickname se trata como una cadena opaca. Deben sobrevivir U+200B (ZERO WIDTH SPACE), U+2060 (WORD JOINER), U+3164 (HANGUL FILLER), alfabetos no latinos, emojis y combinaciones. No usar TRIM, LOWER, NORMALIZE, filtros de caracteres permitidos ni comparaciones por nickname para identificar al jugador. La identidad se resuelve con UID autenticado y el ID de jugador como dato separado.