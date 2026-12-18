# Contrato API objetivo — Salas Argentina

Contrato de trabajo para el frontend y Cloudflare Worker. Especifica comportamiento esperado; todavía no implica que las rutas estén implementadas.

## Formato común

- Base URL: `https://freefire-rooms-api.barbervip.workers.dev` durante pruebas.
- Respuestas JSON UTF-8.
- Errores con HTTP adecuado y objeto `{ "error": "CODIGO", "message": "..." }`.
- Nunca enviar secretos de Telegram, Mercado Pago o administración al navegador.
- Las rutas de jugador requieren `Authorization: Bearer <player_token>`, salvo creación de sesión y lecturas públicas explícitas.

## Jugador

### POST /v1/player/session

Entrada: `{ "freeFireId": "..." }`.

Crea o reemplaza la credencial activa asociada al ID y devuelve `{ "data": { "token": "...", "freeFireId": "..." } }`. El token debe ser aleatorio, de alta entropía; D1 almacena solo su hash. Reemitir credencial invalida la anterior.

No solicita email, password ni código de recuperación. La simplicidad se basa en el ID de Free Fire y acepta que el ID por sí solo no prueba propiedad del perfil ni del alias.

### GET /v1/me

Devuelve el perfil del jugador autenticado: nickname, freeFireId, whatsapp, mpAlias y shareContact. No devuelve token ni hash.

### PUT /v1/me

Guarda o actualiza el perfil. Validar en servidor: nickname no vacío y máximo 80 caracteres; freeFireId tomado de la sesión, no del body; WhatsApp exactamente 10 dígitos; alias no vacío; consentimiento booleano. Guardar en D1 y emitir la notificación de perfil a Telegram cuando el cambio se haya confirmado.

## Sala activa

### GET /v1/rooms/active

Devuelve la única sala activa o `null` si no existe. No listar salas pasadas.

### GET /v1/rooms/active/roster?limit=10&cursor=...

Requiere una sesión de jugador válida y que ese jugador esté inscripto en la sala activa. Devuelve nickname, freeFireId y WhatsApp solo si el jugador aceptó compartirlo. Nunca devuelve alias de Mercado Pago, credenciales de la sala ni datos de sesión. El contador de ocupación permanece público a través de GET /v1/rooms/active. No existe endpoint de búsqueda global de jugadores.

### GET /v1/rooms/active/registrations/me

Requiere token de jugador. Devuelve si el jugador autenticado está inscripto en la sala activa.

### POST /v1/rooms/active/registrations

Requiere token de jugador y perfil completo. Inscribe el ID autenticado, no un ID arbitrario enviado en el body. Debe bloquear doble inscripción y no permitir más de 48 participantes incluso con solicitudes simultáneas.

## Administración

Todas las rutas siguientes requieren autorización validada en el Worker con secreto de Cloudflare o mecanismo equivalente. El PIN de demo que aparece en JavaScript nunca sirve como control de producción.

- GET /v1/admin/room — consultar solo la sala activa.
- PUT /v1/admin/room — crear la sala si no existe o actualizarla si sigue publicada.
- GET /v1/admin/roster — roster completo de la sala activa con WhatsApp y alias.
- POST /v1/admin/room/finish — pasar la sala a procesamiento de liquidación.
- POST /v1/admin/room/close — cerrar la jornada y eliminar sala e inscripciones después de la revisión manual.

El endpoint de cierre debe exigir que la sala esté en la fase `processing_payments` y que la acción sea explícita. No guardar historial de salas.

## Fuente de verdad de kills

No existen rutas para cargar kills, ranking ni calcular premios. La administración contrasta las kills en Free Fire con el ID de cada jugador. El Worker no debe fingir una validación automática.

## Pagos — etapa separada

Si se habilita el cobro de inscripción: crear preferencia de Checkout Pro desde el Worker; recibir webhook de Mercado Pago; consultar/verificar el pago con la API del proveedor; aplicar idempotencia por ID de pago; actualizar estado de inscripción/pago en una operación segura; y notificar a Telegram solo después de confirmar el pago. No implementar payouts ni reembolsos automáticos. El alias del perfil se usa únicamente para premios manuales.
