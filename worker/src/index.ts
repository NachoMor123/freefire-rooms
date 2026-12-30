import { handleManualAdmin, handleManualPublic, handleManualPublicWithRoster } from "./manual";
import { notifyEarningAnnouncement, notifyProfileSaved, notifyRegistration, notifyRoomScheduled, notifyRoomState } from "./telegram";
import {
  createMercadoPagoPreference,
  getMercadoPagoPreference,
  getMercadoPagoPayment,
  getMercadoPagoCollectorId,
  searchMercadoPagoPayments,
  searchMercadoPagoPreferences,
  verifyMercadoPagoWebhookSignature,
  type MercadoPagoPayment,
  type MercadoPagoPreference
} from "./mercadopago";

interface Env {
  DB: D1Database;
  APP_ORIGIN?: string;
  ADMIN_PIN?: string;
  ADMIN_SESSION_SECRET?: string;
  PLAYER_AUTH_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_PUBLIC_CHAT_ID?: string;
  MP_ACCESS_TOKEN?: string;
  MP_WEBHOOK_SECRET?: string;
  MP_RETURN_URL?: string;
}

interface PlayerRow {
  free_fire_id: string;
  nickname: string | null;
  whatsapp: string | null;
  mp_alias: string | null;
  share_contact: number;
  auth_pin_salt?: string | null;
  auth_pin_hash?: string | null;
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

interface CommunityLinksRow {
  whatsapp_url: string;
  telegram_url: string;
  youtube_url: string;
  updated_at: string;
}

interface PaymentIntentRow {
  id: string;
  room_id: string;
  free_fire_id: string;
  seat_number: number;
  external_reference: string;
  mp_preference_id: string | null;
  mp_payment_id: string | null;
  checkout_url: string | null;
  amount_ars: number;
  status: "pending" | "approved" | "rejected" | "cancelled" | "expired" | "refunded" | "charged_back";
  mp_status: string | null;
  mp_status_detail: string | null;
  expires_at: string;
}

interface EarningAnnouncementRow {
  id: string;
  room_id: string;
  free_fire_id: string;
  nickname: string;
  seat_number: number;
  amount_ars: number;
  status: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  claimed_at: string | null;
  next_attempt_at: string;
  sent_at: string | null;
  last_error: string | null;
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
    env.APP_ORIGIN ?? "https://salas-argentina.pages.dev",
    "https://salas-argentina.pages.dev",
    "https://nachomor123.github.io",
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

async function playerPinHash(
  freeFireId: string,
  pin: string,
  salt: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const message = "salas-player-auth-v1:" + freeFireId + ":" + salt + ":" + pin;
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function createPlayerSessionToken(
  env: Env,
  freeFireId: string
): Promise<string> {
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    "INSERT INTO sa_player_sessions (session_id, free_fire_id, token_hash, created_at, last_used_at) " +
    "VALUES (?, ?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), freeFireId, tokenHash, new Date().toISOString(), new Date().toISOString()).run();
  return token;
}

async function consumeRateLimit(
  request: Request,
  env: Env,
  scope: string,
  limit: number,
  globalScope = false
): Promise<RateLimitDecision> {
  const windowSeconds = 15 * 60;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(nowSeconds / windowSeconds) * windowSeconds;
  const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
  // Store only a digest of scope + IP, never the source IP in clear text.
  const rateKey = await sha256Hex(globalScope ? scope : scope + ":" + clientIp);

  const row = await env.DB.prepare(
    "INSERT INTO sa_auth_rate_limits (rate_key, window_start, attempts) " +
    "VALUES (?, ?, 1) " +
    "ON CONFLICT(rate_key) DO UPDATE SET " +
    "attempts = CASE WHEN sa_auth_rate_limits.window_start = excluded.window_start " +
    "THEN sa_auth_rate_limits.attempts + 1 ELSE 1 END, " +
    "window_start = excluded.window_start " +
    "RETURNING attempts"
  ).bind(rateKey, windowStart).first<{ attempts: number }>();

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

function validNewPlayerSecret(value: string): boolean {
  const length = Array.from(value).length;
  return length >= 8 && length <= 64;
}

// Keep legacy six-digit accounts usable while requiring stronger secrets for new accounts.
function validPlayerLoginSecret(value: string): boolean {
  const length = Array.from(value).length;
  return (length === 6 && /^\d{6}$/.test(value)) || (length >= 8 && length <= 64);
}

function roomPhase(room: RoomRow): "published" | "playing" | "processing_payments" {
  if (room.phase === "processing_payments") return room.phase;
  return new Date(room.starts_at).getTime() <= Date.now() ? "playing" : "published";
}

function roomForClient(room: RoomRow, includeCredentials: boolean) {
  return {
    id: room.room_id,
    startAt: room.starts_at,
    // Compatibility for already-open app versions: registration began when the room was published.
    registrationOpensAt: room.created_at || room.updated_at,
    gameRoomId: includeCredentials ? room.game_room_id : "",
    gameRoomPassword: includeCredentials ? room.game_room_password : "",
    credentialsPublished: includeCredentials && Boolean(room.game_room_id && room.game_room_password),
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
  const body = await readJson(request);
  const freeFireId = validFreeFireId(body?.freeFireId);
  const pin = typeof body?.pin === "string" ? body.pin : "";

  if (!freeFireId || !validPlayerLoginSecret(pin)) {
    return fail("INVALID_PLAYER_CREDENTIALS", "Ingresá tu ID y una clave válida. Las claves nuevas tienen entre 8 y 64 caracteres.", 400, cors);
  }
  if (!env.PLAYER_AUTH_SECRET || env.PLAYER_AUTH_SECRET.length < 32) {
    return fail("PLAYER_AUTH_NOT_CONFIGURED", "El acceso de jugadores todavía no está configurado.", 503, cors);
  }

  const ipLimit = await consumeRateLimit(request, env, "player-login-ip", 30);
  const idLimit = await consumeRateLimit(request, env, "player-login-id:" + freeFireId, 5, true);
  const limited = !ipLimit.allowed ? ipLimit : !idLimit.allowed ? idLimit : null;
  if (limited) {
    const response = fail("RATE_LIMITED", "Demasiados intentos. Intentá nuevamente más tarde.", 429, cors);
    response.headers.set("Retry-After", String(limited.retryAfterSeconds));
    return response;
  }

  const player = await env.DB.prepare(
    "SELECT free_fire_id, nickname, whatsapp, mp_alias, share_contact, auth_pin_salt, auth_pin_hash " +
    "FROM sa_players WHERE free_fire_id = ? LIMIT 1"
  ).bind(freeFireId).first<PlayerRow>();

  if (!player?.nickname || !player.auth_pin_salt || !player.auth_pin_hash) {
    return fail("INVALID_PLAYER_CREDENTIALS", "El ID o la clave personal no son correctos.", 401, cors);
  }

  const expected = await playerPinHash(freeFireId, pin, player.auth_pin_salt, env.PLAYER_AUTH_SECRET);
  if (!constantTimeEqual(expected, player.auth_pin_hash)) {
    return fail("INVALID_PLAYER_CREDENTIALS", "El ID o la clave personal no son correctos.", 401, cors);
  }

  const token = await createPlayerSessionToken(env, freeFireId);
  return ok({
    token,
    freeFireId,
    profile: {
      nickname: player.nickname,
      playerId: player.free_fire_id,
      whatsapp: player.whatsapp ?? "",
      mpAlias: player.mp_alias ?? "",
      shareContact: player.share_contact === 1
    }
  }, cors, 201);
}

async function registerPlayer(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const body = await readJson(request);
  const freeFireId = validFreeFireId(body?.freeFireId);
  const nickname = typeof body?.nickname === "string" ? body.nickname : "";
  const whatsapp = typeof body?.whatsapp === "string" ? body.whatsapp.replace(/\D/g, "") : "";
  const mpAlias = typeof body?.mpAlias === "string" ? body.mpAlias.trim() : "";
  const shareContact = body?.shareContact === true;
  const pin = typeof body?.pin === "string" ? body.pin : "";

  if (!env.PLAYER_AUTH_SECRET || env.PLAYER_AUTH_SECRET.length < 32) {
    return fail("PLAYER_AUTH_NOT_CONFIGURED", "El acceso de jugadores todavía no está configurado.", 503, cors);
  }
  if (!freeFireId) return fail("INVALID_FREE_FIRE_ID", "Ingresá un ID de Free Fire válido.", 400, cors);
  if (Array.from(nickname).length < 1 || Array.from(nickname).length > 80) {
    return fail("INVALID_NICKNAME", "El nickname debe tener entre 1 y 80 caracteres.", 400, cors);
  }
  if (!/^\d{10}$/.test(whatsapp)) return fail("INVALID_WHATSAPP", "El WhatsApp debe contener exactamente 10 dígitos.", 400, cors);
  if (!mpAlias || mpAlias.length > 80) return fail("INVALID_MP_ALIAS", "Ingresá un alias de Mercado Pago válido.", 400, cors);
  if (!shareContact) return fail("CONTACT_CONSENT_REQUIRED", "Aceptá compartir tus datos con los demás inscriptos.", 400, cors);
  if (!validNewPlayerSecret(pin)) return fail("INVALID_PLAYER_PIN", "Creá una clave personal de entre 8 y 64 caracteres.", 400, cors);

  const ipLimit = await consumeRateLimit(request, env, "player-register-ip", 10);
  const idLimit = await consumeRateLimit(request, env, "player-register-id:" + freeFireId, 3, true);
  const limited = !ipLimit.allowed ? ipLimit : !idLimit.allowed ? idLimit : null;
  if (limited) {
    const response = fail("RATE_LIMITED", "Demasiados intentos de registro. Intentá nuevamente más tarde.", 429, cors);
    response.headers.set("Retry-After", String(limited.retryAfterSeconds));
    return response;
  }

  const salt = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const pinHash = await playerPinHash(freeFireId, pin, salt, env.PLAYER_AUTH_SECRET);
  const now = new Date().toISOString();
  const saved = await env.DB.prepare(
    "INSERT INTO sa_players (free_fire_id, nickname, whatsapp, mp_alias, share_contact, auth_pin_salt, auth_pin_hash, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?) " +
    "ON CONFLICT(free_fire_id) DO UPDATE SET nickname = excluded.nickname, whatsapp = excluded.whatsapp, " +
    "mp_alias = excluded.mp_alias, share_contact = 1, auth_pin_salt = excluded.auth_pin_salt, " +
    "auth_pin_hash = excluded.auth_pin_hash, updated_at = excluded.updated_at " +
    "WHERE sa_players.nickname IS NULL AND sa_players.auth_pin_hash IS NULL"
  ).bind(freeFireId, nickname, whatsapp, mpAlias, salt, pinHash, now, now).run();

  if (Number(saved.meta.changes ?? 0) !== 1) {
    return fail("PLAYER_ALREADY_REGISTERED", "Ese ID ya tiene una cuenta. Ingresá con tu clave personal; no vuelvas a registrarlo.", 409, cors);
  }

  const token = await createPlayerSessionToken(env, freeFireId);
  ctx.waitUntil(notifyProfileSaved(env, {
    freeFireId, nickname, whatsapp, mpAlias, updated: false
  }).catch(error => console.error("No se pudo enviar la notificación de perfil a Telegram:", error)));

  return ok({
    token,
    profile: { nickname, playerId: freeFireId, whatsapp, mpAlias, shareContact: true }
  }, cors, 201);
}

async function playerIdFromRequest(request: Request, env: Env): Promise<string | null> {
  const token = bearerToken(request);
  if (!token || token.length > 256) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT free_fire_id FROM sa_player_sessions WHERE token_hash = ? LIMIT 1"
  ).bind(tokenHash).first<{ free_fire_id: string }>();

  if (!row) return null;

  const now = new Date();
  // last_used_at is maintenance metadata, not a sliding expiry; write at most hourly.
  const lastUsedBefore = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "UPDATE sa_player_sessions SET last_used_at = ? WHERE token_hash = ? " +
    "AND (last_used_at IS NULL OR last_used_at < ?)"
  ).bind(now.toISOString(), tokenHash, lastUsedBefore).run();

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
  const pin = typeof body?.pin === "string" ? body.pin : "";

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
    "SELECT free_fire_id, auth_pin_hash FROM sa_players WHERE free_fire_id = ? AND nickname IS NOT NULL LIMIT 1"
  ).bind(playerId).first<{ free_fire_id: string; auth_pin_hash: string | null }>();

  let pinSalt: string | null = null;
  let pinHash: string | null = null;
  if (!previous?.auth_pin_hash) {
    if (!env.PLAYER_AUTH_SECRET || env.PLAYER_AUTH_SECRET.length < 32) {
      return fail("PLAYER_AUTH_NOT_CONFIGURED", "El acceso seguro de jugadores todavía no está configurado.", 503, cors);
    }
    if (!validNewPlayerSecret(pin)) {
      return fail("PLAYER_PIN_SETUP_REQUIRED", "Creá una clave personal de entre 8 y 64 caracteres para proteger tu cuenta.", 400, cors);
    }
    pinSalt = base64Url(crypto.getRandomValues(new Uint8Array(16)));
    pinHash = await playerPinHash(playerId, pin, pinSalt, env.PLAYER_AUTH_SECRET);
  }

  const updatedAt = new Date().toISOString();
  let saved;
  if (pinHash && pinSalt) {
    // Upgrade a legacy authenticated session exactly once; concurrent attempts cannot replace the first PIN.
    saved = await env.DB.prepare(
      "UPDATE sa_players SET nickname = ?, whatsapp = ?, mp_alias = ?, share_contact = ?, auth_pin_salt = ?, auth_pin_hash = ?, updated_at = ? " +
      "WHERE free_fire_id = ? AND auth_pin_hash IS NULL"
    ).bind(
      nickname,
      whatsapp,
      mpAlias,
      shareContact ? 1 : 0,
      pinSalt,
      pinHash,
      updatedAt,
      playerId
    ).run();

    if (Number(saved.meta.changes ?? 0) !== 1) {
      return fail("PLAYER_PIN_ALREADY_SET", "La clave de esta cuenta ya fue configurada. Ingresá con tu ID y tu clave personal.", 409, cors);
    }
  } else {
    saved = await env.DB.prepare(
      "UPDATE sa_players SET nickname = ?, whatsapp = ?, mp_alias = ?, share_contact = ?, updated_at = ? " +
      "WHERE free_fire_id = ?"
    ).bind(
      nickname,
      whatsapp,
      mpAlias,
      shareContact ? 1 : 0,
      updatedAt,
      playerId
    ).run();
  }

  // Invalidate other devices' cached roster pages when a reserved player's public profile changes.
  await env.DB.prepare(
    "UPDATE sa_active_room SET updated_at = ? WHERE slot = 1 " +
    "AND EXISTS (SELECT 1 FROM sa_room_registrations r " +
    "WHERE r.room_id = sa_active_room.room_id AND r.free_fire_id = ?)"
  ).bind(updatedAt, playerId).run();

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
    includeCredentials = Boolean(registration) && room.phase !== "processing_payments";
  }

