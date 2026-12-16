# Salas Argentina — arquitectura simple

## Estado de prueba
El frontend se publica en GitHub Pages y usa \`demo-repository.js\`. Los datos de localStorage solo existen en el navegador actual; no se comparten entre usuarios ni dispositivos. No hay pagos ni integración de Mercado Pago.

## Funciones deliberadamente incluidas
- Una sala activa a la vez.
- Perfil con nickname e ID de Free Fire.
- Inscripción y listado público del roster de hasta 48 jugadores.
- Historial de salas.
- Reclamo por WhatsApp al cierre de la jornada.
- Sin ranking, registro de kills, cálculo de premios ni transferencias.

## Arquitectura objetivo gratuita
- GitHub Pages para los archivos estáticos.
- Cloudflare Worker como API.
- Cloudflare D1 como única base de datos compartida.
- Firebase Authentication se puede incorporar para identidad estable cuando sea necesario; no se necesita Firestore.

El navegador nunca se conecta directamente a D1. El Worker valida operaciones de escritura y consulta D1. El listado público de inscriptos debe tener un endpoint GET de solo lectura, sin exigir autenticación, y devolver exclusivamente nickname e ID de Free Fire.

## Contrato HTTP previsto
- GET /v1/rooms/active — consultar sala activa.
- GET /v1/rooms/:roomId/roster — roster público.
- POST /v1/rooms/:roomId/registrations — inscribir usuario (identidad/perfil validado en servidor).
- GET /v1/me — perfil del jugador.
- PUT /v1/me — crear/actualizar perfil.
- GET /v1/me/registrations?date=YYYY-MM-DD — salas del jugador para preparar el reclamo de WhatsApp.
- GET /v1/admin/rooms — historial (admin).
- POST /v1/admin/rooms — crear sala (admin).
- PATCH /v1/admin/rooms/:roomId — editar sala activa (admin).
- POST /v1/admin/rooms/:roomId/close — cerrar sala (admin).

Este contrato describe lo que espera el adaptador frontend; no implica que los endpoints estén desplegados.

## Reglas del backend
- Una sola sala activa, garantizada también en el servidor y D1.
- Máximo 48 inscripciones por sala. Aplicar operación atómica y restricción única por jugador/sala.
- El roster público solo expone nickname e ID de Free Fire; nunca datos privados.
- El nickname es una cadena Unicode opaca: no aplicar trim, transliteración, normalización ni filtros de caracteres. Admitir espacios invisibles.
- Cerrar una sala impide nuevas inscripciones pero conserva historial.
- No usar WebSockets, polling ni listeners para el roster. Consultarlo al abrir la sala o al refrescar manualmente.
- No agregar tablas de kills/ranking mientras no exista una necesidad real.

## Consumo
Cada visita a la pantalla de sala realiza una consulta puntual del roster. Indexar registrations por room_id. No hacer consultas repetidas por segundo. Las lecturas públicas no generan escrituras.

## WhatsApp y pago
El botón prepara un texto con nickname, ID y las salas en las que el jugador se inscribió durante el día. El jugador completa las kills que reclama por sala y envía el mensaje. No hay cálculo ni validación automática de kills en la app. La revisión y liquidación son manuales al cierre del día.

## Seguridad y producción
La clave 2030 es solo de prueba. En producción el Worker valida administración en servidor; nunca confiar en un botón oculto ni en una clave escrita en JavaScript. No guardar secretos en GitHub Pages. Antes de conectar la D1 existente, inspeccionar sus tablas, índices y Worker actual: no borrar ni recrear datos a ciegas.