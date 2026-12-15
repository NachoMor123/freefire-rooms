# Salas Argentina — arquitectura

## Estado actual
Esta publicación funciona en modo DEMO. Los datos viven en localStorage del navegador y no se sincronizan entre dispositivos. No procesa dinero ni está conectada a Mercado Pago.

## Separación de responsabilidades
- app.js: pantallas, navegación y eventos de interfaz.
- repository.js: selecciona el adaptador de datos según APP_CONFIG.mode.
- demo-repository.js: persistencia local temporal para pruebas.
- api-repository.js: cliente preparado para el contrato HTTP de producción.
- config.js: configuración pública; nunca guardar secretos aquí.

## Arquitectura objetivo
1. GitHub Pages o Firebase Hosting sirve archivos estáticos.
2. Firebase Authentication identifica al jugador y entrega un ID token.
3. Cloudflare Worker valida identidad, permisos, reglas y límites.
4. Cloudflare D1 guarda perfiles, salas, inscripciones, resultados y eventos de pago.
5. Mercado Pago se integra del lado servidor; un webhook validado confirma pagos.

El navegador nunca debe conectarse directamente a D1 ni contener tokens privados, claves de Mercado Pago o secretos del Worker.

## Reglas que deberá aplicar el backend
- Una única sala activa. Se valida en Worker y D1, no solo ocultando botones.
- Máximo 48 inscripciones; la reserva de cupo debe ser atómica.
- Una inscripción por jugador y sala, con restricción única.
- El perfil se identifica por UID autenticado. El nickname es texto Unicode y se conserva exactamente; no aplicar trim, transliteración, regex de alfabeto ni normalización Unicode.
- ID de Free Fire separado del nickname.
- Las kills se guardan por referencia al jugador inscripto, no reescribiendo datos del jugador.
- Ranking diario consultado por fecha y sala; conservar historial.
- Cerrar una sala bloquea nuevas inscripciones y acceso a credenciales, pero no borra roster ni resultados.
- Premio informativo: kills × 1.000 ARS. El reclamo prepara un mensaje; no hay transferencia automática.

## Contrato HTTP previsto
Estas rutas son el contrato esperado por api-repository.js; no se consideran habilitadas por esta publicación demo.

| Método | Ruta | Uso |
|---|---|---|
| GET | /v1/me | Consultar perfil autenticado |
| PUT | /v1/me | Crear o actualizar perfil |
| GET | /v1/rooms/active | Consultar sala activa |
| GET | /v1/admin/rooms | Historial de salas (admin) |
| POST | /v1/admin/rooms | Crear sala (admin) |
| PATCH | /v1/admin/rooms/:roomId | Editar sala activa (admin) |
| POST | /v1/admin/rooms/:roomId/close | Cerrar sala (admin) |
| POST | /v1/rooms/:roomId/registrations | Inscripción; producción exige pago validado |
| GET | /v1/rooms/:roomId/roster | Consultar roster |
| PUT | /v1/admin/rooms/:roomId/results/:playerId | Cargar kills (admin) |
| GET | /v1/rankings/daily?date=YYYY-MM-DD | Ranking diario |

El adaptador envía Firebase ID token como Authorization: Bearer ... si se configura globalThis.SA_AUTH_TOKEN_PROVIDER. El Worker deberá verificar firma, issuer, audience, expiración y UID; comprobar permisos de administrador en servidor; y devolver errores HTTP explícitos.

## Consumo D1
No hacen falta conexiones permanentes, sockets ni polling. La sala consulta roster al entrar/refrescar; el ranking se consulta al abrir o volver al inicio. Para 48 jugadores, lecturas puntuales son pequeñas. Evitar listeners y refrescos frecuentes.

## Migración segura
1. Inspeccionar el esquema D1 real y el Worker existente antes de migrar. No recrear ni borrar tablas a ciegas.
2. Implementar y probar el contrato /v1 en staging con una D1 separada.
3. Configurar Firebase Auth y permisos de administrador en Worker.
4. Integrar webhook de Mercado Pago y probar pagos aprobados, rechazados, duplicados y reintentos.
5. Cambiar mode a api y establecer apiBaseUrl solo cuando el Worker esté desplegado y verificado.
6. Probar concurrencia de 48 cupos, sala única activa, cierre, webhook idempotente, ranking y carga de kills.

No ejecutar migraciones destructivas en producción durante estas pruebas.