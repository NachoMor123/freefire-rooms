import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { notifyPlayerRegistered } from "./telegram";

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

interface AdminRoomRow {
  id: string;
  name: string;
  status: string;
  starts_at: string;
  capacity: number;
  entry_fee_ars: number;
  reward_per_kill_ars: number;
  created_at: string;
  paid_seats: number;
  pending_seats: number;
  available_seats: number;
}

interface AdminPlayerRow {
  email: string;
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
  const match = (request.headers.get("Authorization") ?? "").match(/^Bearer\\s+(.+)$/i);
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!match || !projectId || projectId.startsWith("REPLACE_")) return null;

  try {
    const { payload } = await jwtVerify(match[1], getJwks(projectId), {
      issuer: "https://securetoken.google.com/" + projectId,
      audience: projectId
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    return payload as FirebaseClaims;
  } catch {
    return null;
  }
}

async function isAdmin(env: Env, uid: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT firebase_uid FROM admins WHERE firebase_uid = ? LIMIT 1"
  ).bind(uid).first<{ firebase_uid: string }>();
  return Boolean(row);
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

    ctx.waitUntil(notifyPlayerRegistered(env, { email, nickname, gameId }).catch((error: unknown) => {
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

async function handleAdminOverview(env: Env): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT " +
    "(SELECT COUNT(*) FROM players) AS players, " +
    "(SELECT COUNT(*) FROM rooms) AS rooms, " +
    "(SELECT COUNT(*) FROM rooms WHERE status = 'open') AS open_rooms, " +
    "(SELECT COUNT(*) FROM registrations) AS registrations, " +
    "(SELECT COUNT(*) FROM registrations WHERE payment_status = 'approved') AS paid_registrations"
  ).first<{
    players: number;
    rooms: number;
    open_rooms: number;
    registrations: number;
    paid_registrations: number;
  }>();

  return json({
    players: Number(row?.players ?? 0),
    rooms: Number(row?.rooms ?? 0),
    openRooms: Number(row?.open_rooms ?? 0),
    registrations: Number(row?.registrations ?? 0),
    paidRegistrations: Number(row?.paid_registrations ?? 0)
  });
}

async function handleAdminRooms(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    "SELECT r.id, r.name, r.status, r.starts_at, r.capacity, r.entry_fee_ars, " +
    "r.reward_per_kill_ars, r.created_at, " +
    "(SELECT COUNT(*) FROM room_seats s WHERE s.room_id = r.id AND s.status = 'paid') AS paid_seats, " +
    "(SELECT COUNT(*) FROM room_seats s WHERE s.room_id = r.id AND s.status = 'pending') AS pending_seats, " +
    "(SELECT COUNT(*) FROM room_seats s WHERE s.room_id = r.id AND s.status = 'available') AS available_seats " +
    "FROM rooms r ORDER BY r.starts_at DESC LIMIT 100"
  ).all<AdminRoomRow>();

  return json({
    rooms: (result.results ?? []).map((room) => ({
      id: room.id,
      name: room.name,
      status: room.status,
      startsAt: room.starts_at,
      capacity: Number(room.capacity),
      entryFeeArs: Number(room.entry_fee_ars),
      rewardPerKillArs: Number(room.reward_per_kill_ars),
      paidSeats: Number(room.paid_seats),
      pendingSeats: Number(room.pending_seats),
      availableSeats: Number(room.available_seats)
    }))
  });
}

async function handleCreateAdminRoom(request: Request, env: Env): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: "INVALID_JSON", message: "El cuerpo no es JSON válido." }, 400); }

  if (typeof body !== "object" || body === null) {
    return json({ error: "INVALID_BODY", message: "Los datos de la sala no son válidos." }, 400);
  }

  const input = body as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const startsAt = typeof input.startsAt === "string" ? input.startsAt : "";
  const startsAtMs = Date.parse(startsAt);
  const entryFeeArs = Number(input.entryFeeArs);
  const rewardPerKillArs = Number(input.rewardPerKillArs);

  if (name.length < 3 || name.length > 80) {
    return json({ error: "INVALID_ROOM_NAME", message: "El nombre debe tener entre 3 y 80 caracteres." }, 400);
  }
  if (!startsAt || !Number.isFinite(startsAtMs)) {
    return json({ error: "INVALID_START_DATE", message: "Ingresá una fecha y hora válidas." }, 400);
  }
  if (!Number.isSafeInteger(entryFeeArs) || entryFeeArs < 0 || entryFeeArs > 100000000) {
    return json({ error: "INVALID_ENTRY_FEE", message: "El valor de inscripción no es válido." }, 400);
  }
  if (!Number.isSafeInteger(rewardPerKillArs) || rewardPerKillArs < 0 || rewardPerKillArs > 100000000) {
    return json({ error: "INVALID_KILL_REWARD", message: "La recompensa por kill no es válida." }, 400);
  }

  const roomId = crypto.randomUUID();
  const normalizedStart = new Date(startsAtMs).toISOString();
  const statements = [
    env.DB.prepare(
      "INSERT INTO rooms (id, name, status, starts_at, capacity, entry_fee_ars, reward_per_kill_ars) " +
      "VALUES (?, ?, 'draft', ?, 48, ?, ?)"
    ).bind(roomId, name, normalizedStart, entryFeeArs, rewardPerKillArs),
    ...Array.from({ length: 48 }, (_, index) => env.DB.prepare(
      "INSERT INTO room_seats (room_id, seat_number, status) VALUES (?, ?, 'available')"
    ).bind(roomId, index + 1))
  ];

  await env.DB.batch(statements);
  return json({
    created: true,
    room: {
      id: roomId,
      name,
      status: "draft",
      startsAt: normalizedStart,
      capacity: 48,
      entryFeeArs,
      rewardPerKillArs,
      paidSeats: 0,
      pendingSeats: 0,
      availableSeats: 48
    }
  }, 201);
}

