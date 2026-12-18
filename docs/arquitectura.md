# Salas Argentina — arquitectura actual y objetivo

## Estado actual del entorno

La rama `backend-salas-sin-historial` está conectada a un entorno aislado de staging:

- Frontend local para pruebas: `http://localhost:5500`.
- Cloudflare Worker: `freefire-rooms-api-staging`.
- Cloudflare D1: `freefire-rooms-staging-db`.
- La configuración de esta rama apunta a staging. No publicar esta rama en el dominio de producción.
- El Worker antiguo `freefire-rooms-api` y su base D1 histórica no forman parte del nuevo backend. No modificarlos ni reutilizarlos para esta aplicación.

Las pruebas realizadas en staging verificaron perfiles, recuperación, autenticación administrativa, creación de sala, inscripción, privacidad del alias, visibilidad condicional de las credenciales, finalización y cierre. Al cerrar, se eliminan la sala y sus inscripciones y se conservan los perfiles.

## Reglas del producto

- Una única sala activa a la vez, máximo 48 jugadores.
- Un perfil por ID de Free Fire con nickname, WhatsApp argentino de 10 dígitos, alias de Mercado Pago y consentimiento de contacto.
- Una inscripción por jugador y por sala.
- El jugador que se inscribe puede consultar las credenciales de la sala.
- El alias de Mercado Pago es privado para administración.
- Al cerrar la jornada se eliminan la sala activa y las inscripciones. Se conservan los perfiles y sesiones.
- No existe historial personal de salas, directorio general de jugadores ni tabla de kills.
- Las kills se verifican manualmente dentro de Free Fire. Salas Argentina no las registra, calcula ni valida automáticamente.
- Los premios se gestionan manualmente. No afirmar pagos o devoluciones automáticas.

## Identidad de jugadores

El jugador presenta su ID de Free Fire. El Worker emite una credencial aleatoria de dispositivo y almacena únicamente el hash. No se pide correo, contraseña ni código de recuperación. Esta decisión simplificada se mantiene por definición del producto.

La administración revisa manualmente los cambios de alias antes de gestionar un premio. La app no demuestra por sí sola la titularidad del ID ni del alias.

## Arquitectura técnica

- Frontend estático: actualmente se prueba en localhost. Antes de producción comercial, evaluar/migrar el hosting a Cloudflare Pages.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Notificaciones privadas: Telegram Bot, mediante secretos del Worker.
- Canal público de Telegram: propuesto, separado del chat privado de administración.
- YouTube Live: enlace opcional por sala, propuesto.
- Mercado Pago Checkout Pro y webhook: etapa futura, todavía no implementada.

El navegador no accede directamente a D1. Los secretos de administración, Telegram y Mercado Pago nunca deben estar en los archivos del frontend ni en Git.

## Perfiles y Telegram

Al guardar o actualizar un perfil, el Worker puede enviar al chat privado de administración el nickname, ID, WhatsApp y alias. Esta notificación fue probada en staging.

El registro de perfil no equivale a una inscripción a sala ni a un pago. Los eventos de inscripción, pago y cambios de fase son distintos y deben notificarse por separado.

No publicar IDs, teléfonos, alias, room credentials ni sesiones en un canal público. El consentimiento actual de contacto cubre el roster de jugadores inscriptos, no una publicación general en Telegram. Cualquier publicación pública de nicknames requiere consentimiento explícito separado.

## Sala y cupos

D1 impone una sola sala activa, una sola inscripción por jugador y un máximo de 48 participantes. La API debe ser la autoridad para aceptar/rechazar inscripciones y devolver el número real de ocupación.

Las futuras asignaciones de asiento del 1 al 48 deben realizarse atómicamente en el servidor. Los reintentos no deben crear otro asiento ni duplicar avisos.

## Privacidad del roster

El endpoint `GET /v1/rooms/active/roster` exige una sesión de jugador válida y comprueba que ese jugador esté inscripto en la sala activa. Solo entonces devuelve nickname, ID y WhatsApp cuando el consentimiento está marcado. El contador agregado sigue disponible para visitantes a través de `GET /v1/rooms/active`.

El alias nunca se incluye en la respuesta del roster de jugadores. La privacidad se aplica en el Worker, no solo ocultando elementos de la interfaz. Esta validación quedó incorporada en la rama de staging y pasó la validación automatizada de TypeScript.

## Telegram público

Se recomienda un canal unidireccional público, no un grupo de conversación: los usuarios siguen las novedades y el bot publica mediante el permiso de administrador correspondiente. La configuración del canal debe ser independiente del chat privado de administración.

Eventos propuestos: sala abierta, lugares ocupados, 48/48 cupos completos, sala en juego, finalización y cierre. Publicar primero número de asiento y ocupación, sin datos personales. Evitar spam mediante un mensaje de estado editable y anuncios en hitos clave.

## YouTube

Cada sala podrá tener un enlace de directo opcional administrado desde el panel. Validar que el enlace corresponda a YouTube y generar el reproductor desde el ID del vídeo. No aceptar HTML arbitrario ni URLs de otros dominios. Si el vídeo no permite inserción, ofrecer abrirlo directamente en YouTube.

## Pagos y premios

Checkout Pro y webhook de Mercado Pago no están implementados. La inscripción actual solo registra un lugar en D1; no comprueba cobro. Si se implementa cobro, separar estado de inscripción y estado de pago, confirmar el pago solo tras validar el webhook y la operación en servidor, y procesar eventos de forma idempotente.

No implementar payouts ni reembolsos automáticos. Un crédito de próxima sala bonificada por Booyah requiere definir precio y reglas antes de programarlo; solo administración podrá otorgarlo tras verificar el resultado en Free Fire.

## Métricas

Se podrán guardar agregados anónimos diarios para medir tiempo a primera inscripción, tiempo a 24/48 y 48/48, porcentaje de salas completas en menos de cinco minutos y fuente agregada de captación (YouTube, Telegram, WhatsApp, Instagram). No guardar un historial personal de salas ni usar polling continuo.

## Reglas operativas

- No utilizar WebSockets ni consultas cada segundo para el roster.
- Evitar llamadas duplicadas y notificaciones duplicadas.
- Todas las validaciones de integridad ocurren en el Worker y/o D1, no solo en el navegador.
- Aplicar cambios primero en staging y verificar migraciones, TypeScript y pruebas antes de preparar producción.
- Preservar intactas las tablas y recursos históricos de Firebase mientras el backend nuevo siga en staging.
