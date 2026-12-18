import { notifyProfileSaved, notifyRegistration, notifyRoomState } from "./telegram";

interface Env {
  DB: D1Database;
  APP_ORIGIN?: string;
  ADMIN_PIN?: string;
  ADMIN_SESSION_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_PUBLIC_CHAT_ID?: string;
}

interface PlayerRow {
  free_fire_id: string;
  nickname: string | null;
  whatsapp: string | null;
  mp_alias: string | null;
  share_contact: number;
}

interface RoomRow {
  room_id: string;
  starts_at: string;
  game_room_id: string;
  game_room_password: string;
  phase: "published" | "playing" | "processing_payments";
  created_at: string;
  updated_at: string;
  registration_count?: number;
  youtube_video_id?: string | null;
}

interface RegistrationRow {
  id: string;
  free_fire_id: string;
  nickname: string | null;
  whatsapp: string | null;
  mp_alias?: string | null;
  share_contact: number;
  registered_at: string;
  seat_number: number;
}

interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

const encoder = new TextEncoder();
const MAX_PLAYERS = 48;
const DEFAULT_PAGE_SIZE = 10;

function corsHeaders(origin: string | null, env: Env): Headers {
  const headers = new Headers({
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  });

  const allowed = new Set([
    env.APP_ORIGIN ?? "https://nachomor123.github.io",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
  ]);

  if (origin && allowed.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }

  return headers;
}

