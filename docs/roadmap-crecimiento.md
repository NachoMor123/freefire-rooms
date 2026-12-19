# Alcance y estado — Salas Argentina

Estado de referencia: rama de producción `backend-salas-sin-historial`; frontend en GitHub Pages y API/D1 en Cloudflare producción. Staging es un entorno separado para validaciones futuras.

El producto se limita a una única sala privada de Free Fire en modo SOLO, hasta 48 jugadores, con Telegram, YouTube y cobro de inscripción. No agregar premios por Booyah, métricas, estadísticas, campañas, notificaciones por hitos ni módulos no solicitados.

## 1. Telegram — integrado

- Canal público unidireccional `@SalasArgentina`.
- Por cada inscripción confirmada se publica nickname, número de asiento y ocupación.
- Al ocupar 48/48 se publica sala completa/cupos cerrados.
- Al finalizar la sala se publica "PROCESANDO PAGOS".
- Al cerrar la sala no se envía un aviso público ni privado.
- Chat privado de administración con avisos de perfil, inscripción confirmada y estado de sala.
- Destinos separados: `TELEGRAM_CHAT_ID` y `TELEGRAM_PUBLIC_CHAT_ID`.

## 2. YouTube — integrado

- ADMIN acepta un enlace opcional del directo de YouTube por sala.
- La vista de sala muestra el reproductor y el enlace para abrir YouTube.
- El Worker valida la URL y guarda únicamente el ID del vídeo.

## 3. Mercado Pago — integrado en producción

- Checkout Pro mediante Preferences API.
- Precio fijo: ARS $1.400.
- No agregar un campo de correo electrónico al perfil ni guardar el correo del comprador en Salas Argentina.
- Mantener los medios de pago predeterminados de Checkout Pro; no excluir Dinero en cuenta. El medio exacto disponible depende de la cuenta del comprador y de Mercado Pago.
- Reservar temporalmente un asiento al iniciar el checkout.
- Crear la inscripción y avisar por Telegram solo después de verificar con la API de Mercado Pago que el pago esté `approved` y `accredited`, en ARS y por el importe exacto.
- Webhook con verificación de firma, consultas de respaldo, protección contra duplicados y liberación de reservas vencidas cuando no haya un pago pendiente.

Controles implementados: reserva atómica de asiento, un único intento pendiente por jugador y por asiento, protección para impedir preferencias duplicadas durante la preparación, verificación de firma HMAC y confirmación únicamente después de consultar a Mercado Pago un pago aprobado/acreditado por el importe y moneda esperados. La reconciliación programada conserva reservas si no puede consultar Mercado Pago y no libera un asiento que podría estar pagado.

La prueba final de extremo a extremo con dinero real debe hacerse desde una cuenta compradora distinta a la cuenta vendedora. Las simulaciones y pruebas locales no equivalen a una prueba de carga ni prueban todos los medios de pago.

## Reglas permanentes

- No confundir staging con producción ni apuntar staging a la D1 de producción.
- Mantener secretos fuera del frontend y de GitHub.
- No confirmar inscripción a partir de la URL de retorno; la fuente de verdad es la consulta del servidor a Mercado Pago.
- Al cerrar la jornada se eliminan sala, inscripciones e intentos de pago; perfiles y sesiones permanecen.
