# Salas Argentina

Aplicación web para organizar una única sala privada de Free Fire en modo SOLO, con hasta 48 jugadores.

## Funciones del núcleo implementadas y probadas en staging

- Perfil por ID de Free Fire: nickname, WhatsApp, alias de Mercado Pago y consentimiento de contacto.
- Recuperación de perfil por ID.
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

## Mercado Pago — implementación en curso en staging

- Checkout Pro mediante **Preferences API** para alojar el checkout en Mercado Pago.
- Importe fijo: **ARS $1.400** por inscripción.
- La preferencia no excluye medios de pago; Checkout Pro muestra los medios disponibles para la cuenta compradora, incluido Dinero en cuenta cuando esté habilitado.
- Salas Argentina no solicita ni guarda el correo del comprador en el perfil.
- El backend reserva temporalmente un asiento y confirma la inscripción únicamente después de verificar directamente en Mercado Pago un pago `approved` con detalle `accredited`, importe exacto y moneda ARS.
- Webhook con validación HMAC y reconciliación de pagos pendientes.
- El alias de Mercado Pago del perfil es solo un dato privado de contacto; no confirma pagos ni inicia transferencias.

**Estado:** el código de integración está en la rama de trabajo. Falta cambiar la aplicación de Mercado Pago a Preferences API, configurar el secreto de Webhooks, aplicar la migración `0004` en D1 staging, desplegar y completar las pruebas de punta a punta. No hay cobros reales habilitados.

## Kills

Free Fire es la fuente de verdad. La app no registra, calcula ni valida automáticamente kills o rankings. La administración revisa los resultados en el juego.

## Arquitectura y staging

- Frontend estático.
- API: Cloudflare Worker.
- Base de datos: Cloudflare D1.
- Esta rama apunta al Worker y a la base D1 aislados de staging. No cambiarla a producción durante las pruebas.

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