function jsonResponse(
  body: unknown,
  status: number,
  cors: Headers
): Response {
  const headers = new Headers(cors);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function ok(data: unknown, cors: Headers, status = 200): Response {
  return jsonResponse({ data }, status, cors);
}

function fail(
  code: string,
  message: string,
  status: number,
  cors: Headers
): Response {
  return jsonResponse({ error: code, message }, status, cors);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function bearerToken(request: Request): string | null {
  const match = (request.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function consumeRateLimit(
  request: Request,
  env: Env,
  scope: string,
  limit: number
): Promise<RateLimitDecision> {
  const windowSeconds = 15 * 60;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(nowSeconds / windowSeconds) * windowSeconds;
  const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
  // Store only a digest of scope + IP, never the source IP in clear text.
  const rateKey = await sha256Hex(scope + ":" + clientIp);

  const row = await env.DB.prepare(
    "INSERT INTO sa_auth_rate_limits (rate_key, window_start, attempts) " +
    "VALUES (?, ?, 1) " +
    "ON CONFLICT(rate_key) DO UPDATE SET " +
    "attempts = CASE WHEN sa_auth_rate_limits.window_start = excluded.window_start " +
    "THEN sa_auth_rate_limits.attempts + 1 ELSE 1 END, " +
    "window_start = excluded.window_start " +
    "RETURNING attempts"
  ).bind(rateKey, windowStart).first<{ attempts: number }>();

  // Remove inactive client keys older than one day during the first minute of each UTC day.
  if (nowSeconds % 86400 < 60) {
    await env.DB.prepare(
      "DELETE FROM sa_auth_rate_limits WHERE window_start < ?"
    ).bind(nowSeconds - 86400).run();
  }

  const attempts = Number(row?.attempts ?? 0);
  return {
    allowed: attempts <= limit,
    retryAfterSeconds: Math.max(1, windowStart + windowSeconds - nowSeconds)
  };
}

function constantTimeEqual(left: string, right: string): boolean {
  let difference = left.length ^ right.length;
  const max = Math.max(left.length, right.length);
  for (let index = 0; index < max; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

function validFreeFireId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id.length >= 1 && id.length <= 32 ? id : null;
}

function roomPhase(room: RoomRow): "published" | "playing" | "processing_payments" {
  if (room.phase === "processing_payments") return room.phase;
  return new Date(room.starts_at).getTime() <= Date.now() ? "playing" : "published";
}

function roomForClient(room: RoomRow, includeCredentials: boolean) {
  return {
    id: room.room_id,
    startAt: room.starts_at,
    gameRoomId: includeCredentials ? room.game_room_id : "",
    gameRoomPassword: includeCredentials ? room.game_room_password : "",
    youtubeVideoId: room.youtube_video_id ?? null,
    phase: roomPhase(room),
    createdAt: room.created_at,
    updatedAt: room.updated_at
  };
}

function parseYoutubeVideoId(value: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    let videoId = "";
    if (host === "youtu.be") {
      videoId = url.pathname.split("/").filter(Boolean)[0] ?? "";
    } else if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
      const parts = url.pathname.split("/").filter(Boolean);
      if (url.pathname === "/watch") {
        videoId = url.searchParams.get("v") ?? "";
      } else if (["live", "embed", "shorts"].includes(parts[0] ?? "")) {
        videoId = parts[1] ?? "";
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : null;
  } catch {
    return null;
  }
}

async function createPlayerSession(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const rateLimit = await consumeRateLimit(request, env, "player-session", 60);
  if (!rateLimit.allowed) {
    const response = fail("RATE_LIMITED", "Demasiadas solicitudes. Intentá nuevamente en unos minutos.", 429, cors);
    response.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return response;
  }

  const body = await readJson(request);
  const freeFireId = validFreeFireId(body?.freeFireId);

  if (!freeFireId) {
    return fail("INVALID_FREE_FIRE_ID", "Ingresá un ID de Free Fire válido.", 400, cors);
  }

  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = base64Url(tokenBytes);
  const tokenHash = await sha256Hex(token);
  const now = new Date().toISOString();

  await env.DB.prepare(
    "INSERT INTO sa_players (free_fire_id) VALUES (?) ON CONFLICT(free_fire_id) DO NOTHING"
  ).bind(freeFireId).run();

  await env.DB.prepare(
    "INSERT INTO sa_player_sessions (free_fire_id, token_hash, created_at, last_used_at) " +
    "VALUES (?, ?, ?, ?) " +
    "ON CONFLICT(free_fire_id) DO UPDATE SET " +
    "token_hash = excluded.token_hash, created_at = excluded.created_at, last_used_at = excluded.last_used_at"
  ).bind(freeFireId, tokenHash, now, now).run();

  return ok({ token, freeFireId }, cors, 201);
}

async function playerIdFromRequest(request: Request, env: Env): Promise<string | null> {
  const token = bearerToken(request);
  if (!token || token.length > 256) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT free_fire_id FROM sa_player_sessions WHERE token_hash = ? LIMIT 1"
  ).bind(tokenHash).first<{ free_fire_id: string }>();

  if (!row) return null;

  await env.DB.prepare(
    "UPDATE sa_player_sessions SET last_used_at = ? WHERE free_fire_id = ?"
  ).bind(new Date().toISOString(), row.free_fire_id).run();

  return row.free_fire_id;
}

async function requirePlayer(
  request: Request,
  env: Env,
  cors: Headers
): Promise<string | Response> {
  const playerId = await playerIdFromRequest(request, env);
  return playerId ?? fail("PLAYER_SESSION_REQUIRED", "Ingresá nuevamente tu ID de Free Fire.", 401, cors);
}

async function getMyProfile(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const row = await env.DB.prepare(
    "SELECT free_fire_id, nickname, whatsapp, mp_alias, share_contact " +
    "FROM sa_players WHERE free_fire_id = ? LIMIT 1"
  ).bind(playerId).first<PlayerRow>();

  if (!row) return ok(null, cors);

  return ok({
    nickname: row.nickname ?? "",
    playerId: row.free_fire_id,
    whatsapp: row.whatsapp ?? "",
    mpAlias: row.mp_alias ?? "",
    shareContact: row.share_contact === 1
  }, cors);
}

async function saveMyProfile(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const body = await readJson(request);
  const nickname = typeof body?.nickname === "string" ? body.nickname : "";
  const whatsapp = typeof body?.whatsapp === "string" ? body.whatsapp.replace(/\D/g, "") : "";
  const mpAlias = typeof body?.mpAlias === "string" ? body.mpAlias.trim() : "";
  const shareContact = body?.shareContact === true;

  if (Array.from(nickname).length < 1 || Array.from(nickname).length > 80) {
    return fail("INVALID_NICKNAME", "El nickname debe tener entre 1 y 80 caracteres.", 400, cors);
  }
  if (!/^\d{10}$/.test(whatsapp)) {
    return fail("INVALID_WHATSAPP", "El WhatsApp debe contener exactamente 10 dígitos.", 400, cors);
  }
  if (!mpAlias || mpAlias.length > 80) {
    return fail("INVALID_MP_ALIAS", "Ingresá un alias de Mercado Pago válido.", 400, cors);
  }

  const previous = await env.DB.prepare(
    "SELECT free_fire_id FROM sa_players WHERE free_fire_id = ? AND nickname IS NOT NULL LIMIT 1"
  ).bind(playerId).first<{ free_fire_id: string }>();

  await env.DB.prepare(
    "UPDATE sa_players SET nickname = ?, whatsapp = ?, mp_alias = ?, share_contact = ?, updated_at = ? " +
    "WHERE free_fire_id = ?"
  ).bind(
    nickname,
    whatsapp,
    mpAlias,
    shareContact ? 1 : 0,
    new Date().toISOString(),
    playerId
  ).run();

  ctx.waitUntil(
    notifyProfileSaved(env, {
      freeFireId: playerId,
      nickname,
      whatsapp,
      mpAlias,
      updated: Boolean(previous)
    }).catch(error => console.error("No se pudo enviar la notificación de perfil a Telegram:", error))
  );

  return ok({
    nickname,
    playerId,
    whatsapp,
    mpAlias,
    shareContact
  }, cors);
}

async function getActiveRoom(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at, " +
    "(SELECT COUNT(*) FROM sa_room_registrations r WHERE r.room_id = sa_active_room.room_id) AS registration_count " +
    "FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<RoomRow>();

  if (!room) return ok(null, cors);

  let includeCredentials = false;
  const playerId = await playerIdFromRequest(request, env);
  if (playerId) {
    const registration = await env.DB.prepare(
      "SELECT id FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
    ).bind(room.room_id, playerId).first<{ id: string }>();
    includeCredentials = Boolean(registration);
  }

  return ok({
    ...roomForClient(room, includeCredentials),
    registeredCount: Number(room.registration_count ?? 0)
  }, cors);
}

function pageOptions(url: URL): { limit: number; offset: number } {
  const requestedLimit = Number.parseInt(url.searchParams.get("limit") ?? String(DEFAULT_PAGE_SIZE), 10);
  const requestedOffset = Number.parseInt(url.searchParams.get("cursor") ?? "0", 10);
  return {
    limit: Number.isFinite(requestedLimit) ? Math.max(1, Math.min(MAX_PLAYERS, requestedLimit)) : DEFAULT_PAGE_SIZE,
    offset: Number.isFinite(requestedOffset) ? Math.max(0, requestedOffset) : 0
  };
}

async function getPublicRoster(
  request: Request,
  url: URL,
  env: Env,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const room = await env.DB.prepare(
    "SELECT room_id FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string }>();

  if (!room) return ok({ items: [], total: 0, nextCursor: null }, cors);

  const registration = await env.DB.prepare(
    "SELECT id FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
  ).bind(room.room_id, playerId).first<{ id: string }>();
  if (!registration) {
    return fail("ROSTER_ACCESS_REQUIRED", "El roster está disponible únicamente para jugadores inscriptos en la sala activa.", 403, cors);
  }

  const { limit, offset } = pageOptions(url);
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
  ).bind(room.room_id).first<{ total: number }>();

  const result = await env.DB.prepare(
    "SELECT p.nickname, p.free_fire_id, " +
    "CASE WHEN p.share_contact = 1 THEN p.whatsapp ELSE NULL END AS whatsapp, " +
    "r.registered_at, r.seat_number " +
    "FROM sa_room_registrations r " +
    "JOIN sa_players p ON p.free_fire_id = r.free_fire_id " +
    "WHERE r.room_id = ? ORDER BY r.registered_at, r.id LIMIT ? OFFSET ?"
  ).bind(room.room_id, limit, offset).all<RegistrationRow>();

  const items = (result.results ?? []).map(row => ({
    nickname: row.nickname ?? "",
    playerId: row.free_fire_id,
    whatsapp: row.whatsapp,
    seatNumber: row.seat_number
  }));

  const total = Number(count?.total ?? 0);
  const nextOffset = offset + items.length;

  return ok({
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null
  }, cors);
}

async function isMyRegistration(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const room = await env.DB.prepare(
    "SELECT room_id FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string }>();

  if (!room) return ok(false, cors);

  const registration = await env.DB.prepare(
    "SELECT id FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
  ).bind(room.room_id, playerId).first<{ id: string }>();

  return ok(Boolean(registration), cors);
}

async function registerForActiveRoom(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const profile = await env.DB.prepare(
    "SELECT nickname, whatsapp, mp_alias, share_contact FROM sa_players WHERE free_fire_id = ? LIMIT 1"
  ).bind(playerId).first<Pick<PlayerRow, "nickname" | "whatsapp" | "mp_alias" | "share_contact">>();

  if (
    !profile?.nickname ||
    !profile.whatsapp ||
    !/^[0-9]{10}$/.test(profile.whatsapp) ||
    !profile.mp_alias ||
    profile.share_contact !== 1
  ) {
    return fail("PROFILE_INCOMPLETE", "Completá y guardá todos los datos antes de inscribirte.", 400, cors);
  }

  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; starts_at: string; phase: string }>();

  if (!room || room.phase !== "published" || new Date(room.starts_at).getTime() <= Date.now()) {
    return fail("ROOM_NOT_OPEN", "No hay una sala abierta para inscribirse.", 409, cors);
  }

  const existing = await env.DB.prepare(
    "SELECT id, seat_number FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
  ).bind(room.room_id, playerId).first<{ id: string; seat_number: number }>();

  if (existing) {
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
    ).bind(room.room_id).first<{ total: number }>();
    return ok({
      id: existing.id,
      seatNumber: existing.seat_number,
      registeredCount: Number(count?.total ?? 0),
      alreadyRegistered: true
    }, cors);
  }

  const registrationId = crypto.randomUUID();
  let seatNumber = 0;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO sa_room_registrations (id, room_id, free_fire_id, seat_number) " +
      "SELECT ?, room_id, ?, COALESCE((" +
      "SELECT MAX(seat_number) + 1 FROM sa_room_registrations " +
      "WHERE room_id = sa_active_room.room_id), 1) " +
      "FROM sa_active_room WHERE slot = 1 AND room_id = ? " +
      "AND phase = 'published' AND starts_at > ? " +
      "AND (SELECT COUNT(*) FROM sa_room_registrations " +
      "WHERE room_id = sa_active_room.room_id) < 48 " +
      "RETURNING seat_number"
    ).bind(registrationId, playerId, room.room_id, new Date().toISOString())
      .first<{ seat_number: number }>();

    if (!inserted) {
      const duplicate = await env.DB.prepare(
        "SELECT id, seat_number FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
      ).bind(room.room_id, playerId).first<{ id: string; seat_number: number }>();
      if (duplicate) {
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
        ).bind(room.room_id).first<{ total: number }>();
        return ok({
          id: duplicate.id,
          seatNumber: duplicate.seat_number,
          registeredCount: Number(count?.total ?? 0),
          alreadyRegistered: true
        }, cors);
      }
      return fail("ROOM_FULL", "La sala completó sus 48 lugares o cerró las inscripciones.", 409, cors);
    }
    seatNumber = inserted.seat_number;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("ROOM_FULL")) {
      return fail("ROOM_FULL", "La sala ya completó sus 48 lugares.", 409, cors);
    }
    if (message.includes("UNIQUE constraint failed")) {
      const duplicate = await env.DB.prepare(
        "SELECT id, seat_number FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
      ).bind(room.room_id, playerId).first<{ id: string; seat_number: number }>();
      if (duplicate) {
        const count = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
        ).bind(room.room_id).first<{ total: number }>();
        return ok({
          id: duplicate.id,
          seatNumber: duplicate.seat_number,
          registeredCount: Number(count?.total ?? 0),
          alreadyRegistered: true
        }, cors);
      }
    }
    console.error("Error al inscribir jugador:", error);
    return fail("REGISTRATION_FAILED", "No se pudo completar la inscripción.", 409, cors);
  }

  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
  ).bind(room.room_id).first<{ total: number }>();
  const registeredCount = Number(count?.total ?? 0);

  ctx.waitUntil(notifyRegistration(env, {
    seatNumber,
    registeredCount,
    freeFireId: playerId,
    nickname: profile.nickname
  }).catch(error => console.error("No se pudo enviar el aviso de inscripción a Telegram:", error)));

  return ok({
    id: registrationId,
    seatNumber,
    registeredCount,
    alreadyRegistered: false
  }, cors, 201);
}