  return ok({
    ...roomForClient(room, includeCredentials),
    registeredCount: Number(room.registration_count ?? 0)
  }, cors);
}

async function getActiveRoomSnapshot(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at, " +
    "(SELECT COUNT(*) FROM sa_room_registrations r WHERE r.room_id = sa_active_room.room_id) AS registration_count " +
    "FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<RoomRow>();

  if (!room) {
    return ok({
      room: null,
      profile: null,
      isRegistered: false,
      roster: { items: [], total: 0, nextCursor: null }
    }, cors);
  }

  const playerId = await playerIdFromRequest(request, env);
  let profile: {
    nickname: string;
    playerId: string;
    whatsapp: string;
    mpAlias: string;
    shareContact: boolean;
  } | null = null;
  let isRegistered = false;
  let roster = { items: [] as Array<Record<string, unknown>>, total: 0, nextCursor: null as string | null };

  if (playerId) {
    const player = await env.DB.prepare(
      "SELECT free_fire_id, nickname, whatsapp, mp_alias, share_contact " +
      "FROM sa_players WHERE free_fire_id = ? LIMIT 1"
    ).bind(playerId).first<PlayerRow>();

    if (player?.nickname) {
      profile = {
        nickname: player.nickname,
        playerId: player.free_fire_id,
        whatsapp: player.whatsapp ?? "",
        mpAlias: player.mp_alias ?? "",
        shareContact: player.share_contact === 1
      };
    }

    const registration = await env.DB.prepare(
      "SELECT id FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
    ).bind(room.room_id, playerId).first<{ id: string }>();
    isRegistered = Boolean(registration);

    if (isRegistered) {
      const limit = DEFAULT_PAGE_SIZE;
      const result = await env.DB.prepare(
        "SELECT p.nickname, p.free_fire_id, " +
        "CASE WHEN p.share_contact = 1 THEN p.whatsapp ELSE NULL END AS whatsapp, " +
        "r.registered_at, r.seat_number " +
        "FROM sa_room_registrations r JOIN sa_players p ON p.free_fire_id = r.free_fire_id " +
        "WHERE r.room_id = ? ORDER BY r.seat_number LIMIT ? OFFSET 0"
      ).bind(room.room_id, limit).all<RegistrationRow>();
      const items = (result.results ?? []).map(row => ({
        nickname: row.nickname ?? "",
        playerId: row.free_fire_id,
        whatsapp: row.whatsapp,
        seatNumber: row.seat_number
      }));
      const total = Number(room.registration_count ?? 0);
      roster = {
        items,
        total,
        nextCursor: items.length < total ? String(items.length) : null
      };
    }
  }

  return ok({
    room: {
      ...roomForClient(room, isRegistered && room.phase !== "processing_payments"),
      registeredCount: Number(room.registration_count ?? 0)
    },
    profile,
    isRegistered,
    roster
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
    "WHERE r.room_id = ? ORDER BY r.seat_number LIMIT ? OFFSET ?"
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

async function getPaymentIntent(
  env: Env,
  paymentIntentId: string
): Promise<PaymentIntentRow | null> {
  return env.DB.prepare(
    "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, checkout_url, " +
    "amount_ars, status, mp_status, mp_status_detail, expires_at " +
    "FROM sa_payment_intents WHERE id = ? LIMIT 1"
  ).bind(paymentIntentId).first<PaymentIntentRow>();
}

async function confirmApprovedPayment(
  env: Env,
  intent: PaymentIntentRow,
  payment: MercadoPagoPayment,
  ctx: ExecutionContext
): Promise<void> {
  const paidAmount = Number(payment.transaction_amount);
  if (
    String(payment.id ?? "") === "" ||
    payment.external_reference !== intent.external_reference ||
    payment.currency_id !== "ARS" ||
    paidAmount !== intent.amount_ars ||
    payment.status !== "approved" ||
    payment.status_detail !== "accredited" ||
    (intent.mp_preference_id && payment.preference_id && payment.preference_id !== intent.mp_preference_id)
  ) {
    console.error("Mercado Pago payment does not match its reserved payment intent.", {
      paymentIntentId: intent.id,
      paymentId: payment.id,
      currency: payment.currency_id,
      amount: payment.transaction_amount,
      status: payment.status,
      statusDetail: payment.status_detail
    });
    return;
  }

  const now = new Date().toISOString();
  const results = await env.DB.batch([
    env.DB.prepare(
      "UPDATE sa_payment_intents SET status = 'approved', mp_preference_id = COALESCE(mp_preference_id, ?), " +
      "mp_payment_id = ?, mp_status = ?, mp_status_detail = ?, " +
      "confirmed_at = COALESCE(confirmed_at, ?), updated_at = ? " +
      "WHERE id = ? AND status IN ('pending', 'approved') " +
      "AND EXISTS (SELECT 1 FROM sa_active_room WHERE slot = 1 AND room_id = sa_payment_intents.room_id)"
    ).bind(payment.preference_id ?? intent.mp_preference_id, String(payment.id), payment.status, payment.status_detail, now, now, intent.id),
    env.DB.prepare(
      "INSERT INTO sa_room_registrations (id, room_id, free_fire_id, seat_number) " +
      "SELECT ?, p.room_id, p.free_fire_id, p.seat_number " +
      "FROM sa_payment_intents p " +
      "WHERE p.id = ? AND p.status = 'approved' " +
      "AND EXISTS (SELECT 1 FROM sa_active_room r WHERE r.slot = 1 AND r.room_id = p.room_id) " +
      "ON CONFLICT(room_id, free_fire_id) DO NOTHING"
    ).bind(crypto.randomUUID(), intent.id)
  ]);

  if (Number(results[1]?.meta.changes ?? 0) !== 1) return;

  const player = await env.DB.prepare(
    "SELECT p.nickname FROM sa_players p " +
    "JOIN sa_payment_intents i ON i.free_fire_id = p.free_fire_id WHERE i.id = ? LIMIT 1"
  ).bind(intent.id).first<{ nickname: string | null }>();
  const count = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM sa_room_registrations WHERE room_id = ?"
  ).bind(intent.room_id).first<{ total: number }>();
  ctx.waitUntil(notifyRegistration(env, {
    seatNumber: intent.seat_number,
    registeredCount: Number(count?.total ?? 0),
    freeFireId: intent.free_fire_id,
    nickname: player?.nickname ?? intent.free_fire_id
  }).catch(error => console.error("No se pudo notificar el pago confirmado a Telegram:", error)));
}

async function applyMercadoPagoPayment(
  env: Env,
  intent: PaymentIntentRow,
  payment: MercadoPagoPayment,
  ctx: ExecutionContext
): Promise<void> {
  if (payment.external_reference !== intent.external_reference) {
    console.error("Mercado Pago payment external_reference mismatch.", intent.id, payment.id);
    return;
  }
  if (intent.mp_preference_id && payment.preference_id && intent.mp_preference_id !== payment.preference_id) {
    console.error("Mercado Pago payment preference mismatch.", intent.id, payment.id);
    return;
  }

  if (payment.status === "approved" && payment.status_detail === "accredited") {
    await confirmApprovedPayment(env, intent, payment, ctx);
    return;
  }

  // A rejected/cancelled attempt does not necessarily close the preference:
  // Checkout Pro can let the buyer retry another available payment method.
  // Keep the seat reserved until the preference expires and all attempts are terminal.
  let localStatus: PaymentIntentRow["status"] | null = null;
  if (payment.status === "refunded") localStatus = "refunded";
  else if (payment.status === "charged_back") localStatus = "charged_back";

  await env.DB.prepare(
    "UPDATE sa_payment_intents SET mp_preference_id = COALESCE(mp_preference_id, ?), " +
    "mp_payment_id = CASE WHEN status = 'approved' AND ? IS NULL THEN mp_payment_id ELSE ? END, " +
    "mp_status = CASE WHEN status = 'approved' AND ? IS NULL THEN mp_status ELSE ? END, " +
    "mp_status_detail = CASE WHEN status = 'approved' AND ? IS NULL THEN mp_status_detail ELSE ? END, " +
    "status = CASE WHEN status = 'approved' THEN COALESCE(?, status) ELSE COALESCE(?, status) END, updated_at = ? " +
    "WHERE id = ? AND status IN ('pending', 'approved')"
  ).bind(
    payment.preference_id ?? intent.mp_preference_id,
    localStatus,
    payment.id === undefined ? intent.mp_payment_id : String(payment.id),
    localStatus,
    payment.status ?? null,
    localStatus,
    payment.status_detail ?? null,
    localStatus,
    localStatus,
    new Date().toISOString(),
    intent.id
  ).run();
}

function chooseRelevantPayment(payments: MercadoPagoPayment[]): MercadoPagoPayment | null {
  const matching = payments.filter(payment => payment.external_reference);
  if (!matching.length) return null;
  const priority = (payment: MercadoPagoPayment): number => {
    if (payment.status === "approved") return 4;
    if (payment.status === "pending" || payment.status === "in_process" || payment.status === "authorized") return 3;
    if (payment.status === "rejected" || payment.status === "cancelled") return 2;
    return 1;
  };
  return matching.sort((left, right) => {
    const priorityDifference = priority(right) - priority(left);
    if (priorityDifference !== 0) return priorityDifference;
    const leftDate = Date.parse(String(left.date_created ?? "")) || 0;
    const rightDate = Date.parse(String(right.date_created ?? "")) || 0;
    return rightDate - leftDate;
  })[0] ?? null;
}

async function syncPaymentIntentWithMercadoPago(
  env: Env,
  intent: PaymentIntentRow,
  ctx: ExecutionContext
): Promise<PaymentIntentRow | null> {
  // Search every attempt for this preference so a declined card followed by
  // a successful wallet/card retry cannot leave the seat unconfirmed.
  const collectorId = await getMercadoPagoCollectorId(env);
  const payments = await searchMercadoPagoPayments(env, intent.external_reference, collectorId);
  let payment = chooseRelevantPayment(payments);
  if (!payment && intent.mp_payment_id) {
    payment = await getMercadoPagoPayment(env, intent.mp_payment_id);
    if (payment) payments.push(payment);
  }

  if (payment) {
    await applyMercadoPagoPayment(env, intent, payment, ctx);
    const refreshed = await getPaymentIntent(env, intent.id);
    if (refreshed?.status !== "pending" || new Date(intent.expires_at).getTime() > Date.now()) {
      return refreshed;
    }

    const hasPendingAttempt = payments.some(item =>
      item.status === "pending" ||
      item.status === "in_process" ||
      item.status === "authorized" ||
      item.status === "approved" ||
      item.status === "in_mediation"
    );
    if (hasPendingAttempt) return refreshed;

    const hasRejectedAttempt = payments.some(item =>
      item.status === "rejected" || item.status === "cancelled"
    );
    await env.DB.prepare(
      "UPDATE sa_payment_intents SET status = ?, updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(hasRejectedAttempt ? "rejected" : "expired", new Date().toISOString(), intent.id).run();
    return getPaymentIntent(env, intent.id);
  }

  if (new Date(intent.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare(
      "UPDATE sa_payment_intents SET status = 'expired', mp_status = COALESCE(mp_status, 'no_payment_found'), " +
      "updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(new Date().toISOString(), intent.id).run();
    return getPaymentIntent(env, intent.id);
  }

  return intent;
}

async function reconcileExpiredPaymentIntents(
  env: Env,
  ctx: ExecutionContext
): Promise<void> {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  // Retry failed or still-pending checks at most once every five minutes.
  const retryBefore = new Date(nowDate.getTime() - 5 * 60 * 1000).toISOString();
  const result = await env.DB.prepare(
    "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, checkout_url, " +
    "amount_ars, status, mp_status, mp_status_detail, expires_at " +
    "FROM sa_payment_intents WHERE status = 'pending' AND expires_at <= ? AND updated_at <= ? " +
    "ORDER BY expires_at ASC LIMIT 20"
  ).bind(now, retryBefore).all<PaymentIntentRow>();

  for (const intent of result.results ?? []) {
    try {
      // Search by our unguessable external reference before releasing any expired seat.
      // A payment that was initiated with an offline method may still be pending here.
      await syncPaymentIntentWithMercadoPago(env, intent, ctx);
    } catch (error) {
      // Keep the seat reserved when Mercado Pago cannot be checked; never release a possibly paid seat.
      console.error("No se pudo reconciliar un pago vencido:", intent.id, error);
      // Prevent a failing Mercado Pago API from being queried on every cron tick.
      await env.DB.prepare(
        "UPDATE sa_payment_intents SET updated_at = ? WHERE id = ? AND status = 'pending'"
      ).bind(new Date().toISOString(), intent.id).run().catch(updateError => {
        console.error("No se pudo programar el reintento del pago:", intent.id, updateError);
      });
    }
  }
}

async function recoverMercadoPagoPreference(
  env: Env,
  externalReference: string
): Promise<MercadoPagoPreference | null> {
  const preferences = await searchMercadoPagoPreferences(env, externalReference);
  const candidate = preferences.find(item => item.external_reference === externalReference && item.id);
  if (!candidate?.id) return null;

  const detail = await getMercadoPagoPreference(env, candidate.id);
  if (
    detail.external_reference !== externalReference ||
    detail.preference_expired === true ||
    !detail.init_point
  ) {
    return null;
  }
  return detail;
}

async function createOrRecoverCheckout(
  env: Env,
  intent: PaymentIntentRow,
  returnBaseUrl: string
): Promise<{ preferenceId: string; checkoutUrl: string }> {
  // Recover a preference if the API created it but the request timed out before D1 was updated.
  const recovered = await recoverMercadoPagoPreference(env, intent.external_reference);
  const preference = recovered ?? await createMercadoPagoPreference(env, {
    paymentIntentId: intent.id,
    externalReference: intent.external_reference,
    returnBaseUrl,
    expiresAt: intent.expires_at
  });

  if (!preference.id || !preference.init_point) {
    throw new Error("MERCADOPAGO_INVALID_PREFERENCE_RESPONSE");
  }
  return { preferenceId: preference.id, checkoutUrl: preference.init_point };
}

async function createPaymentCheckout(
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
    return fail("PROFILE_INCOMPLETE", "Completá y guardá todos los datos antes de pagar.", 400, cors);
  }

  // Expired holds are reconciled by the once-per-minute scheduled task, not
  // by every checkout request. This keeps a rush of players from fanning out
  // into dozens of Mercado Pago API calls per request.
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; starts_at: string; phase: string }>();

  if (!room || room.phase !== "published" || new Date(room.starts_at).getTime() <= Date.now()) {
    return fail("ROOM_NOT_OPEN", "No hay una sala disponible para inscribirse.", 409, cors);
  }

  const registered = await env.DB.prepare(
    "SELECT seat_number FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
  ).bind(room.room_id, playerId).first<{ seat_number: number }>();
  if (registered) {
    return ok({ alreadyRegistered: true, seatNumber: registered.seat_number }, cors);
  }

  const existingPending = await env.DB.prepare(
    "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, checkout_url, " +
    "amount_ars, status, mp_status, mp_status_detail, expires_at " +
    "FROM sa_payment_intents WHERE room_id = ? AND free_fire_id = ? AND status = 'pending' LIMIT 1"
  ).bind(room.room_id, playerId).first<PaymentIntentRow>();

  if (existingPending) {
    const refreshed = (await syncPaymentIntentWithMercadoPago(env, existingPending, ctx)) ?? existingPending;

    if (refreshed.status === "approved") {
      return ok({ alreadyRegistered: true, seatNumber: refreshed.seat_number }, cors);
    }
    if (refreshed.status === "pending") {
      if (new Date(refreshed.expires_at).getTime() <= Date.now()) {
        return fail("PAYMENT_STILL_PENDING", "Mercado Pago todavía no confirmó el intento anterior. Tu lugar sigue reservado mientras verificamos el estado. No inicies otro pago; volvé a consultar en unos minutos.", 409, cors);
      }
      if (refreshed.checkout_url) {
        return ok({
          paymentId: refreshed.id,
          checkoutUrl: refreshed.checkout_url,
          seatNumber: refreshed.seat_number,
          amountArs: refreshed.amount_ars,
          expiresAt: refreshed.expires_at,
          reused: true
        }, cors);
      }

      try {
        const recovered = await recoverMercadoPagoPreference(env, refreshed.external_reference);
        if (!recovered && (
        refreshed.mp_status === "preference_creation_unconfirmed" ||
        refreshed.mp_status === "preference_creating"
      )) {
        return fail(
          "PAYMENT_IN_PROGRESS",
          "Ya estamos preparando o verificando tu checkout. No vuelvas a iniciar otro pago; esperá unos segundos y volvé a intentar.",
          409,
          cors
        );
      }
        const checkout = recovered
          ? { preferenceId: recovered.id!, checkoutUrl: recovered.init_point! }
          : await createOrRecoverCheckout(env, refreshed, env.MP_RETURN_URL ?? "https://salas-argentina.pages.dev/");
        await env.DB.prepare(
          "UPDATE sa_payment_intents SET mp_preference_id = ?, checkout_url = ?, mp_status = 'preference_created', " +
          "updated_at = ? WHERE id = ? AND status = 'pending'"
        ).bind(checkout.preferenceId, checkout.checkoutUrl, new Date().toISOString(), refreshed.id).run();
        return ok({
          paymentId: refreshed.id,
          checkoutUrl: checkout.checkoutUrl,
          seatNumber: refreshed.seat_number,
          amountArs: refreshed.amount_ars,
          expiresAt: refreshed.expires_at,
          reused: true
        }, cors);
      } catch (error) {
        console.error("No se pudo recuperar el checkout de Mercado Pago:", refreshed.id, error);
        return fail("MERCADOPAGO_CREATE_UNCONFIRMED", "No pudimos confirmar el enlace de Mercado Pago. Tu lugar sigue reservado temporalmente mientras verificamos si el checkout se creó. No hagas otro pago por fuera de este intento; volvé a intentar en unos minutos.", 502, cors);
      }
    }
  }

  const paymentIntentId = crypto.randomUUID();
  const externalReference = "SA_" + paymentIntentId.replace(/-/g, "");
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const expiresAt = new Date(nowDate.getTime() + 20 * 60 * 1000).toISOString();

  let reserved: Pick<PaymentIntentRow, "id" | "room_id" | "free_fire_id" | "seat_number" | "external_reference" | "amount_ars" | "status" | "expires_at"> | null = null;
  try {
    reserved = await env.DB.prepare(
      "WITH RECURSIVE seat_candidates(seat_number) AS (" +
        "SELECT 1 UNION ALL SELECT seat_number + 1 FROM seat_candidates WHERE seat_number < 48" +
      ") " +
      "INSERT INTO sa_payment_intents " +
        "(id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, mp_status, expires_at, created_at, updated_at) " +
      "SELECT ?, r.room_id, ?, s.seat_number, ?, 1400, 'pending', 'preference_creating', ?, ?, ? " +
      "FROM sa_active_room r JOIN seat_candidates s " +
      "WHERE r.slot = 1 AND r.room_id = ? AND r.phase = 'published' " +
        "AND r.starts_at > ? " +
        "AND NOT EXISTS (SELECT 1 FROM sa_room_registrations x WHERE x.room_id = r.room_id AND x.seat_number = s.seat_number) " +
        "AND NOT EXISTS (SELECT 1 FROM sa_payment_intents p WHERE p.room_id = r.room_id AND p.seat_number = s.seat_number AND p.status = 'pending') " +
        "AND NOT EXISTS (SELECT 1 FROM sa_room_registrations existing WHERE existing.room_id = r.room_id AND existing.free_fire_id = ?) " +
      "ORDER BY s.seat_number LIMIT 1 " +
      "RETURNING id, room_id, free_fire_id, seat_number, external_reference, amount_ars, status, expires_at"
    ).bind(paymentIntentId, playerId, externalReference, expiresAt, now, now, room.room_id, now, playerId)
      .first<Pick<PaymentIntentRow, "id" | "room_id" | "free_fire_id" | "seat_number" | "external_reference" | "amount_ars" | "status" | "expires_at">>();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes("UNIQUE constraint failed")) throw error;
    const samePlayerPending = await env.DB.prepare(
      "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, " +
      "checkout_url, amount_ars, status, mp_status, mp_status_detail, expires_at " +
      "FROM sa_payment_intents WHERE room_id = ? AND free_fire_id = ? AND status = 'pending' LIMIT 1"
    ).bind(room.room_id, playerId).first<PaymentIntentRow>();
    if (samePlayerPending?.checkout_url) {
      return ok({
        paymentId: samePlayerPending.id,
        checkoutUrl: samePlayerPending.checkout_url,
        seatNumber: samePlayerPending.seat_number,
        amountArs: samePlayerPending.amount_ars,
        expiresAt: samePlayerPending.expires_at,
        reused: true
      }, cors);
    }
    return fail("PAYMENT_IN_PROGRESS", "Estamos preparando tu enlace de pago o reservando el lugar. Esperá unos segundos y volvé a intentarlo.", 409, cors);
  }

  if (!reserved) {
    // A payment may have been confirmed between the initial registration check and this atomic reservation.
    const registrationAfterRace = await env.DB.prepare(
      "SELECT seat_number FROM sa_room_registrations WHERE room_id = ? AND free_fire_id = ? LIMIT 1"
    ).bind(room.room_id, playerId).first<{ seat_number: number }>();
    if (registrationAfterRace) {
      return ok({ alreadyRegistered: true, seatNumber: registrationAfterRace.seat_number }, cors);
    }
    return fail("ROOM_FULL", "La sala ya no tiene lugares disponibles o ya comenzó.", 409, cors);
  }

  try {
    const checkout = await createOrRecoverCheckout(env, {
      id: paymentIntentId,
      room_id: room.room_id,
      free_fire_id: playerId,
      seat_number: reserved.seat_number,
      external_reference: externalReference,
      mp_preference_id: null,
      mp_payment_id: null,
      checkout_url: null,
      amount_ars: 1400,
      status: "pending",
      mp_status: null,
      mp_status_detail: null,
      expires_at: expiresAt
    }, env.MP_RETURN_URL ?? "https://salas-argentina.pages.dev/");

    await env.DB.prepare(
      "UPDATE sa_payment_intents SET mp_preference_id = ?, checkout_url = ?, mp_status = 'preference_created', " +
      "updated_at = ? WHERE id = ? AND status = 'pending'"
    ).bind(checkout.preferenceId, checkout.checkoutUrl, new Date().toISOString(), paymentIntentId).run();

    return ok({
      paymentId: paymentIntentId,
      checkoutUrl: checkout.checkoutUrl,
      seatNumber: reserved.seat_number,
      amountArs: 1400,
      expiresAt
    }, cors, 201);
  } catch (error) {
    console.error("No se pudo crear o recuperar la preferencia de Mercado Pago:", paymentIntentId, error);
    // Keep the hold: the preference may have been created even if the network response was lost.
    await env.DB.prepare(
      "UPDATE sa_payment_intents SET mp_status = 'preference_creation_unconfirmed', updated_at = ? " +
      "WHERE id = ? AND status = 'pending'"
    ).bind(new Date().toISOString(), paymentIntentId).run();
    return fail("MERCADOPAGO_CREATE_UNCONFIRMED", "No pudimos confirmar el enlace de Mercado Pago. Tu lugar sigue reservado temporalmente mientras verificamos si el checkout se creó. No hagas otro pago por fuera de este intento; volvé a intentar en unos minutos.", 502, cors);
  }
}

async function getPaymentStatus(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const playerId = await requirePlayer(request, env, cors);
  if (playerId instanceof Response) return playerId;

  const prefix = "/v1/rooms/active/payments/";
  const paymentIntentId = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!/^[0-9a-f-]{36}$/i.test(paymentIntentId)) {
    return fail("INVALID_PAYMENT_ID", "El identificador del pago no es válido.", 400, cors);
  }

  let intent = await env.DB.prepare(
    "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, checkout_url, " +
    "amount_ars, status, mp_status, mp_status_detail, expires_at " +
    "FROM sa_payment_intents WHERE id = ? AND free_fire_id = ? LIMIT 1"
  ).bind(paymentIntentId, playerId).first<PaymentIntentRow>();

  if (!intent) return fail("PAYMENT_NOT_FOUND", "No encontramos ese intento de pago.", 404, cors);

  if (intent.status === "pending") {
    try {
      intent = await syncPaymentIntentWithMercadoPago(env, intent, ctx);
    } catch (error) {
      console.error("No se pudo consultar el estado del pago:", paymentIntentId, error);
    }
  }

  return ok({
    paymentId: intent?.id,
    status: intent?.status,
    seatNumber: intent?.seat_number,
    amountArs: intent?.amount_ars,
    expiresAt: intent?.expires_at
  }, cors);
}

async function handleMercadoPagoWebhook(
  request: Request,
  url: URL,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  if (!env.MP_WEBHOOK_SECRET) {
    return fail("WEBHOOK_NOT_CONFIGURED", "La firma de Mercado Pago todavía no está configurada.", 503, cors);
  }

  const body = await readJson(request);
  const dataId = url.searchParams.get("data.id") ??
    (typeof body?.data === "object" && body.data !== null && "id" in body.data
      ? String((body.data as { id: unknown }).id)
      : null);
  const eventType = url.searchParams.get("type") ?? (typeof body?.type === "string" ? body.type : "");
  if (eventType && eventType !== "payment") return ok({ received: true, ignored: true }, cors);
  if (!dataId) return fail("INVALID_WEBHOOK", "Falta el identificador del pago.", 400, cors);

  const validSignature = await verifyMercadoPagoWebhookSignature(
    request.headers.get("x-signature"),
    request.headers.get("x-request-id"),
    dataId,
    env.MP_WEBHOOK_SECRET
  );
  if (!validSignature) return fail("INVALID_WEBHOOK_SIGNATURE", "La firma de Mercado Pago no es válida.", 401, cors);

  const payment = await getMercadoPagoPayment(env, dataId);
  if (!payment.id || !payment.external_reference) return ok({ received: true, ignored: true }, cors);

  const intent = await env.DB.prepare(
    "SELECT id, room_id, free_fire_id, seat_number, external_reference, mp_preference_id, mp_payment_id, checkout_url, " +
    "amount_ars, status, mp_status, mp_status_detail, expires_at " +
    "FROM sa_payment_intents WHERE external_reference = ? LIMIT 1"
  ).bind(payment.external_reference).first<PaymentIntentRow>();

  if (!intent) return ok({ received: true, ignored: true }, cors);
  await applyMercadoPagoPayment(env, intent, payment, ctx);
  return ok({ received: true }, cors);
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

function normalizeCommunityLink(value: unknown, kind: "whatsapp" | "telegram" | "youtube"): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return "";
  if (raw.length > 300) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const allowed = kind === "whatsapp"
      ? host === "wa.me" || host === "whatsapp.com" || host.endsWith(".whatsapp.com")
      : kind === "telegram"
        ? host === "t.me" || host === "telegram.me" || host === "telegram.org" || host.endsWith(".telegram.org")
        : host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com");
    return allowed ? url.href : null;
  } catch {
    return null;
  }
}

async function getCommunityLinks(env: Env, cors: Headers): Promise<Response> {
  const row = await env.DB.prepare(
    "SELECT whatsapp_url, telegram_url, youtube_url, updated_at FROM sa_public_links WHERE slot = 1 LIMIT 1"
  ).first<CommunityLinksRow>();
  return ok({
    whatsappUrl: row?.whatsapp_url ?? "",
    telegramUrl: row?.telegram_url ?? "",
    youtubeUrl: row?.youtube_url ?? "",
    updatedAt: row?.updated_at ?? null
  }, cors);
}

async function saveCommunityLinks(request: Request, env: Env, cors: Headers): Promise<Response> {
  const body = await readJson(request);
  const whatsappUrl = normalizeCommunityLink(body?.whatsappUrl, "whatsapp");
  const telegramUrl = normalizeCommunityLink(body?.telegramUrl, "telegram");
  const youtubeUrl = normalizeCommunityLink(body?.youtubeUrl, "youtube");
  if (whatsappUrl === null || telegramUrl === null || youtubeUrl === null) {
    return fail(
      "INVALID_COMMUNITY_LINKS",
      "Usá enlaces HTTPS válidos de WhatsApp, Telegram y YouTube. Cada enlace debe pertenecer a su plataforma.",
      400,
      cors
    );
  }
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO sa_public_links (slot, whatsapp_url, telegram_url, youtube_url, updated_at) " +
    "VALUES (1, ?, ?, ?, ?) " +
    "ON CONFLICT(slot) DO UPDATE SET whatsapp_url = excluded.whatsapp_url, " +
    "telegram_url = excluded.telegram_url, youtube_url = excluded.youtube_url, updated_at = excluded.updated_at"
  ).bind(whatsappUrl, telegramUrl, youtubeUrl, now).run();
  return getCommunityLinks(env, cors);
}

