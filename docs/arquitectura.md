# Salas Argentina — arquitectura objetivo

## Objetivo del producto

Salas Argentina organiza la inscripción de jugadores a una única sala activa de Free Fire. No es una red social, un directorio de jugadores ni un sistema de estadísticas del juego.

## Estado actual

- Frontend estático publicado en GitHub Pages.
- La app continúa en modo `demo` y guarda información en el navegador actual.
- El Worker histórico responde en Cloudflare, pero su código exige Firebase Auth y usa rutas incompatibles con el adaptador actual.
- La D1 existente conserva el esquema anterior. No se debe borrar ni recrear.
- No hay integración operativa de Mercado Pago ni secretos de Telegram configurados.

## Funciones del sistema

- Un único perfil por ID de Free Fire.
- Perfil: nickname, ID de Free Fire, WhatsApp argentino de 10 dígitos, alias de Mercado Pago y consentimiento para mostrar el contacto.
- Una sola sala activa, con un máximo de 48 inscriptos.
- Roster limitado a los participantes de la sala activa. No existe buscador ni directorio general de jugadores.
- El alias de Mercado Pago es privado y solo lo consulta administración.
- Al cerrar y liquidar la jornada, se eliminan la sala y sus inscripciones. No se conserva historial de salas ni de participación.
- Los perfiles pueden permanecer guardados para que el jugador no tenga que volver a completar todos sus datos.

## Kills y premios

Free Fire es la fuente de verdad de las kills y las asocia con el ID real del jugador. Salas Argentina no registra kills, no calcula rankings ni inventa resultados. La administración verifica los resultados en el juego y gestiona manualmente los premios usando el ID y el alias de Mercado Pago del perfil.

La app no debe presentarse como conectada a una API oficial de Garena ni afirmar que verifica automáticamente kills. Si más adelante se aporta evidencia del juego, la revisión seguirá siendo administrativa salvo que exista una integración oficial y verificable.

## Arquitectura

- GitHub Pages: frontend estático.
- Cloudflare Worker: única API; valida todas las escrituras.
- Cloudflare D1: base de datos compartida.
- Telegram Bot: notificaciones administrativas enviadas desde el Worker.
- Mercado Pago: integración de cobros, si se habilita, mediante Checkout Pro y webhook validado en servidor. No se implementan payouts ni transferencias automáticas de premios.

El navegador nunca se conecta directamente a D1. No se guardan tokens de Telegram, credenciales de Mercado Pago ni secretos administrativos en GitHub Pages.

## Identidad simplificada

El jugador ingresa su ID de Free Fire. El Worker emite una credencial aleatoria de dispositivo, que se guarda localmente y se envía como Bearer token en las siguientes solicitudes. Si el jugador borra los datos o cambia de dispositivo, vuelve a ingresar su ID y solicita una credencial nueva; la anterior queda invalidada. No se solicita correo, contraseña ni código de recuperación.

Esta decisión prioriza simplicidad y acepta una limitación: el ID de Free Fire identifica al participante dentro del juego, pero por sí solo no prueba quién controla ese perfil de Salas Argentina. Al reemitir la credencial, otra persona que conozca el ID podría reclamar el perfil o modificar el alias. La verificación de kills en Free Fire identifica al jugador del juego, pero no demuestra la propiedad del alias de Mercado Pago. La administración debe revisar manualmente los cambios de alias antes de transferir un premio.

## Contrato HTTP objetivo

- POST /v1/player/session — emitir o renovar la credencial a partir del ID de Free Fire.
- GET /v1/me — consultar el perfil propio.
- PUT /v1/me — guardar o actualizar nickname, WhatsApp, alias y consentimiento.
- GET /v1/rooms/active — consultar la sala activa.
- GET /v1/rooms/active/roster — consultar el roster paginado de la sala actual.
- GET /v1/rooms/active/registrations/me — comprobar si el jugador actual está inscripto.
- POST /v1/rooms/active/registrations — inscribir al jugador actual.
- GET /v1/admin/room — consultar la única sala activa.
- PUT /v1/admin/room — crear o actualizar la sala activa.
- GET /v1/admin/roster — consultar los datos privados de los participantes de la sala activa, incluido el alias.
- POST /v1/admin/room/finish — marcar la sala como finalizada/procesando liquidación.
- POST /v1/admin/room/close — cerrar la jornada y eliminar la sala y sus inscripciones después de la revisión administrativa.

Este contrato es el objetivo de implementación; no significa que los endpoints ya existan. La autenticación administrativa debe validarse dentro del Worker con un secreto de Cloudflare, nunca con el PIN público de JavaScript.

## Reglas de integridad y privacidad

- D1 garantiza una única sala activa, aunque se reciban solicitudes simultáneas.
- D1 impide más de 48 inscripciones y la doble inscripción del mismo ID en la misma sala.
- El roster de jugadores solo corresponde a la sala activa.
- El roster público devuelve nickname, ID y WhatsApp solo cuando el jugador aceptó compartirlo.
- El alias de Mercado Pago nunca aparece en el roster público.
- El nickname se conserva como cadena Unicode original; no transliterar ni normalizar caracteres.
- Las lecturas públicas no crean ni modifican datos.
- No usar WebSockets, listeners ni consultas cada segundo para el roster. Consultar al abrir la sala o al refrescar manualmente.
- No crear tablas de kills, ranking ni historial de salas.

## Notificaciones

- Al guardar o actualizar el perfil, el Worker puede notificar a Telegram los datos necesarios para administración.
- Si se habilitan cobros, Telegram notifica una inscripción pagada únicamente después de verificar el webhook de Mercado Pago y registrar el evento de forma idempotente.
- No enviar notificaciones por cada cambio visual o fase de sala.

## Etapas de implementación

1. Documentar el contrato y el esquema nuevo sin tocar recursos remotos.
2. Crear migración aditiva en tablas nuevas de D1, preservando intactas las tablas históricas.
3. Construir y probar el Worker nuevo contra esas tablas.
4. Adaptar el adaptador API del frontend y probar perfiles, sala y roster.
5. Incorporar autenticación administrativa y notificaciones Telegram.
6. Implementar Checkout Pro y webhook de Mercado Pago en una etapa separada, antes de activar cobros reales.

No desplegar el Worker nuevo, aplicar migraciones remotas ni activar pagos sin comprobar primero los cambios en local y una instancia de prueba.