async function adminSignature(expiry: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode("salas-admin:" + expiry));
  return base64Url(new Uint8Array(signature));
}

async function createAdminSession(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  if (!env.ADMIN_PIN || !env.ADMIN_SESSION_SECRET || env.ADMIN_SESSION_SECRET.length < 32) {
    return fail("ADMIN_NOT_CONFIGURED", "La administración todavía no está configurada en el servidor.", 503, cors);
  }

  const rateLimit = await consumeRateLimit(request, env, "admin-session", 5);
  if (!rateLimit.allowed) {
    const response = fail("RATE_LIMITED", "Demasiados intentos de acceso. Esperá antes de volver a intentarlo.", 429, cors);
    response.headers.set("Retry-After", String(rateLimit.retryAfterSeconds));
    return response;
  }

  const body = await readJson(request);
  const pin = typeof body?.pin === "string" ? body.pin : "";
  if (!constantTimeEqual(pin, env.ADMIN_PIN)) {
    return fail("ADMIN_UNAUTHORIZED", "Clave de administración incorrecta.", 401, cors);
  }

  const expiry = String(Math.floor(Date.now() / 1000) + 8 * 60 * 60);
  const signature = await adminSignature(expiry, env.ADMIN_SESSION_SECRET);
  return ok({ token: expiry + "." + signature, expiresAt: Number(expiry) }, cors);
}