async function getAdminRoom(env: Env, cors: Headers): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at " +
    "FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<RoomRow>();

  return ok(room ? roomForClient(room, true) : null, cors);
}

async function getAdminSnapshot(env: Env, cors: Headers): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at, " +
    "(SELECT COUNT(*) FROM sa_room_registrations r WHERE r.room_id = sa_active_room.room_id) AS registration_count " +
    "FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<RoomRow>();

  if (!room) {
    return ok({ room: null, roster: { items: [], total: 0, nextCursor: null } }, cors);
  }

  const result = await env.DB.prepare(
    "SELECT p.nickname, p.free_fire_id, " +
    "CASE WHEN p.share_contact = 1 THEN p.whatsapp ELSE NULL END AS whatsapp, " +
    "p.mp_alias, r.registered_at, r.seat_number " +
    "FROM sa_room_registrations r JOIN sa_players p ON p.free_fire_id = r.free_fire_id " +
    "WHERE r.room_id = ? ORDER BY r.seat_number LIMIT ? OFFSET 0"
  ).bind(room.room_id, DEFAULT_PAGE_SIZE).all<RegistrationRow>();
  const items = (result.results ?? []).map(row => ({
    nickname: row.nickname ?? "",
    playerId: row.free_fire_id,
    whatsapp: row.whatsapp,
    mpAlias: row.mp_alias ?? "",
    seatNumber: row.seat_number
  }));
  const total = Number(room.registration_count ?? 0);

  return ok({
    room: { ...roomForClient(room, true), registeredCount: total },
    roster: { items, total, nextCursor: items.length < total ? String(items.length) : null }
  }, cors);
}

