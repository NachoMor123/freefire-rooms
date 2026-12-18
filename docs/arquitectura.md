# Salas Argentina — arquitectura actual y alcance acordado

## Estado actual del entorno

La rama `backend-salas-sin-historial` está conectada a un entorno aislado de staging:

- Frontend local para pruebas: `http://localhost:5500`.
- Cloudflare Worker: `freefire-rooms-api-staging`.
- Cloudflare D1: `freefire-rooms-staging-db`.
- Esta rama apunta a staging. No publicar esta rama en el dominio de producción.
- El Worker antiguo `freefire-rooms-api` y su base D1 histórica no forman parte del nuevo backend. No modificarlos ni reutilizarlos para esta aplicación.

Las pruebas realizadas en staging verificaron perfiles, recuperación, autenticación administrativa, creación de sala, inscripción, privacidad del alias, visibilidad condicional de las credenciales, finalización y cierre. Al cerrar, se eliminan la sala y sus inscripciones y se conservan los perfiles.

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

- Frontend estático: actualmente se prueba en localhost. Antes de producción comercial, evaluar/migrar el hosting a Cloudflare Pages.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Notificaciones privadas: Telegram Bot, mediante secretos del Worker.
- Canal público de Telegram: separado del chat privado de administración; el bot será el publicador.
- YouTube Live: enlace opcional administrado por sala.
- Mercado Pago Checkout Pro y webhook: no implementados en el alcance actual.

El navegador no accede directamente a D1. Los secretos de administración y Telegram nunca deben estar en los archivos del frontend ni en Git.

## Identidad de jugadores

El jugador presenta su ID de Free Fire. El Worker emite una credencial aleatoria de dispositivo y almacena únicamente el hash. No se pide correo, contraseña ni código de recuperación. Esta decisión simplificada se mantiene por definición del producto.

La administración revisa manualmente los cambios de alias antes de gestionar un premio. La app no demuestra por sí sola la titularidad del ID ni del alias.

## Privacidad del roster

El endpoint `GET /v1/rooms/active/roster` exige una sesión de jugador válida y comprueba que ese jugador esté inscripto en la sala activa. Solo entonces devuelve nickname, ID y WhatsApp cuando el consentimiento está marcado. El contador agregado sigue disponible públicamente a través de `GET /v1/rooms/active`.

El alias nunca se incluye en el roster de jugadores. La privacidad se aplica en el Worker, no solo ocultando elementos de la interfaz.

## Telegram

El chat privado del administrador usa `TELEGRAM_CHAT_ID`. Conserva las notificaciones de perfil y recibe avisos de inscripción registrada, publicación, finalización y cierre de sala.

El canal público usa una variable independiente, `TELEGRAM_PUBLIC_CHAT_ID`. Por cada inscripción nueva se publica el número de asiento (01/48 a 48/48) y la ocupación. El lugar 48 publica el aviso de sala completa/cupos cerrados. También se publican los estados de apertura, finalización y cierre.

No publicar nickname, ID de Free Fire, WhatsApp, alias, credenciales de sala ni datos de sesión en el canal público. El consentimiento actual para compartir contacto con inscriptos no habilita publicaciones públicas de datos personales.

La asignación de asientos 1–48 ocurre en una única sentencia de inserción en el servidor y está respaldada por un índice único y triggers D1. Los reintentos y registros duplicados conservan el asiento original y no generan otra notificación.

El endpoint de inscripción actual registra el lugar, pero no verifica pagos. Hasta que exista una integración de pagos, los avisos deben decir "inscripción registrada" y nunca "pago confirmado".

## YouTube

Cada sala podrá tener un enlace de directo opcional, editable desde ADMIN. Si hay enlace, la vista pública muestra "VER EN VIVO" y el reproductor. Si no hay enlace, no muestra el módulo.

El Worker valida URLs HTTPS de YouTube y almacena únicamente el ID del vídeo. El frontend genera el reproductor desde `youtube-nocookie.com`; no acepta HTML arbitrario ni URLs de otros dominios.

## Alcance de próximas funciones

Las próximas funciones solicitadas son únicamente:
1. Canal público de Telegram con avisos por cada lugar ocupado y sala completa.
2. Avisos privados al administrador sobre inscripciones y estados de sala.
3. Enlace/reproductor de YouTube administrable por sala.

No agregar premios por Booyah, métricas, estadísticas, campañas, notificaciones por hitos ni otros módulos.

## Reglas operativas

- No utilizar WebSockets ni consultas cada segundo para el roster.
- Evitar llamadas duplicadas y notificaciones duplicadas.
- Todas las validaciones de integridad ocurren en el Worker y/o D1, no solo en el navegador.
- Aplicar cambios primero en staging y verificar migraciones, TypeScript y pruebas antes de preparar producción.
- Preservar intactas las tablas y recursos históricos de Firebase mientras el backend nuevo siga en staging.
