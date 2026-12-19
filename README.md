# Salas Argentina

Aplicación web para organizar una única sala privada de Free Fire en modo SOLO, con hasta 48 jugadores.

## Funciones del núcleo desplegadas en producción

- Perfil por ID de Free Fire: nickname, WhatsApp, alias de Mercado Pago y consentimiento de contacto.
- Acceso y recuperación de perfil con ID de Free Fire y clave personal de 6 dígitos.
- Panel administrativo con autenticación en Cloudflare Worker.
- Creación, actualización, finalización y cierre de la sala activa.
- Asientos estables del 01 al 48 y protección contra duplicados y el lugar 49.
- Credenciales del juego visibles únicamente al jugador inscripto.
- Alias de Mercado Pago visible únicamente para administración.
- Al cerrar la jornada se eliminan sala, inscripciones e intentos de pago; los perfiles permanecen.

## Telegram y YouTube

- Telegram privado: avisos de perfiles, inscripción confirmada y estados de la sala.
- Telegram público: avisos por lugar ocupado con nickname, número de asiento y ocupación; también informa cuando la sala queda completa.
- Al finalizar una sala se publica "PROCESANDO PAGOS". Al cerrarla no se publica ningún aviso.
- YouTube: enlace opcional administrado desde ADMIN, reproductor integrado y enlace para abrir el directo.

Secretos de Telegram separados: `TELEGRAM_CHAT_ID` para administración y `TELEGRAM_PUBLIC_CHAT_ID` para `@SalasArgentina`.

## Mercado Pago — Checkout Pro integrado

- Checkout Pro mediante **Preferences API** para alojar el checkout en Mercado Pago.
- Importe fijo: **ARS $1.400** por inscripción.
- La preferencia no excluye medios de pago; Checkout Pro muestra los medios disponibles para la cuenta compradora, incluido Dinero en cuenta cuando esté habilitado.
- Salas Argentina no solicita ni guarda el correo del comprador en el perfil.
- El backend reserva temporalmente un asiento y confirma la inscripción únicamente después de verificar directamente en Mercado Pago un pago `approved` con detalle `accredited`, importe exacto y moneda ARS.
- Webhook con validación HMAC y reconciliación de pagos pendientes.
- El alias de Mercado Pago del perfil es solo un dato privado de contacto; no confirma pagos ni inicia transferencias.

**Estado operativo:** el Worker y D1 de producción están desplegados; la API verifica la firma del webhook, consulta el pago directamente en Mercado Pago y confirma reservas solo cuando el pago está `approved/accredited`, en ARS y por el importe exacto. El usuario que cobra no puede validar el circuito comprándose a sí mismo: la prueba final de cobro real debe usar una cuenta compradora distinta.

## Kills

Free Fire es la fuente de verdad. La app no registra, calcula ni valida automáticamente kills o rankings. La administración revisa los resultados en el juego.

## Arquitectura activa

- Frontend estático/PWA: GitHub Pages, publicado desde la raíz de esta rama.
- API: Cloudflare Worker de producción (`freefire-rooms-api-production`).
- Base de datos: Cloudflare D1 de producción (`freefire-rooms-production-db`).
- Staging existe como entorno separado y no se debe confundir con producción.
- Firebase no participa en el flujo activo de la aplicación; las solicitudes actuales van al Worker de Cloudflare y la persistencia va a D1.

La interfaz usa sincronización visible cada 60 segundos; las llamadas API no se guardan en caché. El Service Worker conserva únicamente archivos estáticos. El roster paginado usa una caché de memoria breve en el cliente.

Desde la carpeta del proyecto, iniciar el frontend:

```cmd
python -m http.server 5500
```

Abrir `http://localhost:5500/`.

Validaciones locales:

```cmd
cd worker
npm run typecheck
python scripts/check_migration.py
```

## Documentación

- `docs/arquitectura.md`: arquitectura y reglas del producto.
- `docs/modelo-de-datos.md`: tablas, relaciones y restricciones.
- `docs/contrato-api.md`: rutas y respuestas.
- `docs/roadmap-crecimiento.md`: alcance acotado del producto.