async function saveAdminRoom(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const body = await readJson(request);
  const startAt = typeof body?.startAt === "string" ? body.startAt : "";
  const youtubeLiveUrl = typeof body?.youtubeLiveUrl === "string" ? body.youtubeLiveUrl.trim() : "";
  const youtubeVideoId = youtubeLiveUrl ? parseYoutubeVideoId(youtubeLiveUrl) : null;
  if (youtubeLiveUrl && !youtubeVideoId) {
    return fail("INVALID_YOUTUBE_URL", "Pegá un enlace válido de YouTube para el directo.", 400, cors);
  }

  const parsedStartAt = new Date(startAt);
  if (!startAt || !Number.isFinite(parsedStartAt.getTime()) || parsedStartAt.getTime() <= Date.now()) {
    return fail("INVALID_ROOM", "Ingresá una fecha y hora futuras para programar la sala.", 400, cors);
  }
  const normalizedStartAt = parsedStartAt.toISOString();

  const existing = await env.DB.prepare(
    "SELECT room_id, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; phase: string }>();
  const creating = !existing;
  let shouldNotifySchedule = creating;

  if (existing) {
    const fullRoom = await env.DB.prepare(
      "SELECT room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase, created_at, updated_at " +
      "FROM sa_active_room WHERE slot = 1 LIMIT 1"
    ).first<RoomRow>();

    if (fullRoom && roomPhase(fullRoom) !== "published") {
      return fail("ROOM_LOCKED", "La sala ya comenzó y no se puede editar.", 409, cors);
    }

    const scheduleChanged = Boolean(fullRoom) && (
      new Date(fullRoom!.starts_at).getTime() !== parsedStartAt.getTime()
    );
    if (scheduleChanged && fullRoom) {
      const activity = await env.DB.prepare(
        "SELECT " +
        "(SELECT COUNT(*) FROM sa_room_registrations WHERE room_id = ?) + " +
        "(SELECT COUNT(*) FROM sa_payment_intents WHERE room_id = ? AND status IN ('pending', 'approved')) AS total"
      ).bind(fullRoom.room_id, fullRoom.room_id).first<{ total: number }>();
      if (Number(activity?.total ?? 0) > 0) {
        return fail(
          "ROOM_SCHEDULE_LOCKED",
          "No podés cambiar la fecha u hora de inicio después de que haya pagos iniciados o inscripciones confirmadas.",
          409,
          cors
        );
      }
      shouldNotifySchedule = true;
    }

    const now = new Date().toISOString();
    // If the event date/time changes, old Free Fire credentials no longer belong
    // to that scheduled event. Clear them only for a real schedule change; preserve them
    // when administration edits an unrelated field such as the YouTube link.
    const credentialAssignments = scheduleChanged
      ? "game_room_id = '', game_room_password = '', "
      : "";
    const updated = await env.DB.prepare(
      "UPDATE sa_active_room SET starts_at = ?, " +
      credentialAssignments + "youtube_video_id = ?, updated_at = ? " +
      "WHERE slot = 1 AND phase = 'published' AND starts_at > ?"
    ).bind(normalizedStartAt, youtubeVideoId, now, now).run();

    if (Number(updated.meta.changes ?? 0) === 0) {
      return fail("ROOM_LOCKED", "La sala ya comenzó y no se puede editar.", 409, cors);
    }
  } else {
    const roomId = crypto.randomUUID();
    try {
      await env.DB.prepare(
        "INSERT INTO sa_active_room (slot, room_id, starts_at, game_room_id, game_room_password, youtube_video_id, phase) " +
        "VALUES (1, ?, ?, ?, ?, ?, 'published')"
      ).bind(roomId, normalizedStartAt, "", "", youtubeVideoId).run();
    } catch (error) {
      console.error("No se pudo crear la sala:", error);
      return fail("ACTIVE_ROOM_EXISTS", "Ya existe una sala activa.", 409, cors);
    }
  }

  if (shouldNotifySchedule) {
    ctx.waitUntil(notifyRoomScheduled(env, {
      startAt: normalizedStartAt,
      rescheduled: !creating
    }).catch(error => console.error("No se pudo notificar la publicación de la sala:", error)));
  }
  return getAdminRoom(env, cors);
}

async function publishAdminRoomCredentials(
  request: Request,
  env: Env,
  cors: Headers
): Promise<Response> {
  const body = await readJson(request);
  const gameRoomId = typeof body?.gameRoomId === "string" ? body.gameRoomId.trim() : "";
  const gameRoomPassword = typeof body?.gameRoomPassword === "string" ? body.gameRoomPassword.trim() : "";

  if (!gameRoomId || gameRoomId.length > 40 || !gameRoomPassword || gameRoomPassword.length > 40) {
    return fail("INVALID_ROOM_CREDENTIALS", "Ingresá el ID y la contraseña de Free Fire (máximo 40 caracteres cada uno).", 400, cors);
  }

  const room = await env.DB.prepare(
    "SELECT phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ phase: string }>();

  if (!room) {
    return fail("NO_ACTIVE_ROOM", "Primero programá una sala.", 404, cors);
  }
  if (room.phase !== "published") {
    return fail("ROOM_LOCKED", "La sala ya fue finalizada y no admite cambios de credenciales.", 409, cors);
  }

  const updated = await env.DB.prepare(
    "UPDATE sa_active_room SET game_room_id = ?, game_room_password = ?, updated_at = ? " +
    "WHERE slot = 1 AND phase = 'published'"
  ).bind(gameRoomId, gameRoomPassword, new Date().toISOString()).run();

  if (Number(updated.meta.changes ?? 0) === 0) {
    return fail("ROOM_LOCKED", "No se pudieron publicar las credenciales porque la sala ya no está disponible.", 409, cors);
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
    "WHERE r.room_id = ? ORDER BY r.seat_number LIMIT ? OFFSET ?"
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

async function processEarningAnnouncementQueue(env: Env, limit = 8): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_PUBLIC_CHAT_ID) return;

  const now = new Date();
  const nowIso = now.toISOString();
  const staleBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const result = await env.DB.prepare(
    "SELECT id, room_id, free_fire_id, nickname, seat_number, amount_ars, status, attempts, " +
    "claimed_at, next_attempt_at, sent_at, last_error " +
    "FROM sa_earning_announcement_outbox " +
    "WHERE (status = 'pending' AND next_attempt_at <= ?) " +
    "OR (status = 'sending' AND claimed_at IS NOT NULL AND claimed_at <= ?) " +
    "ORDER BY created_at ASC LIMIT ?"
  ).bind(nowIso, staleBefore, Math.max(1, Math.min(12, limit))).all<EarningAnnouncementRow>();

  const queue = result.results ?? [];
  for (let index = 0; index < queue.length; index += 1) {
    const item = queue[index];
    const claimedAt = new Date().toISOString();
    const claim = await env.DB.prepare(
      "UPDATE sa_earning_announcement_outbox SET status = 'sending', " +
      "attempts = attempts + 1, claimed_at = ?, updated_at = ? " +
      "WHERE id = ? AND ((status = 'pending' AND next_attempt_at <= ?) " +
      "OR (status = 'sending' AND claimed_at IS NOT NULL AND claimed_at <= ?))"
    ).bind(claimedAt, claimedAt, item.id, claimedAt, staleBefore).run();

    if (Number(claim.meta.changes ?? 0) !== 1) continue;

    const attemptNumber = Number(item.attempts ?? 0) + 1;
    try {
      await notifyEarningAnnouncement(env, {
        freeFireId: item.free_fire_id,
        nickname: item.nickname,
        seatNumber: item.seat_number,
        amountArs: item.amount_ars
      });
      const sentAt = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE sa_earning_announcement_outbox SET status = 'sent', sent_at = ?, " +
        "claimed_at = NULL, last_error = NULL, updated_at = ? WHERE id = ? AND status = 'sending'"
      ).bind(sentAt, sentAt, item.id).run();
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error).slice(0, 500);
      const failed = attemptNumber >= 5;
      const delaySeconds = Math.min(900, 30 * (2 ** Math.max(0, attemptNumber - 1)));
      const nextAttemptAt = new Date(Date.now() + delaySeconds * 1000).toISOString();
      const updatedAt = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE sa_earning_announcement_outbox SET status = ?, next_attempt_at = ?, " +
        "claimed_at = NULL, last_error = ?, updated_at = ? WHERE id = ? AND status = 'sending'"
      ).bind(failed ? "failed" : "pending", nextAttemptAt, message, updatedAt, item.id).run();
      console.error("No se pudo enviar un resultado a Telegram:", item.id, attemptNumber, message);
    }

    // Keep Telegram traffic deliberately sequential and paced.
    if (index < queue.length - 1) {
      await new Promise<void>(resolve => setTimeout(resolve, 1100));
    }
  }
}