async function isAdminRequest(request: Request, env: Env): Promise<boolean> {
  if (!env.ADMIN_SESSION_SECRET || env.ADMIN_SESSION_SECRET.length < 32) return false;
  const token = bearerToken(request);
  if (!token) return false;

  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d+$/.test(parts[0])) return false;

  const expiry = Number(parts[0]);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return false;

  const expected = await adminSignature(parts[0], env.ADMIN_SESSION_SECRET);
  return constantTimeEqual(parts[1], expected);
}

async function requireAdmin(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response | null> {
  return await isAdminRequest(request, env)
    ? null
    : fail("ADMIN_UNAUTHORIZED", "Iniciá sesión como administrador.", 401, cors);
}

async function getAdminRoom(env: Env, cors: Headers): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at " +
    "FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<RoomRow>();

  return ok(room ? roomForClient(room, true) : null, cors);
}

async function saveAdminRoom(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const body = await readJson(request);
  const startAt = typeof body?.startAt === "string" ? body.startAt : "";
  const gameRoomId = typeof body?.gameRoomId === "string" ? body.gameRoomId.trim() : "";
  const gameRoomPassword = typeof body?.gameRoomPassword === "string" ? body.gameRoomPassword.trim() : "";
  const youtubeLiveUrl = typeof body?.youtubeLiveUrl === "string" ? body.youtubeLiveUrl.trim() : "";
  const youtubeVideoId = youtubeLiveUrl ? parseYoutubeVideoId(youtubeLiveUrl) : null;
  if (youtubeLiveUrl && !youtubeVideoId) {
    return fail("INVALID_YOUTUBE_URL", "Pegá un enlace válido de YouTube para el directo.", 400, cors);
  }

  const parsedStartAt = new Date(startAt);
  if (!startAt || !Number.isFinite(parsedStartAt.getTime()) || parsedStartAt.getTime() <= Date.now() || !gameRoomId || !gameRoomPassword) {
    return fail("INVALID_ROOM", "Ingresá una fecha futura y revisá el ID y la contraseña de la sala.", 400, cors);
  }
  const normalizedStartAt = parsedStartAt.toISOString();

  const existing = await env.DB.prepare(
    "SELECT room_id, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; phase: string }>();
  const creating = !existing;

  if (existing) {
    const fullRoom = await env.DB.prepare(
      "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at " +
      "FROM sa_active_room WHERE slot = 1 LIMIT 1"
    ).first<RoomRow>();

    if (fullRoom && roomPhase(fullRoom) !== "published") {
      return fail("ROOM_LOCKED", "La sala ya comenzó y no se puede editar.", 409, cors);
    }

    const now = new Date().toISOString();
    const updated = await env.DB.prepare(
      "UPDATE sa_active_room SET starts_at = ?, game_room_id = ?, game_room_password = ?, youtube_video_id = ?, updated_at = ? " +
      "WHERE slot = 1 AND phase = 'published' AND starts_at > ?"
    ).bind(normalizedStartAt, gameRoomId, gameRoomPassword, youtubeVideoId, now, now).run();

    if (Number(updated.meta.changes ?? 0) === 0) {
      return fail("ROOM_LOCKED", "La sala ya comenzó y no se puede editar.", 409, cors);
    }
  } else {
    const roomId = crypto.randomUUID();
    try {
      await env.DB.prepare(
        "INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase) " +
        "VALUES (1, ?, ?, ?, ?, ?, 'published')"
      ).bind(roomId, normalizedStartAt, gameRoomId, gameRoomPassword, youtubeVideoId).run();
    } catch (error) {
      console.error("No se pudo crear la sala:", error);
      return fail("ACTIVE_ROOM_EXISTS", "Ya existe una sala activa.", 409, cors);
    }
  }

  if (creating) {
    ctx.waitUntil(notifyRoomState(env, "published").catch(error =>
      console.error("No se pudo notificar la publicación de la sala:", error)
    ));
  }
  return getAdminRoom(env, cors);
}

async function getAdminRoster(
  url: URL,
  env: Env,
  cors: Headers
): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string }>();

  if (!room) return ok({ items: [], total: 0, nextCursor: null }, cors);

  const { limit, offset } = pageOptions(url);
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
  ).bind(room.room_id).first<{ total: number }>();

  const result = await env.DB.prepare(
    "SELECT p.nickname, p.free_fire_id, p.whatsapp, p.mp_alias, p.share_contact, r.registered_at, r.seat_number " +
    "FROM sa_room_registrations r " +
    "JOIN sa_players p ON p.free_fire_id = r.free_fire_id " +
    "WHERE r.room_id = ? ORDER BY r.registered_at, r.id LIMIT ? OFFSET ?"
  ).bind(room.room_id, limit, offset).all<RegistrationRow>();

  const items = (result.results ?? []).map(row => ({
    nickname: row.nickname ?? "",
    playerId: row.free_fire_id,
    whatsapp: row.whatsapp ?? "",
    mpAlias: row.mp_alias ?? "",
    shareContact: row.share_contact === 1,
    seatNumber: row.seat_number
  }));

  const total = Number(count?.total ?? 0);
  const nextOffset = offset + items.length;
  return ok({
    items,
    total,
    nextCursor: nextOffset < total ? String(nextOffset) : null
  }, cors);
}

