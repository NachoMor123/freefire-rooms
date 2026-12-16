# Modelo lógico mínimo para D1

Documento de diseño, no migración SQL ejecutable. Inspeccionar primero el esquema real de freefire-rooms-db.

## players
- id interno estable
- firebase_uid (si se utiliza Firebase Authentication), único
- nickname Unicode original, sin trim ni normalización
- free_fire_id
- created_at, updated_at

## rooms
- id, starts_at
- game_room_id, game_room_password
- status (active/closed)
- created_at, closed_at, created_by

## registrations
- id, room_id, player_id, registered_at
- UNIQUE(room_id, player_id)
- índice para room_id y orden de registered_at

No se incluyen tablas de kills, ranking ni pagos. El botón WhatsApp abre el canal de reclamo; la liquidación es manual y externa al sistema.

## Invariantes
- Una única sala activa.
- Máximo 48 inscriptos por sala.
- Doble inscripción del mismo perfil bloqueada en servidor.
- Roster público devuelve solo nickname e ID.
- Nickname conserva cualquier carácter Unicode, incluidos U+200B ZERO WIDTH SPACE, U+2060 WORD JOINER y U+3164 HANGUL FILLER.
- Cierre de sala conserva inscripciones como historial.