async function queueEarningAnnouncements(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_PUBLIC_CHAT_ID) {
    return fail("TELEGRAM_PUBLIC_CHAT_NOT_CONFIGURED", "Telegram público no está configurado. No se encoló ningún mensaje.", 503, cors);
  }

  const body = await readJson(request);
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > MAX_PLAYERS) {
    return fail("INVALID_EARNING_ITEMS", "Seleccioná entre 1 y 48 jugadores para publicar sus resultados.", 400, cors);
  }

  const requested = new Map<string, number>();
  for (const value of body.items) {
    const playerId = validFreeFireId((value as Record<string, unknown>)?.freeFireId);
    const amount = (value as Record<string, unknown>)?.amountArs;
    if (!playerId || typeof amount !== "number" || !Number.isSafeInteger(amount) ||
        amount < 1000 || amount > 100000000) {
      return fail("INVALID_EARNING_AMOUNT", "Cada resultado debe ser un importe entero entre $1.000 y $100.000.000 ARS.", 400, cors);
    }
    if (requested.has(playerId)) {
      return fail("DUPLICATE_EARNING_PLAYER", "Un jugador no puede aparecer dos veces en el mismo envío.", 400, cors);
    }
    requested.set(playerId, amount);
  }

  const room = await env.DB.prepare(
    "SELECT room_id, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; phase: string }>();
  if (!room) return fail("NO_ACTIVE_ROOM", "No hay una sala activa para liquidar.", 404, cors);
  if (room.phase !== "processing_payments") {
    return fail("ROOM_NOT_PROCESSING_PAYMENTS", "Los resultados se pueden publicar únicamente cuando la sala esté en procesamiento de pagos.", 409, cors);
  }

  const ids = [...requested.keys()];
  const placeholders = ids.map(() => "?").join(", ");
  const roster = await env.DB.prepare(
    "SELECT r.free_fire_id, p.nickname, r.seat_number " +
    "FROM sa_room_registrations r JOIN sa_players p ON p.free_fire_id = r.free_fire_id " +
    "WHERE r.room_id = ? AND r.free_fire_id IN (" + placeholders + ")"
  ).bind(room.room_id, ...ids).all<{ free_fire_id: string; nickname: string | null; seat_number: number }>();
  const rosterById = new Map((roster.results ?? []).map(player => [player.free_fire_id, player]));
  if (rosterById.size !== ids.length) {
    return fail("PLAYER_NOT_IN_ACTIVE_ROOM", "Uno de los IDs seleccionados no pertenece a la sala activa. Actualizá el listado y volvé a intentar.", 409, cors);
  }

  const existing = await env.DB.prepare(
    "SELECT free_fire_id, amount_ars FROM sa_earning_announcement_outbox " +
    "WHERE room_id = ? AND free_fire_id IN (" + placeholders + ")"
  ).bind(room.room_id, ...ids).all<{ free_fire_id: string; amount_ars: number }>();
  for (const row of existing.results ?? []) {
    if (Number(row.amount_ars) !== requested.get(row.free_fire_id)) {
      return fail("EARNING_ALREADY_QUEUED", "Uno de los resultados ya fue encolado con otro importe. No se modificó ni se duplicó ningún mensaje.", 409, cors);
    }
  }

  const now = new Date().toISOString();
  const inserts = ids.map(playerId => {
    const player = rosterById.get(playerId)!;
    return env.DB.prepare(
      "INSERT OR IGNORE INTO sa_earning_announcement_outbox " +
      "(id, room_id, free_fire_id, nickname, seat_number, amount_ars, status, attempts, created_at, updated_at, next_attempt_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)"
    ).bind(
      crypto.randomUUID(), room.room_id, playerId, player.nickname ?? playerId,
      player.seat_number, requested.get(playerId), now, now, now
    );
  });
  const inserted = await env.DB.batch(inserts);
  const queuedCount = inserted.reduce((total, item) => total + Number(item.meta.changes ?? 0), 0);
  const alreadyQueuedCount = ids.length - queuedCount;

  if (queuedCount > 0) {
    ctx.waitUntil(processEarningAnnouncementQueue(env, 8).catch(error =>
      console.error("No se pudo iniciar la cola de resultados de Telegram:", error)
    ));
  }

  return ok({
    roomId: room.room_id,
    queuedCount,
    alreadyQueuedCount,
    totalSelected: ids.length
  }, cors, 202);
}

