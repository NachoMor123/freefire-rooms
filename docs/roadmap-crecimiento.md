# Próximas funciones — Salas Argentina

Alcance acordado: solo Telegram, YouTube y numeración de lugares. No agregar premios por Booyah, métricas, estadísticas, campañas, notificaciones por hitos ni otras funciones no solicitadas.

## 1. Telegram público

Crear un canal público unidireccional. El bot existente `@barber_vip_registros_bot` será administrador y único publicador automatizado.

Por cada inscripción aceptada por el backend, publicar un aviso sencillo:
- "Lugar 01/48 ocupado — 1/48"
- "Lugar 02/48 ocupado — 2/48"
- y así hasta el lugar 48.

Al llegar a 48/48, publicar "SALA COMPLETA — CUPOS CERRADOS". No enviar mensajes de hitos intermedios ni anuncios adicionales.

No publicar nickname, ID de Free Fire, WhatsApp, alias Mercado Pago, credenciales de la sala ni datos personales.

La asignación de asiento debe ocurrir en el servidor y ser atómica. Un jugador duplicado conserva su asiento; los reintentos no generan un asiento ni una notificación adicional.

El canal público utiliza una variable separada `TELEGRAM_PUBLIC_CHAT_ID`. El chat privado del administrador conserva `TELEGRAM_CHAT_ID`.

## 2. Telegram privado de administración

Conservar las notificaciones actuales de nuevo perfil y perfil actualizado.

Agregar un aviso privado cuando se confirme una nueva inscripción, con el lugar asignado y la ocupación actual. Agregar avisos privados cuando la sala se publique, se finalice y se cierre.

No afirmar que una inscripción fue pagada: el flujo actual de inscripción no verifica pagos. Hasta que exista integración y webhook de Mercado Pago, el mensaje debe decir "inscripción registrada", no "pago confirmado".

## 3. YouTube por sala

Agregar en ADMIN un campo opcional para pegar el enlace del directo de YouTube de esa sala.

Si hay enlace, mostrar en la vista de la sala un botón "VER EN VIVO" y el reproductor de YouTube. Si no hay enlace, ocultar el módulo.

Validar que la URL sea de YouTube y extraer el ID del vídeo en el Worker. No permitir HTML o iframe arbitrario.

## Orden de implementación

1. Desplegar en staging la protección de roster ya incorporada y probar acceso autorizado/no autorizado.
2. Agregar asiento 1–48 en D1 y asignación atómica.
3. Implementar avisos privados y publicaciones del canal público sin duplicados.
4. Añadir el enlace YouTube por sala y el reproductor.
5. Probar todo en staging. No desplegar en producción hasta completar estas pruebas.

No implementar métricas, premios por Booyah, anuncios por hitos ni funcionalidades adicionales.
