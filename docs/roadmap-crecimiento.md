# Roadmap de crecimiento — Salas Argentina

Documento de producto y arquitectura. Las funciones descritas como propuestas no se consideran implementadas hasta completar su desarrollo y pruebas en staging.

## Objetivo

Aumentar la velocidad de ocupación de las salas, la confianza del jugador y la repetición de participación sin añadir dependencias pagas ni conservar historiales personales innecesarios.

La regla de producto es que toda señal pública refleje un hecho confirmado por el backend. No publicar pagos, cupos ni premios que no hayan sido comprobados.

## Estado comprobado

- Perfiles persistidos y recuperables en Cloudflare D1.
- Una única sala activa y límite de 48 inscripciones.
- Prevención de inscripciones duplicadas.
- Credenciales de sala visibles solo después de la inscripción autenticada.
- Alias de Mercado Pago visible en el panel administrativo y no incluido en el roster público.
- Finalización y cierre probados: se eliminan sala e inscripciones y se conserva el perfil.
- Acceso administrativo en el Worker.
- Avisos privados de nuevo perfil y perfil actualizado probados en Telegram.
- El endpoint actual de inscripción no integra Mercado Pago: una inscripción exitosa todavía no significa que un pago haya sido verificado.

## Canales de comunicación

### Telegram privado de administración

Se conserva el chat privado actualmente configurado. Recibe datos de perfil y, en la siguiente etapa, avisos operativos de inscripciones confirmadas, sala completa, inicio, finalización y cierre. No se sustituye por el canal público.

### Canal público de Telegram

Se recomienda un canal público de una sola vía, no un grupo de conversación. Los jugadores pueden seguir las novedades y solo administración/el bot publica. El bot debe agregarse como administrador con permiso para publicar mensajes.

El Worker tendrá una configuración independiente `TELEGRAM_PUBLIC_CHAT_ID`. No reutilizar `TELEGRAM_CHAT_ID`, que corresponde al chat privado del administrador.

Eventos públicos propuestos:
- Sala publicada: inscripción abierta y contador 0/48.
- Nuevo lugar confirmado: número de lugar y ocupación actual.
- Sala completa: 48/48 y cupos cerrados.
- Sala en juego, finalizada y cerrada.
- Enlace del directo de YouTube, cuando se configure uno para esa sala.

La publicación nunca debe incluir ID de Free Fire, WhatsApp, alias de Mercado Pago, contraseñas de sala ni credenciales de sesión.

El consentimiento actual autoriza mostrar datos a otros inscriptos, no a todo Internet. Por eso, el canal debe publicar por defecto el número de lugar y la ocupación, sin datos personales. Si más adelante se desea mostrar nicknames, se agregará un consentimiento separado, explícito y opcional para el canal público.

### Asientos y ocupación

Cada inscripción nueva confirmada debe recibir un número único del 1 al 48, asignado por el servidor en el mismo proceso atómico que crea la inscripción. Un reintento del mismo jugador conserva el lugar original y no genera otra notificación.

- 0/48 a 47/48: cupos abiertos.
- 48/48: cupos cerrados automáticamente.
- Una nueva sala comienza desde el lugar 1.
- El servidor es la autoridad del contador; el navegador y Telegram solo muestran el resultado.

Para evitar spam en el canal se recomienda un mensaje de estado de la sala que se actualice, más anuncios separados en hitos relevantes (apertura, mitad de cupos y sala completa). Si la experiencia demuestra que el público prefiere avisos por cada asiento, se puede habilitar ese formato.

La entrega de avisos debe ser idempotente: los reintentos HTTP y los jugadores duplicados no deben publicar dos veces el mismo lugar. Se diseñará una cola/outbox en D1 o un mecanismo equivalente antes de activar las publicaciones.

## YouTube en cada sala

Agregar a la sala un campo opcional `youtube_live_url`, editable desde ADMIN. En la pantalla pública:
- Si no hay enlace, no se muestra el módulo.
- Si hay enlace válido, aparece un botón "VER EN VIVO" y un reproductor incrustado compatible con YouTube.
- Aceptar únicamente URLs de YouTube y extraer un ID de vídeo válido; nunca insertar HTML arbitrario enviado por administración.
- Usar el reproductor con modo de privacidad mejorada cuando sea compatible. El enlace debe permitir inserción; vídeos restringidos por edad u otras restricciones pueden abrirse directamente en YouTube.