async function getEarningAnnouncementStatus(env: Env, cors: Headers): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; phase: string }>();
  if (!room) {
    return ok({ roomId: null, total: 0, pending: 0, sending: 0, sent: 0, failed: 0, items: [] }, cors);
  }

  const result = await env.DB.prepare(
    "SELECT free_fire_id, nickname, seat_number, amount_ars, status, attempts, last_error " +
    "FROM sa_earning_announcement_outbox WHERE room_id = ? ORDER BY seat_number LIMIT 48"
  ).bind(room.room_id).all<EarningAnnouncementRow>();
  const items = (result.results ?? []).map(item => ({
    playerId: item.free_fire_id,
    nickname: item.nickname,
    seatNumber: item.seat_number,
    amountArs: item.amount_ars,
    status: item.status,
    attempts: item.attempts,
    lastError: item.last_error
  }));
  const counts = {
    total: items.length,
    pending: items.filter(item => item.status === "pending").length,
    sending: items.filter(item => item.status === "sending").length,
    sent: items.filter(item => item.status === "sent").length,
    failed: items.filter(item => item.status === "failed").length
  };
  return ok({ roomId: room.room_id, phase: room.phase, ...counts, items }, cors);
}

async function retryFailedEarningAnnouncements(
  env: Env,
  ctx: ExecutionContext,
  cors: Headers
): Promise<Response> {
  const room = await env.DB.prepare(
    "SELECT room_id, phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
  ).first<{ room_id: string; phase: string }>();
  if (!room) return fail("NO_ACTIVE_ROOM", "No hay una sala activa.", 404, cors);
  if (room.phase !== "processing_payments") {
    return fail("ROOM_NOT_PROCESSING_PAYMENTS", "Los reintentos están disponibles durante el procesamiento de pagos.", 409, cors);
  }

  const now = new Date().toISOString();
  const updated = await env.DB.prepare(
    "UPDATE sa_earning_announcement_outbox SET status = 'pending', attempts = 0, " +
    "next_attempt_at = ?, claimed_at = NULL, last_error = NULL, updated_at = ? " +
    "WHERE room_id = ? AND status = 'failed'"
  ).bind(now, now, room.room_id).run();
  const retryCount = Number(updated.meta.changes ?? 0);
  if (retryCount > 0) {
    ctx.waitUntil(processEarningAnnouncementQueue(env, 8).catch(error =>
      console.error("No se pudo iniciar el reintento de resultados de Telegram:", error)
    ));
  }
  return ok({ retryCount }, cors);
}

