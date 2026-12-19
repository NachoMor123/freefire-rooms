# Salas Argentina — arquitectura actual y alcance acordado

## Estado actual del entorno

La rama `backend-salas-sin-historial` contiene el frontend que publica GitHub Pages y el código del Worker de producción.

- Frontend público/PWA: `https://nachomor123.github.io/freefire-rooms/`.
- API activa: Cloudflare Worker `freefire-rooms-api-production`.
- Base de datos activa: Cloudflare D1 `freefire-rooms-production-db`.
- Staging permanece separado: Worker `freefire-rooms-api-staging` y D1 `freefire-rooms-staging-db`; no confundirlos con producción.
- El Worker antiguo `freefire-rooms-api` y su base D1 histórica no forman parte del nuevo backend. No modificarlos ni reutilizarlos para esta aplicación.
- Firebase no participa en las solicitudes activas ni aloja el frontend actual.

Las validaciones locales de migraciones y el despliegue de producción han verificado el esquema, la autenticación, la reserva de asientos y el flujo de pagos implementado. Los escenarios simulados no equivalen a una prueba de carga de miles de usuarios ni sustituyen una compra real de un tercero. Al cerrar, se eliminan la sala, las reservas y las inscripciones de la jornada y se conservan perfiles y sesiones.

## Reglas del producto

- Una única sala activa a la vez, máximo 48 jugadores.
- Un perfil por ID de Free Fire con nickname, WhatsApp argentino de 10 dígitos, alias de Mercado Pago y consentimiento de contacto.
- Una inscripción por jugador y por sala.
- Un jugador inscripto puede consultar las credenciales de la sala.
- El alias de Mercado Pago es privado para administración.
- Al cerrar la jornada se eliminan la sala activa y las inscripciones. Se conservan los perfiles y sesiones.
- No existe historial personal de salas, directorio general de jugadores ni tabla de kills.
- Las kills se verifican manualmente dentro de Free Fire. Salas Argentina no las registra, calcula ni valida automáticamente.
- Los premios se gestionan manualmente. No afirmar pagos o devoluciones automáticas.

## Arquitectura técnica

- Frontend estático/PWA: GitHub Pages en la URL pública anterior. Cloudflare Pages es una alternativa futura de hosting con dominio `pages.dev`; no se usa actualmente.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Notificaciones privadas: Telegram Bot, mediante secretos del Worker.
- Canal público de Telegram: separado del chat privado de administración; el bot será el publicador.
- YouTube Live: enlace opcional administrado por sala.
- Mercado Pago Checkout Pro mediante Preferences API: Worker de producción, con reserva temporal de asiento, validación HMAC del webhook y reconciliación programada.
- Importe fijo de inscripción: ARS $1.400.
- El checkout mantiene los medios de pago predeterminados de Mercado Pago; no se excluye Dinero en cuenta. Salas Argentina no pide ni almacena un correo en el perfil.
- Los intentos de pago reservan temporalmente un asiento. Solo un pago verificado como `approved/accredited` crea la inscripción.
- Webhook con validación HMAC, consulta directa del pago a Mercado Pago y reconciliación cada cinco minutos.
- Las migraciones `0001` a `0005` se aplicaron a la base D1 de producción.

El navegador no accede directamente a D1. Los secretos de administración y Telegram nunca deben estar en los archivos del frontend ni en Git.

## Identidad de jugadores

El jugador se identifica con ID de Free Fire y una clave personal de seis dígitos. El hash se calcula en el Worker con una sal aleatoria y el secreto `PLAYER_AUTH_SECRET`. Se permiten sesiones en varios dispositivos. No se solicita correo electrónico.

La administración revisa manualmente los cambios de alias antes de gestionar un premio. La app no demuestra por sí sola la titularidad del ID ni del alias.

## Privacidad del roster

El endpoint `GET /v1/rooms/active/roster` exige una sesión de jugador válida y comprueba que ese jugador esté inscripto en la sala activa. Solo entonces devuelve nickname, ID y WhatsApp cuando el consentimiento está marcado. El contador agregado sigue disponible públicamente a través de `GET /v1/rooms/active`.

El alias nunca se incluye en el roster de jugadores. La privacidad se aplica en el Worker, no solo ocultando elementos de la interfaz.

## Telegram

El chat privado del administrador usa `TELEGRAM_CHAT_ID`. Conserva las notificaciones de perfil y recibe avisos de inscripción registrada, publicación, finalización y cierre de sala.

El canal público usa una variable independiente, `TELEGRAM_PUBLIC_CHAT_ID`. Por cada inscripción nueva se publica el número de asiento (01/48 a 48/48) y la ocupación. El lugar 48 publica el aviso de sala completa/cupos cerrados. También se publican los estados de apertura, finalización y cierre.

El canal público publica el nickname junto con el número de asiento y la ocupación, según el requisito acordado. No publica ID de Free Fire, WhatsApp, alias, credenciales de sala ni datos de sesión.

La asignación de asientos 1–48 ocurre en una única sentencia de inserción en el servidor y está respaldada por un índice único y triggers D1. Los reintentos y registros duplicados conservan el asiento original y no generan otra notificación.

El endpoint anterior de inscripción directa queda deshabilitado cuando se integra el checkout. El Worker crea la inscripción solo después de verificar directamente en Mercado Pago un pago aprobado y acreditado; nunca confía únicamente en la URL de retorno del navegador.

## YouTube

Cada sala podrá tener un enlace de directo opcional, editable desde ADMIN. Si hay enlace, la vista pública muestra "VER EN VIVO" y el reproductor. Si no hay enlace, no muestra el módulo.

El Worker valida URLs HTTPS de YouTube y almacena únicamente el ID del vídeo. El frontend genera el reproductor desde `youtube-nocookie.com`; no acepta HTML arbitrario ni URLs de otros dominios.

## Integración de pagos

Checkout Pro usa Preferences API para mantener el flujo alojado por Mercado Pago sin incorporar un campo de correo a los perfiles. Se deja la selección predeterminada de medios de pago; Dinero en cuenta no se excluye y puede aparecer junto con tarjetas u otras opciones disponibles para la cuenta compradora. El backend fija ARS $1.400, crea una reserva temporal y verifica el pago consultando Mercado Pago antes de confirmar el asiento.

No habilitar cobros reales ni publicar el cambio hasta probar en staging creación de preferencias, retorno, Webhooks, pago aprobado, rechazado, pendiente, duplicado y vencimiento de reservas.

## Alcance acordado

Las funciones activas del producto son salas SOLO de 48 jugadores, Telegram, YouTube y cobro de inscripción. No agregar premios por Booyah, métricas, estadísticas, campañas ni notificaciones por hitos.

## Reglas operativas

- No utilizar WebSockets ni consultas cada segundo para el roster.
- Evitar llamadas duplicadas y notificaciones duplicadas.
- Todas las validaciones de integridad ocurren en el Worker y/o D1, no solo en el navegador.
- Para cambios de esquema o pagos, validar primero en staging y después desplegar deliberadamente a producción.
- Preservar intactas las tablas y recursos históricos heredados; no participan en el flujo activo.
- El frontend no cachea respuestas de API. El Service Worker conserva recursos estáticos y el cliente mantiene un cache de memoria del roster por ocho segundos.