async function handleUpdateAdminRoomStatus(request: Request, env: Env, roomId: string): Promise<Response> {
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: "INVALID_JSON", message: "El cuerpo no es JSON válido." }, 400); }

  const status = typeof body === "object" && body !== null
    ? (body as Record<string, unknown>).status
    : null;
  if (status !== "open" && status !== "closed") {
    return json({ error: "INVALID_ROOM_STATUS", message: "Solo se permite abrir o cerrar las inscripciones." }, 400);
  }

  const result = await env.DB.prepare(
    "UPDATE rooms SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
    "WHERE id = ? AND status NOT IN ('finished', 'cancelled')"
  ).bind(status, roomId).run();

  if (Number(result.meta.changes ?? 0) === 0) {
    return json({ error: "ROOM_NOT_FOUND_OR_LOCKED", message: "No se encontró la sala o ya está finalizada/cancelada." }, 404);
  }

  return json({ updated: true, roomId, status });
}

async function handleAdminPlayers(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    "SELECT email, nickname, game_id, created_at FROM players ORDER BY created_at DESC LIMIT 200"
  ).all<AdminPlayerRow>();

  return json({
    players: (result.results ?? []).map((player) => ({
      email: player.email,
      nickname: player.nickname,
      gameId: player.game_id,
      createdAt: player.created_at
    }))
  });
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

      if (request.method === "GET" && url.pathname === "/api/admin/me") {
        return json({ admin: await isAdmin(env, claims.sub!) }, 200, cors);
      }

      if (url.pathname.startsWith("/api/admin/")) {
        if (!await isAdmin(env, claims.sub!)) {
          return json({ error: "ADMIN_REQUIRED", message: "Esta cuenta no tiene permisos de administración." }, 403, cors);
        }

        if (request.method === "GET" && url.pathname === "/api/admin/overview") {
          return withCors(await handleAdminOverview(env), cors);
        }
        if (request.method === "GET" && url.pathname === "/api/admin/rooms") {
          return withCors(await handleAdminRooms(env), cors);
        }
        if (request.method === "POST" && url.pathname === "/api/admin/rooms") {
          return withCors(await handleCreateAdminRoom(request, env), cors);
        }
        if (request.method === "GET" && url.pathname === "/api/admin/players") {
          return withCors(await handleAdminPlayers(env), cors);
        }

        const statusMatch = url.pathname.match(/^\/api\/admin\/rooms\/([^/]+)\/status$/);
        if (request.method === "POST" && statusMatch) {
          return withCors(
            await handleUpdateAdminRoomStatus(request, env, decodeURIComponent(statusMatch[1])),
            cors
          );
        }
      }

      return json({ error: "NOT_FOUND" }, 404, cors);
    } catch (error) {
      console.error("Error inesperado en API:", error);
      return json({ error: "INTERNAL_ERROR", message: "Ocurrió un error interno." }, 500, cors);
    }
  }
};