async function finishActiveRoom(env: Env, ctx: ExecutionContext, cors: Headers): Promise<Response> {
  await reconcileExpiredPaymentIntents(env, ctx);
  const pendingPayments = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM sa_payment_intents p " +
    "JOIN sa_active_room r ON r.room_id = p.room_id WHERE r.slot = 1 AND p.status = 'pending'"
  ).first<{ total: number }>();
  if (Number(pendingPayments?.total ?? 0) > 0) {
    return fail("PENDING_PAYMENTS_EXIST", "Todavía hay pagos pendientes. Esperá su resolución antes de finalizar la sala.", 409, cors);
  }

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
  // A database trigger atomically prevents closing while announcements are pending.
  let deleted;
  try {
    deleted = await env.DB.prepare(
      "DELETE FROM sa_active_room WHERE slot = 1 AND phase = 'processing_payments'"
    ).run();
  } catch (error) {
    if (String(error instanceof Error ? error.message : error).includes("EARNING_ANNOUNCEMENTS_PENDING")) {
      return fail("EARNING_ANNOUNCEMENTS_PENDING", "Todavía se están enviando resultados a Telegram. Esperá a que termine la cola antes de cerrar la sala.", 409, cors);
    }
    throw error;
  }

  if (Number(deleted.meta.changes ?? 0) === 0) {
    const room = await env.DB.prepare(
      "SELECT phase FROM sa_active_room WHERE slot = 1 LIMIT 1"
    ).first<{ phase: string }>();
    if (!room) return fail("NO_ACTIVE_ROOM", "No hay una sala activa.", 404, cors);
    return fail("ROOM_NOT_READY_TO_CLOSE", "Primero finalizá la sala y completá la liquidación manual.", 409, cors);
  }

  // El cierre libera la sala sin enviar una notificación de Telegram.
  return ok({ closed: true, historyRetained: false }, cors);
}

