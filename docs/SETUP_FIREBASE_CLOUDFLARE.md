# Configuración Firebase + Cloudflare

Seguí el orden. No pegues secretos en GitHub, el frontend ni mensajes.

## 1. Firebase

1. Entrá a https://console.firebase.google.com/.
2. Creá un proyecto `freefire-rooms`. El Project ID puede quedar con sufijo si el nombre ya está ocupado.
3. Google Analytics no es necesario para esta primera versión; podés desactivarlo.
4. Abrí **Authentication > Get started > Sign-in method**.
5. Activá el proveedor **Email/Password** y guardá.
6. Abrí **Project settings > General > Your apps**.
7. Registrá una aplicación Web llamada `FreeFire Rooms Web`.
8. Copiá estos campos de la configuración del SDK web: `apiKey`, `authDomain`, `projectId`, `appId`.
9. No habilites Firestore, Realtime Database ni Storage: los datos de negocio están en D1.

### Dominio autorizado

Los dominios predeterminados de Firebase Hosting suelen agregarse automáticamente. Verificá **Authentication > Settings > Authorized domains** y que aparezca `<PROJECT_ID>.web.app`. Para desarrollo local, agregá `localhost` manualmente si Firebase lo requiere. No uses comodines.

## 2. Cloudflare: cuenta y base D1

1. Entrá a https://dash.cloudflare.com/ y creá/iniciá sesión.
2. Abrí **Workers & Pages** y utilizá Workers Free.
3. Cloná el repo en tu PC y abrí CMD/PowerShell dentro de la carpeta del proyecto.
4. Instalá dependencias: `npm install`.
5. Autenticá Wrangler y creá D1:

   ```bash
   npx wrangler login
   npx wrangler d1 create freefire-rooms-db --binding DB --config worker/wrangler.toml --update-config
   ```

6. Con `--update-config`, Wrangler debe escribir automáticamente el UUID real en `worker/wrangler.toml`. Abrí el archivo y confirmá que `database_id` ya no sea `00000000-0000-0000-0000-000000000000`. Si tu versión de Wrangler no lo actualiza, copiá manualmente el UUID que devolvió el comando.
7. En el mismo archivo, reemplazá:
   - `FIREBASE_PROJECT_ID` por el Project ID real de Firebase.
   - `APP_ORIGIN` por `https://<PROJECT_ID>.web.app`.
8. Aplicá la migración a D1 remota:

   ```bash
   npx wrangler d1 migrations apply freefire-rooms-db --remote --config worker/wrangler.toml
   ```

9. Desplegá el Worker:

   ```bash
   npx wrangler deploy --config worker/wrangler.toml
   ```

10. Copiá la URL `https://freefire-rooms-api.<TU_SUBDOMINIO>.workers.dev` que informa Wrangler.

## 3. Secretos de Telegram en Cloudflare

Después de crear el bot y obtener tu chat ID, desde la raíz del repo ejecutá:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN --config worker/wrangler.toml
npx wrangler secret put TELEGRAM_CHAT_ID --config worker/wrangler.toml
```

Wrangler solicita los valores en la terminal. No los escribas en `wrangler.toml`, `.env` del frontend ni GitHub.

Volvé a desplegar después de cargar secretos:

```bash
npx wrangler deploy --config worker/wrangler.toml
```

## 4. Frontend local

1. Copiá `apps/web/.env.example` a `apps/web/.env.development.local` para desarrollo.
2. Completá los cuatro valores de Firebase.
3. En `VITE_API_BASE_URL`, dejá el valor vacío en desarrollo local: Vite redirige `/api` a `http://127.0.0.1:8787`.
4. Iniciá el Worker y Vite en dos terminales:

   Terminal 1:
   ```bash
   npm run dev:worker
   ```

   Terminal 2:
   ```bash
   npm run dev:web
   ```

5. Abrí http://localhost:5173.

Para notificaciones en desarrollo, creá `worker/.dev.vars` (archivo ignorado por Git) con `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`. Nunca copies esos valores a `apps/web/.env.local`.

## 5. Firebase Hosting

1. Instalá Firebase CLI: `npm install -g firebase-tools`.
2. Ejecutá `firebase login`.
3. En Firebase Console, abrí **Build > Hosting > Get started** para aprovisionar el sitio predeterminado si todavía no aparece.
4. Desde la raíz del repo ejecutá `firebase use --add` y elegí el proyecto.
5. Creá `apps/web/.env.production.local` con la configuración Firebase y URL workers.dev. No uses un `.env.local` compartido entre modos, porque puede pisar la URL de API de producción.
6. Construí y desplegá:

   ```bash
   npm run build
   firebase deploy --only hosting
   ```

7. Abrí `https://<PROJECT_ID>.web.app`.

No ejecutes `firebase init hosting` sobre este repositorio en esta etapa: `firebase.json` ya está configurado y la inicialización podría sobrescribir la ruta pública y los headers de caché.

## 6. Comprobaciones

- `https://<WORKER>.workers.dev/api/health` responde `{"status":"ok"}`.
- La PWA abre en Firebase Hosting.
- Crear una cuenta registra identidad en Firebase Authentication.
- Completar nickname e ID crea una fila en D1.
- Telegram recibe una notificación una sola vez tras la primera inserción del perfil.
- La contraseña no aparece en D1, Telegram, logs del Worker ni llamadas a la API.

El archivo `.env.development.local` se usa en `npm run dev`; `.env.production.local` se usa al ejecutar `npm run build`. El `.gitignore` evita que esos archivos se suban a GitHub.

El checkout todavía no está implementado. Antes de activarlo debe existir un flujo completo con creación de pago, webhook verificado, consulta al proveedor, idempotencia y conciliación.
