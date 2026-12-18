# Alcance y estado — Salas Argentina

El producto se limita a una única sala privada de Free Fire en modo SOLO, hasta 48 jugadores, con Telegram, YouTube y cobro de inscripción. No agregar premios por Booyah, métricas, estadísticas, campañas, notificaciones por hitos ni módulos no solicitados.

## 1. Telegram — probado en staging

- Canal público unidireccional `@SalasArgentina`.
- Por cada inscripción confirmada se publica nickname, número de asiento y ocupación.
- Al ocupar 48/48 se publica sala completa/cupos cerrados.
- Al finalizar la sala se publica "PROCESANDO PAGOS".
- Al cerrar la sala no se envía un aviso público ni privado.
- Chat privado de administración con avisos de perfil, inscripción confirmada y estado de sala.
- Destinos separados: `TELEGRAM_CHAT_ID` y `TELEGRAM_PUBLIC_CHAT_ID`.

## 2. YouTube — probado en staging

- ADMIN acepta un enlace opcional del directo de YouTube por sala.
- La vista de sala muestra el reproductor y el enlace para abrir YouTube.
- El Worker valida la URL y guarda únicamente el ID del vídeo.

## 3. Mercado Pago — implementación en curso, solo staging

- Checkout Pro mediante Preferences API.
- Precio fijo: ARS $1.400.
- No agregar un campo de correo electrónico al perfil ni guardar el correo del comprador en Salas Argentina.
- Mantener los medios de pago predeterminados de Checkout Pro; no excluir Dinero en cuenta. El medio exacto disponible depende de la cuenta del comprador y de Mercado Pago.
- Reservar temporalmente un asiento al iniciar el checkout.
- Crear la inscripción y avisar por Telegram solo después de verificar con la API de Mercado Pago que el pago esté `approved` y `accredited`, en ARS y por el importe exacto.
- Webhook con verificación de firma, consultas de respaldo, protección contra duplicados y liberación de reservas vencidas cuando no haya un pago pendiente.

Antes de desplegar la integración:
1. Cambiar la API integrada de la aplicación de Mercado Pago a Preferences API y verificar el Access Token de prueba.
2. Configurar el Webhook de pagos para la URL de staging y guardar su firma como secreto `MP_WEBHOOK_SECRET`.
3. Aplicar la migración `0004_mercadopago_payments.sql` en D1 staging.
4. Ejecutar validaciones locales, desplegar el Worker de staging y probar pagos aprobados, rechazados, pendientes, reintentos, vencimiento y notificaciones.

No habilitar cobros reales hasta completar las pruebas y revisar las comisiones y condiciones de disponibilidad del dinero de la cuenta.

## Reglas permanentes

- No tocar el Worker ni la D1 históricos de producción durante el trabajo de staging.
- Mantener secretos fuera del frontend y de GitHub.
- No confirmar inscripción a partir de la URL de retorno; la fuente de verdad es la consulta del servidor a Mercado Pago.
- Al cerrar la jornada se eliminan sala, inscripciones e intentos de pago; perfiles y sesiones permanecen.