async function pruneExpiredRateLimits(env: Env): Promise<void> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  // Run the cleanup once during the first scheduled minute of each UTC day.
  if (nowSeconds % 86400 >= 60) return;
  await env.DB.prepare(
    "DELETE FROM sa_auth_rate_limits WHERE window_start < ?"
  ).bind(nowSeconds - 86400).run();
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
        return ok({ status: "ok", service: "salas-argentina-api" }, cors);
      }

      // Manual v2 is the only player-facing room flow. It never requires a player account.
      if (request.method === "GET" && url.pathname === "/v2/rooms") {
        return await handleManualPublic(url, env, cors) ?? fail("NOT_FOUND", "La ruta solicitada no existe.", 404, cors);
      }
      if (request.method === "GET" && /^\/v2\/rooms\/[0-9a-f-]{36}\/roster$/i.test(url.pathname)) {
        return await handleManualPublicWithRoster(url, env, cors) ?? fail("NOT_FOUND", "La ruta solicitada no existe.", 404, cors);
      }
      if (url.pathname.startsWith("/v2/admin/")) {
        const adminError = await requireAdmin(request, env, cors);
        if (adminError) return adminError;
        const manualResponse = await handleManualAdmin(request, url, env, cors, ctx);
        if (manualResponse) return manualResponse;
        return fail("NOT_FOUND", "La ruta administrativa no existe.", 404, cors);
      }

      // Player accounts and Mercado Pago checkout are retired in manual mode.
      if (
        url.pathname === "/v1/player/register" ||
        url.pathname === "/v1/player/session" ||
        url.pathname === "/v1/me" ||
        url.pathname.startsWith("/v1/me/") ||
        url.pathname === "/v1/rooms/active" ||
        url.pathname.startsWith("/v1/rooms/active/") ||
        url.pathname.startsWith("/v1/payments/")
      ) {
        return fail("FEATURE_RETIRED", "Las inscripciones y los pagos se gestionan manualmente por WhatsApp.", 410, cors);
      }

      if (request.method === "GET" && url.pathname === "/v1/community-links") {
        return await getCommunityLinks(env, cors);
      }
      if (request.method === "POST" && url.pathname === "/v1/player/register") {
        return await registerPlayer(request, env, ctx, cors);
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

      if (request.method === "GET" && url.pathname === "/v1/rooms/active/snapshot") {
        return await getActiveRoomSnapshot(request, env, cors);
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
      if (request.method === "POST" && url.pathname === "/v1/rooms/active/payments") {
        return await createPaymentCheckout(request, env, ctx, cors);
      }
      if (request.method === "GET" && url.pathname.startsWith("/v1/rooms/active/payments/")) {
        return await getPaymentStatus(request, url, env, ctx, cors);
      }
      if (request.method === "POST" && url.pathname === "/v1/rooms/active/registrations") {
        return fail("PAYMENT_REQUIRED", "La inscripción se confirma únicamente después de aprobar el pago.", 402, cors);
      }
      if (request.method === "POST" && url.pathname === "/v1/payments/mercadopago/webhook") {
        return await handleMercadoPagoWebhook(request, url, env, ctx, cors);
      }

      if (url.pathname.startsWith("/v1/admin/")) {
        const adminError = await requireAdmin(request, env, cors);
        if (adminError) return adminError;

        if (request.method === "GET" && url.pathname === "/v1/admin/snapshot") {
          return await getAdminSnapshot(env, cors);
        }
        if (request.method === "PUT" && url.pathname === "/v1/admin/community-links") {
          return await saveCommunityLinks(request, env, cors);
        }
        if (request.method === "GET" && url.pathname === "/v1/admin/room") {
          return await getAdminRoom(env, cors);
        }
        if (request.method === "PUT" && url.pathname === "/v1/admin/room") {
          return await saveAdminRoom(request, env, ctx, cors);
        }
        if (request.method === "POST" && url.pathname === "/v1/admin/room/credentials") {
          return await publishAdminRoomCredentials(request, env, cors);
        }
        if (request.method === "GET" && url.pathname === "/v1/admin/roster") {
          return await getAdminRoster(url, env, cors);
        }
        if (request.method === "POST" && url.pathname === "/v1/admin/earnings/announcements") {
          return await queueEarningAnnouncements(request, env, ctx, cors);
        }
        if (request.method === "GET" && url.pathname === "/v1/admin/earnings/announcements/status") {
          return await getEarningAnnouncementStatus(env, cors);
        }
        if (request.method === "POST" && url.pathname === "/v1/admin/earnings/announcements/retry") {
          return await retryFailedEarningAnnouncements(env, ctx, cors);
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
  },

  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext
  ): Promise<void> {
    // Manual v2 has no checkout reconciliation or player-facing Telegram queue.
    // A single bounded update advances every published room whose start time has arrived.
    const now = new Date().toISOString();
    ctx.waitUntil(Promise.all([
      pruneExpiredRateLimits(env),
      env.DB.prepare(
        "UPDATE sa_rooms SET phase = 'playing', updated_at = ? " +
        "WHERE phase = 'published' AND starts_at <= ?"
      ).bind(now, now).run()
    ]));
  }
};
