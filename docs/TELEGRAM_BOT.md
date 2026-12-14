# Bot de Telegram: avisos administrativos

El Worker envía una llamada puntual a Telegram cuando se crea por primera vez el perfil del jugador en D1.

## Crear el bot

1. Abrí Telegram y buscá el bot oficial **@BotFather**.
2. Enviá `/newbot`.
3. Elegí el nombre `FreeFire Rooms Avisos` (o el que prefieras).
4. Elegí un username que termine en `bot`.
5. BotFather entrega un token. Guardalo en un lugar seguro; no lo compartas ni lo publiques.

## Obtener tu chat ID

1. Abrí el chat con el bot que acabás de crear.
2. Tocá **Start** o enviá `/start`.
3. Mandale un mensaje, por ejemplo `activar avisos`.
4. En el navegador abrí la API de Telegram, sustituyendo TOKEN por el token privado:

   `https://api.telegram.org/botTOKEN/getUpdates`

5. Buscá `message.chat.id` y copiá el número.
6. No compartas la respuesta completa; contiene tu token en la URL y datos del chat.

Si `result` está vacío, enviá otro mensaje al bot y repetí la consulta.

## Guardar como secretos de Worker

Desde la raíz del repo:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN --config worker/wrangler.toml
npx wrangler secret put TELEGRAM_CHAT_ID --config worker/wrangler.toml
npx wrangler deploy --config worker/wrangler.toml
```

Pegá los valores cuando Wrangler los solicite. No guardes el token en variables `VITE_*`: todo lo que empieza con VITE puede terminar dentro del JavaScript público.

## Mensaje que recibirás

```text
🟢 Nuevo jugador registrado

Correo: jugador@correo.com
Nickname: MiJugador
ID Free Fire: 123456789

El perfil quedó guardado correctamente.
```

La contraseña nunca se envía. Firebase Authentication recibe y administra la contraseña; el Worker solo recibe un Firebase ID token firmado y los datos del perfil.

## Aviso de pago confirmado

Todavía no hay endpoint de pagos habilitado. Cuando lo implementemos, Telegram avisará solamente después de recibir el webhook, verificar firma y estado real en el proveedor, comprobar importe/moneda/referencia, insertar el evento de forma idempotente y confirmar la inscripción en D1. Una URL de retorno del navegador nunca será prueba de pago.