async function finishActiveRoom(env: Env, ctx: ExecutionContext, cors: Headers): Promise<Response> {
  const now = new Date().toISOString();
  const updated = await env.DB.prepare(
    "UPDATE sa_active_room SET phase = 'processing_payments', updated_at = ? " +
    "WHERE slot = 1 AND phase = 'published' AND starts_at <= ?"
  ).bind(now, now).run();

  if (Number(updated.meta.changes ?? 0) === 1) {
    ctx.waitUntil(notifyRoomState(env, "finished").catch(error =>
      console.error("No se pudo notificar la finalización de la sala:", error)
    ));
    return ok({ finished: true }, cors);
  }

  const room = await env.DB.prepare(
    "SELECT phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ phase: string }>();

  if (!room) return fail("NO_ACTIVE_ROOM", "No hay una sala activa.", 404, cors);
  if (room.phase === "processing_payments") return ok({ finished: true }, cors);
  return fail("ROOM_NOT_STARTED", "La sala todavía no llegó a su horario de inicio.", 409, cors);
}

async function closeActiveRoom(env: Env, ctx: ExecutionContext, cors: Headers): Promise<Response> {
  // La condición y el borrado se ejecutan en una sola sentencia.
  // ON DELETE CASCADE elimina las inscripciones de esta jornada.
  const deleted = await env.DB.prepare(
    "DELETE FROM sa_active_room WHERE slot = 1 AND phase = 'processing_payments'"
  ).run();

  if (Number(deleted.meta.changes ?? 0) === 0) {
    const room = await env.DB.prepare(
      "SELECT phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
    ).first<{ phase: string }>();
    if (!room) return fail("NO_ACTIVE_ROOM", "No hay una sala activa.", 404, cors);
    return fail("ROOM_NOT_READY_TO_CLOSE", "Primero finalizá la sala y completá la liquidación manual.", 409, cors);
  }

  // Los perfiles y las credenciales de los jugadores permanecen.
  ctx.waitUntil(notifyRoomState(env, "closed").catch(error =>
    console.error("No se pudo notificar el cierre de la sala:", error)
  ));
  return ok({ closed: true, historyRetained: false }, cors);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request.headers.get("Origin"), env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (request.method === "GET" && url.pathname === "/api/health") {
        return ok({ status: "ok", service: "freefire-rooms-api-staging" }, cors);
      }

      if (request.method === "POST" && url.pathname === "/v1/player/session") {
        return await createPlayerSession(request, env, cors);
      }

      if (request.method === "POST" && url.pathname === "/v1/admin/session") {
        return await createAdminSession(request, env, cors);
      }

      if (url.pathname === "/v1/me" && request.method === "GET") {
        return await getMyProfile(request, env, cors);
      }
      if (url.pathname === "/v1/me" && request.method === "PUT") {
        return await saveMyProfile(request, env, ctx, cors);
      }

      if (request.method === "GET" && url.pathname === "/v1/rooms/active") {
        return await getActiveRoom(request, env, cors);
      }
      if (request.method === "GET" && url.pathname === "/v1/rooms/active/roster") {
        return await getPublicRoster(request, url, env, cors);
      }
      if (request.method === "GET" && url.pathname === "/v1/rooms/active/registrations/me") {
        return await isMyRegistration(request, env, cors);
      }
      if (request.method === "POST" && url.pathname === "/v1/rooms/active/registrations") {
        return await registerForActiveRoom(request, env, ctx, cors);
      }

      if (url.pathname.startsWith("/v1/admin/")) {
        const adminError = await requireAdmin(request, env, cors);
        if (adminError) return adminError;

        if (request.method === "GET" && url.pathname === "/v1/admin/room") {
          return await getAdminRoom(env, cors);
        }
        if (request.method === "PUT" && url.pathname === "/v1/admin/room") {
          return await saveAdminRoom(request, env, ctx, cors);
        }
        if (request.method === "GET" && url.pathname === "/v1/admin/roster") {
          return await getAdminRoster(url, env, cors);
        }
        if (request.method === "POST" && url.pathname === "/v1/admin/room/finish") {
          return await finishActiveRoom(env, ctx, cors);
        }
        if (request.method === "POST" && url.pathname === "/v1/admin/room/close") {
          return await closeActiveRoom(env, ctx, cors);
        }
      }

      return fail("NOT_FOUND", "La ruta solicitada no existe.", 404, cors);
    } catch (error) {
      console.error("Error interno de la API:", error);
      return fail("INTERNAL_ERROR", "Ocurrió un error interno.", 500, cors);
    }
  }
};
