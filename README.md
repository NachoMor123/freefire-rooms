# FreeFire Rooms

Aplicación PWA para administrar salas privadas de Free Fire, jugadores, cupos e inscripciones.

## Arquitectura

- `apps/web`: React + TypeScript + Vite + Firebase Authentication.
- `worker`: Cloudflare Worker (API), D1 y notificaciones puntuales por Telegram.
- `worker/migrations`: esquema SQL versionado de D1.
- Firebase Hosting: entrega de archivos estáticos.
- Firebase Authentication: identidad con correo y contraseña.
- Cloudflare D1: fuente única de verdad para jugadores, salas, cupos e inscripciones.

## Estado inicial

Esta primera estructura contiene la base técnica. El checkout y la confirmación de pagos todavía no están habilitados; los eventos de pago se conectarán únicamente desde un flujo de backend verificado. No activar cobros reales antes de completar y verificar ese flujo.

## Seguridad

- La contraseña se envía exclusivamente a Firebase Authentication por su SDK y nunca se envía al Worker ni a Telegram.
- El Worker valida los Firebase ID tokens antes de aceptar datos de jugador.
- El token de Telegram y el chat ID se configuran como secretos del Worker, nunca en el frontend ni en Git.
- Las notificaciones Telegram son asíncronas y no bloquean el registro.
- El frontend no es autoridad para el estado de pagos ni para la ocupación de cupos.

## Requisitos

- Node.js LTS
- npm
- Firebase CLI
- Wrangler CLI (se instala desde el workspace del Worker)

## Configuración

Consultar [docs/SETUP_FIREBASE_CLOUDFLARE.md](docs/SETUP_FIREBASE_CLOUDFLARE.md).

## Comandos

```bash
npm install
npm run dev:web
npm run dev:worker
npm run build
```

Para ejecutar la PWA localmente, iniciar el Worker en otra terminal. Vite redirige `/api` a `http://127.0.0.1:8787`.

## Variables

Frontend (`apps/web/.env.local`, no versionar):
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`

Worker (variables no secretas en `worker/wrangler.toml`):
- `FIREBASE_PROJECT_ID`
- `APP_ORIGIN`

Worker (secretos con `wrangler secret put`):
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`

No incluir contraseñas, tokens, claves privadas ni credenciales de pago en Git.