El enlace también puede incluirse en los avisos del canal público. No hace falta integrar la API de YouTube para incrustar un vídeo por URL.

## Recompensa por Booyah

Propuesta: cuando administración comprueba el resultado en Free Fire, puede otorgar al jugador un crédito de "próxima inscripción bonificada". La verificación es manual y el sistema no registra ni calcula kills.

No implementar todavía hasta definir el precio de inscripción y las reglas: cuántos créditos se permiten, vencimiento, si se puede transferir, qué pasa si se cancela una sala y cómo se consume. El crédito debe persistir en el perfil y consumirse una sola vez; nunca otorgarlo automáticamente por un dato enviado por el cliente.

## Métricas para alcanzar la meta de llenar en cinco minutos

No hace falta crear un historial de jugadores o salas para medir rendimiento. Se pueden conservar únicamente agregados anónimos por día:
- segundos desde apertura hasta primera inscripción;
- tiempo hasta 24/48 y 48/48;
- cantidad total de inscripciones y salas completas;
- proporción de salas que alcanzan 48 cupos en cinco minutos;
- origen agregado de las visitas/inscripciones (YouTube, Telegram, WhatsApp, Instagram), mediante etiquetas de enlace.

No conservar teléfonos, IDs ni nicknames en estas métricas. Se puede establecer una retención corta para agregados y mostrar un pequeño panel ADMIN con promedio, mediana y porcentaje de salas llenadas en menos de cinco minutos. No registrar clics o visitas mediante sondeos cada segundo.

## Pagos

Mercado Pago Checkout Pro y webhook todavía no están implementados. Hasta entonces, la API solo confirma la inscripción técnica, no un pago.

Al implementar pagos:
1. Separar estado de inscripción y estado de pago.
2. Crear preferencia de pago desde el Worker.
3. Confirmar el pago solo tras verificarlo en servidor mediante webhook y consulta a Mercado Pago.
4. Reservar temporalmente un lugar durante el checkout y liberar reservas vencidas.
5. Enviar "pago confirmado" a Telegram solo después de la verificación real.
6. Procesar las notificaciones de manera idempotente para evitar duplicados.

No implementar transferencias automáticas de premios ni reembolsos automáticos.

## Hosting gratuito y límites operativos

Antes de una publicación comercial, migrar el frontend desde GitHub Pages a Cloudflare Pages y mantener GitHub como repositorio. La documentación de GitHub establece que Pages no debe usarse para sitios principalmente destinados a facilitar transacciones comerciales o proporcionar SaaS.

Cloudflare Workers y D1 tienen cuotas Free diarias y límites de ejecución/almacenamiento. El diseño debe minimizar consultas, agrupar lecturas, evitar polling y revisar métricas de uso en Cloudflare. No prometer infraestructura gratuita ilimitada ni asumir que cualquier volumen futuro cabe siempre en el plan gratuito.

## Orden recomendado

1. Crear el canal público y dar al bot permiso de publicación.
2. Implementar asientos 1–48 y notificaciones públicas/privadas idempotentes.
3. Añadir el enlace y reproductor de YouTube por sala.
4. Añadir métricas agregadas de conversión y velocidad de llenado.
5. Definir precio y reglas del crédito Booyah; después implementar el crédito.
6. Diseñar e integrar Checkout Pro y webhooks cuando el flujo comercial esté definido.
7. Migrar frontend a Cloudflare Pages y preparar producción aislada del staging.

## Criterios para habilitar cada función

- No mostrar datos personales en el canal público sin consentimiento público específico.
- No enviar una notificación de inscripción por duplicado.
- El lugar asignado debe ser único incluso con solicitudes simultáneas.
- La inscripción 49 debe ser rechazada por el servidor y por la restricción D1.
- La sala completa debe rechazar nuevos registros.
- El link de YouTube debe validarse como URL permitida.
- Los estados "pagado" y "bonificado" deben tener evidencia y persistencia en el servidor.
- Cualquier función nueva se prueba en staging antes de integrarse a producción.
