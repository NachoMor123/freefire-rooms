import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

interface Env {
  DB: D1Database;
  FIREBASE_PROJECT_ID: string;
  APP_ORIGIN: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

interface FirebaseClaims extends JWTPayload {
  email?: string;
  email_verified?: boolean;
}

interface PlayerRow {
  nickname: string;
  game_id: string;
  created_at: string;
}

let firebaseJwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let jwksProjectId = "";

function getJwks(projectId: string) {
  if (!firebaseJwks || jwksProjectId !== projectId) {
    firebaseJwks = createRemoteJWKSet(
      new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
    );
    jwksProjectId = projectId;
  }
  return firebaseJwks;
}

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  if (extraHeaders) new Headers(extraHeaders).forEach((value, key) => headers.set(key, value));
  return new Response(JSON.stringify(data), { status, headers });
}

function isAllowedOrigin(origin: string, env: Env): boolean {
  return origin === env.APP_ORIGIN ||
    origin === "http://localhost:5173" ||
    origin === "http://127.0.0.1:5173";
}

function corsHeaders(origin: string | null, env: Env): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  });
  if (origin && isAllowedOrigin(origin, env)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function withCors(response: Response, cors: Headers): Response {
  const headers = new Headers(response.headers);
  cors.forEach((value, key) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}

async function authenticate(request: Request, env: Env): Promise<FirebaseClaims | null> {
  const match = (request.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!match || !projectId || projectId.startsWith("REPLACE_")) return null;

  try {
    const { payload } = await jwtVerify(match[1], getJwks(projectId), {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    return payload as FirebaseClaims;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  const replacements: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };
  return value.replace(/[&<>"']/g, (character) => replacements[character] ?? character);
}

async function sendTelegram(env: Env, text: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.info("Telegram no configurado; se omite el aviso.");
    return;
  }

  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TELEGRAM_CHAT_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true
    })
  });

  if (!response.ok) throw new Error(`Telegram API respondió HTTP ${response.status}`);
}

function playerRegisteredMessage(email: string, nickname: string, gameId: string): string {
  return [
    "🟢 <b>Nuevo jugador registrado</b>",
    "",
    `📧 Correo: ${escapeHtml(email)}`,
    `🎮 Nickname: ${escapeHtml(nickname)}`,
    `🆔 ID Free Fire: <code>${escapeHtml(gameId)}</code>`,
    "",
    "El perfil quedó guardado correctamente."
  ].join("\n");
}

async function handleGetProfile(env: Env, claims: FirebaseClaims): Promise<Response> {
  const player = await env.DB.prepare(
    "SELECT nickname, game_id, created_at FROM players WHERE firebase_uid = ?"
  ).bind(claims.sub!).first<PlayerRow>();

  return json({
    player: player ? {
      nickname: player.nickname,
      gameId: player.game_id,
      createdAt: player.created_at
    } : null
  });
}

async function handleCreateProfile(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  claims: FirebaseClaims
): Promise<Response> {
  const uid = claims.sub!;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email || email.length > 254) {
    return json({ error: "EMAIL_MISSING", message: "La cuenta no tiene un correo válido." }, 400);
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: "INVALID_JSON", message: "El cuerpo no es JSON válido." }, 400); }

  if (typeof body !== "object" || body === null) {
    return json({ error: "INVALID_BODY", message: "Datos de jugador inválidos." }, 400);
  }

  const input = body as Record<string, unknown>;
  const nickname = typeof input.nickname === "string" ? input.nickname.trim() : "";
  const gameId = typeof input.gameId === "string" ? input.gameId.trim() : "";

  if (nickname.length < 2 || nickname.length > 32) {
    return json({ error: "INVALID_NICKNAME", message: "El nickname debe tener entre 2 y 32 caracteres." }, 400);
  }
  if (!/^[0-9]{5,20}$/.test(gameId)) {
    return json({ error: "INVALID_GAME_ID", message: "La ID debe contener entre 5 y 20 números." }, 400);
  }

  try {
    const inserted = await env.DB.prepare(
      "INSERT OR IGNORE INTO players (firebase_uid, email, nickname, game_id) VALUES (?, ?, ?, ?)"
    ).bind(uid, email, nickname, gameId).run();
    const created = Number(inserted.meta.changes ?? 0) > 0;

    if (!created) {
      const current = await env.DB.prepare(
        "SELECT nickname, game_id, created_at FROM players WHERE firebase_uid = ?"
      ).bind(uid).first<PlayerRow>();

      if (!current) {
        return json({
          error: "GAME_ID_ALREADY_USED",
          message: "Esta ID de Free Fire ya está vinculada a otra cuenta."
        }, 409);
      }

      return json({
        created: false,
        player: { nickname: current.nickname, gameId: current.game_id, createdAt: current.created_at }
      });
    }

    // The database write is authoritative. Telegram is a best-effort, one-off side effect.
    ctx.waitUntil(sendTelegram(env, playerRegisteredMessage(email, nickname, gameId)).catch((error: unknown) => {
      console.error("No se pudo enviar la notificación de registro a Telegram:", error);
    }));

    return json({
      created: true,
      player: { nickname, gameId, createdAt: new Date().toISOString() }
    }, 201);
  } catch (error) {
    console.error("Error al guardar perfil en D1:", error);
    return json({
      error: "PROFILE_SAVE_FAILED",
      message: "No se pudo guardar el registro. Revisá la conexión e intentá completar el registro nuevamente."
    }, 503);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      if (origin && !isAllowedOrigin(origin, env)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);
      return new Response(null, { status: 204, headers: cors });
    }
    if (origin && !isAllowedOrigin(origin, env)) return json({ error: "ORIGIN_NOT_ALLOWED" }, 403);

    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        return json({ status: "ok", service: "freefire-rooms-api" }, 200, cors);
      }

      const claims = await authenticate(request, env);
      if (!claims) return json({ error: "UNAUTHORIZED", message: "Sesión no válida. Iniciá sesión nuevamente." }, 401, cors);

      if (request.method === "GET" && url.pathname === "/api/player/me") {
        return withCors(await handleGetProfile(env, claims), cors);
      }
      if (request.method === "POST" && url.pathname === "/api/player/profile") {
        return withCors(await handleCreateProfile(request, env, ctx, claims), cors);
      }
      return json({ error: "NOT_FOUND" }, 404, cors);
    } catch (error) {
      console.error("Error inesperado en API:", error);
      return json({ error: "INTERNAL_ERROR", message: "Ocurrió un error interno." }, 500, cors);
    }
  }
};
