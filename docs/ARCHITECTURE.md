# Arquitectura

## Componentes

- Firebase Hosting: archivos estáticos de la PWA.
- Firebase Authentication: cuentas y contraseñas.
- Cloudflare Worker: API, autorización y reglas del negocio.
- Cloudflare D1: base de datos relacional.
- Telegram Bot API: avisos administrativos puntuales.

## Alta de jugador

1. El navegador crea la cuenta con el SDK de Firebase Authentication.
2. Firebase devuelve una sesión y un ID token.
3. El navegador envía el ID token y nickname/ID al Worker.
4. El Worker verifica firma, emisor y audiencia del token con las claves públicas de Firebase.
5. El correo se extrae de los claims firmados; el navegador no puede elegir el email que se almacena.
6. El Worker valida los campos e inserta el perfil en D1.
7. Solo si la inserción es nueva, se agenda el aviso de Telegram con `ctx.waitUntil`.
8. Un error de Telegram no revierte ni duplica el perfil.

## Rutas iniciales

- `GET /api/health`: salud del Worker; pública.
- `GET /api/player/me`: perfil del usuario autenticado.
- `POST /api/player/profile`: creación idempotente del perfil; requiere Firebase ID token.

## Cupos

D1 será la fuente única de verdad. El esquema reserva 48 asientos por sala. La asignación concurrente deberá implementarse con escrituras condicionales/transacciones y restricciones únicas, no con contadores del navegador.

## Caché

- Archivos versionados de `/assets/`: caché prolongada.
- `/api/`: excluida del Service Worker y con `Cache-Control: no-store`.
- Perfil, estado de inscripción y pagos: datos privados consultados al backend.
- Cronómetro: calculado localmente desde un timestamp, nunca con polling por segundo.

## Secretos

El token y chat ID de Telegram, y futuros secretos de pago, se configuran como secretos del Worker. Nunca se incluyen en el repositorio ni en variables frontend `VITE_*`.
