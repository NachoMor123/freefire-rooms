interface ManualEnv {
  DB: D1Database;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

interface ManualRoomRow {
  room_id: string;
  room_name: string;
  starts_at: string;
  youtube_video_id: string | null;
  phase: "published" | "playing" | "processing_payments" | "finished" | "cancelled";
  entry_fee_ars: number;
  reward_per_kill_ars: number;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
  registered_count?: number;
  total_kills?: number;
  total_payout_ars?: number;
}

interface ManualEntryRow {
  entry_id: string;
  room_id: string;
  free_fire_id: string;
  nickname: string;
  whatsapp: string | null;
  mp_alias: string | null;
  seat_number: number;
  entry_fee_ars: number;
  kills: number;
  amount_ars: number;
  registered_at: string;
  updated_at: string;
}

function manualJson(data: unknown, status: number, cors: Headers, cache = "no-store"): Response {
  const headers = new Headers(cors);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", cache);
  return new Response(JSON.stringify({ data }), { status, headers });
}

function manualFail(code: string, message: string, status: number, cors: Headers): Response {
  const headers = new Headers(cors);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify({ error: code, message }), { status, headers });
}

async function manualBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 12_000) return null;
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function manualRoomPhase(room: ManualRoomRow, now = Date.now()): string {
  if (room.phase !== "published") return room.phase;
  const start = new Date(room.starts_at).getTime();
  return Number.isFinite(start) && start <= now ? "playing" : "published";
}

function manualRoomDto(room: ManualRoomRow, entries: ManualEntryRow[], admin: boolean) {
  const phase = manualRoomPhase(room);
  // Public roster is an explicit allowlist: WhatsApp and Mercado Pago aliases never leave admin routes.
  const players = entries.map(entry => admin
    ? {
        entryId: entry.entry_id,
        nickname: entry.nickname,
        freeFireId: entry.free_fire_id,
        whatsapp: entry.whatsapp ?? "",
        mpAlias: entry.mp_alias ?? "",
        seatNumber: entry.seat_number,
        entryFeeArs: entry.entry_fee_ars,
        kills: entry.kills,
        amountArs: entry.amount_ars,
        registeredAt: entry.registered_at,
        updatedAt: entry.updated_at
      }
    : {
        nickname: entry.nickname,
        seatNumber: entry.seat_number
      });
  return {
    id: room.room_id,
    name: room.room_name,
    startAt: room.starts_at,
    youtubeVideoId: room.youtube_video_id,
    phase,
    entryFeeArs: room.entry_fee_ars,
    rewardPerKillArs: room.reward_per_kill_ars,
    registeredCount: Number(room.registered_count ?? entries.length),
    ...(admin ? {
      totalKills: Number(room.total_kills ?? entries.reduce((sum, entry) => sum + Number(entry.kills), 0)),
      totalPayoutArs: Number(room.total_payout_ars ?? entries.reduce((sum, entry) => sum + Number(entry.amount_ars), 0))
    } : {}),
    finishedAt: room.finished_at,
    players
  };
}

async function loadEntries(
  env: ManualEnv,
  roomIds: string[],
  admin: boolean
): Promise<Map<string, ManualEntryRow[]>> {
  const grouped = new Map<string, ManualEntryRow[]>();
  if (!roomIds.length) return grouped;
  const placeholders = roomIds.map(() => "?").join(", ");
  const result = await env.DB.prepare(
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, seat_number, " +
    "entry_fee_ars, kills, amount_ars, registered_at, updated_at " +
    "FROM sa_room_entries WHERE room_id IN (" + placeholders + ") ORDER BY room_id, seat_number"
  ).bind(...roomIds).all<ManualEntryRow>();
  for (const entry of result.results ?? []) {
    const safeEntry = admin ? entry : {
      ...entry,
      whatsapp: null,
      mp_alias: null
    };
    const current = grouped.get(entry.room_id) ?? [];
    current.push(safeEntry);
    grouped.set(entry.room_id, current);
  }
  return grouped;
}

async function getPublicRooms(env: ManualEnv, cors: Headers): Promise<Response> {
  const now = new Date().toISOString();
  const result = await env.DB.prepare(
    "SELECT r.room_id, r.room_name, r.starts_at, r.youtube_video_id, r.phase, " +
    "r.entry_fee_ars, r.reward_per_kill_ars, r.created_at, r.updated_at, r.finished_at, " +
    "(SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS registered_count, " +
    "(SELECT COALESCE(SUM(kills), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_kills, " +
    "(SELECT COALESCE(SUM(amount_ars), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_payout_ars " +
    "FROM sa_rooms r WHERE r.phase <> 'cancelled' " +
    "AND (r.phase <> 'finished' OR (" +
    "NOT EXISTS (SELECT 1 FROM sa_rooms active WHERE active.phase NOT IN ('finished', 'cancelled')) " +
    "AND r.room_id = (SELECT room_id FROM sa_rooms WHERE phase = 'finished' " +
    "ORDER BY finished_at DESC, starts_at DESC LIMIT 1))) " +
    "ORDER BY CASE " +
    "WHEN r.phase = 'published' AND r.starts_at > ? THEN 0 " +
    "WHEN r.phase = 'published' THEN 1 " +
    "WHEN r.phase = 'playing' THEN 2 " +
    "WHEN r.phase = 'processing_payments' THEN 3 ELSE 4 END, " +
    "CASE WHEN r.phase = 'finished' THEN r.starts_at END DESC, " +
    "CASE WHEN r.phase <> 'finished' THEN r.starts_at END ASC LIMIT 2"
  ).bind(now).all<ManualRoomRow>();
  const rooms = result.results ?? [];
  const entries = await loadEntries(env, rooms.map(room => room.room_id), false);
  const data = rooms.map(room => manualRoomDto(room, entries.get(room.room_id) ?? [], false));
  return manualJson({ rooms: data, serverTime: now }, 200, cors, "public, max-age=10, s-maxage=20, stale-while-revalidate=45");
}

function parseManualYoutubeId(value: unknown): string | null | false {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  if (raw.length > 300) return false;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : false;
    }
    if (host !== "youtube.com" && host !== "www.youtube.com" && host !== "m.youtube.com" && host !== "youtube-nocookie.com") {
      return false;
    }
    const id = url.searchParams.get("v") ??
      url.pathname.match(/^\/(?:live|embed|shorts)\/([A-Za-z0-9_-]{11})/)?.[1] ?? "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : false;
  } catch {
    return false;
  }
}

async function sendManualAdminTelegram(
  env: ManualEnv,
  message: string
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const response = await fetch(
    "https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(7_000)
    }
  );
  const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    throw new Error("TELEGRAM_ADMIN_NOTIFICATION_FAILED: " + (result?.description ?? response.status));
  }
}

async function createManualRoom(
  request: Request,
  env: ManualEnv,
  cors: Headers
): Promise<Response> {
  const body = await manualBody(request);
  if (!body) return manualFail("INVALID_BODY", "Revisá los datos de la sala.", 400, cors);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const startAt = typeof body.startAt === "string" ? body.startAt : "";
  const start = new Date(startAt);
  if (!name || name.length > 80) return manualFail("INVALID_ROOM_NAME", "Ingresá un nombre de sala (máximo 80 caracteres).", 400, cors);
  if (!startAt || !Number.isFinite(start.getTime()) || start.getTime() <= Date.now()) {
    return manualFail("INVALID_ROOM_DATE", "Elegí una fecha y hora futuras.", 400, cors);
  }
  const youtubeVideoId = parseManualYoutubeId(body.youtubeUrl);
  if (youtubeVideoId === false) return manualFail("INVALID_YOUTUBE_URL", "Pegá un enlace válido de YouTube o dejalo vacío.", 400, cors);
  const entryFee = Number(body.entryFeeArs ?? 1300);
  const reward = Number(body.rewardPerKillArs ?? 1000);
  if (!Number.isSafeInteger(entryFee) || entryFee < 0 || entryFee > 100000000) {
    return manualFail("INVALID_ENTRY_FEE", "El valor de inscripción no es válido.", 400, cors);
  }
  if (!Number.isSafeInteger(reward) || reward < 0 || reward > 100000000) {
    return manualFail("INVALID_KILL_REWARD", "El valor por kill no es válido.", 400, cors);
  }
  const now = new Date().toISOString();
  const roomId = crypto.randomUUID();
  try {
    await env.DB.prepare(
      "INSERT INTO sa_rooms (room_id, room_name, starts_at, youtube_video_id, phase, " +
      "entry_fee_ars, reward_per_kill_ars, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?)"
    ).bind(roomId, name, start.toISOString(), youtubeVideoId, entryFee, reward, now, now).run();
  } catch (error) {
    const detail = String(error instanceof Error ? error.message : error);
    if (detail.includes("ROOM_LIMIT_REACHED")) {
      return manualFail("ROOM_LIMIT_REACHED", "Ya hay dos salas abiertas. Finalizá una antes de publicar otra.", 409, cors);
    }
    throw error;
  }
  const room = await env.DB.prepare(
    "SELECT room_id, room_name, starts_at, youtube_video_id, phase, entry_fee_ars, reward_per_kill_ars, " +
    "created_at, updated_at, finished_at, 0 AS registered_count, 0 AS total_kills, 0 AS total_payout_ars " +
    "FROM sa_rooms WHERE room_id = ?"
  ).bind(roomId).first<ManualRoomRow>();
  return manualJson(room ? manualRoomDto(room, [], true) : null, 201, cors);
}

async function addManualEntry(
  request: Request,
  url: URL,
  env: ManualEnv,
  cors: Headers,
  ctx: ExecutionContext
): Promise<Response> {
  const roomId = url.pathname.split("/")[4] ?? "";
  const body = await manualBody(request);
  if (!body) return manualFail("INVALID_BODY", "Revisá los datos del jugador.", 400, cors);
  const nickname = typeof body.nickname === "string" ? body.nickname.trim() : "";
  const freeFireId = typeof body.freeFireId === "string" ? body.freeFireId.trim() : "";
  const whatsapp = typeof body.whatsapp === "string" ? body.whatsapp.replace(/\D/g, "") : "";
  const mpAlias = typeof body.mpAlias === "string" ? body.mpAlias.trim() : "";
  if (!nickname || nickname.length > 80) return manualFail("INVALID_NICKNAME", "Ingresá un nickname de hasta 80 caracteres.", 400, cors);
  if (!/^[0-9]{1,32}$/.test(freeFireId)) return manualFail("INVALID_FREE_FIRE_ID", "El ID de Free Fire debe contener entre 1 y 32 números.", 400, cors);
  if (!/^\d{10}$/.test(whatsapp)) return manualFail("INVALID_WHATSAPP", "El WhatsApp debe tener 10 dígitos, sin prefijo.", 400, cors);
  if (!mpAlias || mpAlias.length > 80) return manualFail("INVALID_MP_ALIAS", "Ingresá un alias de Mercado Pago válido.", 400, cors);

  const now = new Date().toISOString();
  const entryId = crypto.randomUUID();
  let inserted: { seat_number: number } | null;
  try {
    inserted = await env.DB.prepare(
      "INSERT INTO sa_room_entries (entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, " +
      "seat_number, entry_fee_ars, kills, amount_ars, registered_at, updated_at) " +
      "SELECT ?, r.room_id, ?, ?, ?, ?, " +
      "COALESCE((SELECT MAX(seat_number) + 1 FROM sa_room_entries WHERE room_id = r.room_id), 1), " +
      "r.entry_fee_ars, 0, 0, ?, ? FROM sa_rooms r " +
      "WHERE r.room_id = ? AND r.phase = 'published' AND r.starts_at > ? " +
      "AND (SELECT COUNT(*) FROM sa_room_entries WHERE room_id = r.room_id) < 48 " +
      "AND NOT EXISTS (SELECT 1 FROM sa_room_entries WHERE room_id = r.room_id AND free_fire_id = ?) " +
      "RETURNING seat_number"
    ).bind(entryId, freeFireId, nickname, whatsapp, mpAlias, now, now, roomId, now, freeFireId)
      .first<{ seat_number: number }>();
  } catch (error) {
    const detail = String(error instanceof Error ? error.message : error);
    if (detail.includes("UNIQUE constraint failed")) {
      return manualFail("DUPLICATE_PLAYER", "Ese jugador ya está inscripto en esta sala.", 409, cors);
    }
    if (detail.includes("ROOM_FULL")) return manualFail("ROOM_FULL", "La sala ya completó sus 48 lugares.", 409, cors);
    throw error;
  }
  if (!inserted) {
    const room = await env.DB.prepare(
      "SELECT phase, starts_at, (SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total " +
      "FROM sa_rooms r WHERE room_id = ?"
    ).bind(roomId).first<{ phase: string; starts_at: string; total: number }>();
    if (!room) return manualFail("ROOM_NOT_FOUND", "No encontramos esa sala.", 404, cors);
    if (Number(room.total) >= 48) return manualFail("ROOM_FULL", "La sala ya completó sus 48 lugares.", 409, cors);
    return manualFail("REGISTRATION_CLOSED", "Las inscripciones de esta sala ya están cerradas.", 409, cors);
  }
  const entry = await env.DB.prepare(
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, seat_number, entry_fee_ars, " +
    "kills, amount_ars, registered_at, updated_at FROM sa_room_entries WHERE entry_id = ?"
  ).bind(entryId).first<ManualEntryRow>();
  // Keep a reusable admin profile for future rooms without restoring player login.
  // Existing PIN hashes and device sessions are intentionally untouched.
  try {
    await env.DB.prepare(
      "INSERT INTO sa_players (free_fire_id, nickname, whatsapp, mp_alias, share_contact, updated_at) " +
      "VALUES (?, ?, ?, ?, 0, ?) " +
      "ON CONFLICT(free_fire_id) DO UPDATE SET nickname = excluded.nickname, " +
      "whatsapp = excluded.whatsapp, mp_alias = excluded.mp_alias, updated_at = excluded.updated_at"
    ).bind(freeFireId, nickname, whatsapp, mpAlias, now).run();
  } catch (error) {
    console.error("La inscripción quedó guardada, pero no se pudo actualizar el perfil reutilizable:", error);
  }
  ctx.waitUntil(sendManualAdminTelegram(env, [
    "🟢 INSCRIPCIÓN CARGADA MANUALMENTE",
    "🎮 Sala: " + roomId,
    "🪑 Lugar: " + inserted.seat_number + "/48",
    "Jugador: " + nickname,
    "ID Free Fire: " + freeFireId,
    "WhatsApp: " + whatsapp,
    "Alias MP: " + mpAlias
  ].join("\n")).catch(error => console.error("No se pudo avisar al administrador por Telegram:", error)));
  return manualJson(entry, 201, cors);
}

async function updateManualKills(
  request: Request,
  url: URL,
  env: ManualEnv,
  cors: Headers
): Promise<Response> {
  const parts = url.pathname.split("/");
  const roomId = parts[4] ?? "";
  const entryId = parts[6] ?? "";
  const body = await manualBody(request);
  const kills = Number(body?.kills);
  if (!Number.isSafeInteger(kills) || kills < 0 || kills > 100000) {
    return manualFail("INVALID_KILLS", "Ingresá una cantidad de kills entre 0 y 100.000.", 400, cors);
  }
  const room = await env.DB.prepare(
    "SELECT reward_per_kill_ars, phase FROM sa_rooms WHERE room_id = ?"
  ).bind(roomId).first<{ reward_per_kill_ars: number; phase: string }>();
  if (!room) return manualFail("ROOM_NOT_FOUND", "No encontramos esa sala.", 404, cors);
  if (room.phase !== "processing_payments") {
    return manualFail("ROOM_NOT_PROCESSING", "Las kills se cargan cuando la sala está en procesamiento de pagos.", 409, cors);
  }
  const amount = kills * Number(room.reward_per_kill_ars);
  if (!Number.isSafeInteger(amount) || amount > 100000000) {
    return manualFail("PAYOUT_LIMIT_EXCEEDED", "El importe calculado supera el límite permitido.", 400, cors);
  }
  const updated = await env.DB.prepare(
    "UPDATE sa_room_entries SET kills = ?, amount_ars = ?, updated_at = ? " +
    "WHERE room_id = ? AND entry_id = ?"
  ).bind(kills, amount, new Date().toISOString(), roomId, entryId).run();
  if (Number(updated.meta.changes ?? 0) !== 1) return manualFail("ENTRY_NOT_FOUND", "No encontramos ese jugador en esta sala.", 404, cors);
  const entry = await env.DB.prepare(
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, seat_number, entry_fee_ars, " +
    "kills, amount_ars, registered_at, updated_at FROM sa_room_entries WHERE entry_id = ?"
  ).bind(entryId).first<ManualEntryRow>();
  return manualJson(entry, 200, cors);
}

async function changeManualRoomPhase(
  request: Request,
  url: URL,
  env: ManualEnv,
  cors: Headers
): Promise<Response> {
  const roomId = url.pathname.split("/")[4] ?? "";
  const body = await manualBody(request);
  const next = typeof body?.phase === "string" ? body.phase : "";
  if (next !== "playing" && next !== "processing_payments" && next !== "finished") {
    return manualFail("INVALID_ROOM_PHASE", "El estado solicitado no es válido.", 400, cors);
  }
  const room = await env.DB.prepare(
    "SELECT room_id, phase, starts_at FROM sa_rooms WHERE room_id = ?"
  ).bind(roomId).first<{ room_id: string; phase: string; starts_at: string }>();
  if (!room) return manualFail("ROOM_NOT_FOUND", "No encontramos esa sala.", 404, cors);
  const current = room.phase === "published" && new Date(room.starts_at).getTime() <= Date.now()
    ? "playing"
    : room.phase;
  const now = new Date().toISOString();
  if (next === "playing") {
    if (new Date(room.starts_at).getTime() > Date.now() || !["published", "playing"].includes(room.phase)) {
      return manualFail("ROOM_NOT_READY", "La sala pasa a EN JUEGO al llegar la hora programada.", 409, cors);
    }
    await env.DB.prepare(
      "UPDATE sa_rooms SET phase = 'playing', updated_at = ? WHERE room_id = ? AND phase = 'published' AND starts_at <= ?"
    ).bind(now, roomId, now).run();
  } else if (next === "processing_payments") {
    if (current !== "playing") return manualFail("ROOM_NOT_PLAYING", "La sala debe estar en juego antes de procesar pagos.", 409, cors);
    await env.DB.prepare(
      "UPDATE sa_rooms SET phase = 'processing_payments', updated_at = ? WHERE room_id = ? AND phase IN ('published','playing')"
    ).bind(now, roomId).run();
  } else {
    if (current !== "processing_payments") return manualFail("ROOM_NOT_PROCESSING", "Primero pasá la sala a PROCESANDO PAGOS.", 409, cors);
    await env.DB.prepare(
      "UPDATE sa_rooms SET phase = 'finished', finished_at = ?, updated_at = ? WHERE room_id = ? AND phase = 'processing_payments'"
    ).bind(now, now, roomId).run();
  }
  return getAdminRooms(env, cors);
}

async function updateManualRoom(
  request: Request,
  url: URL,
  env: ManualEnv,
  cors: Headers
): Promise<Response> {
  const roomId = url.pathname.split("/")[4] ?? "";
  const body = await manualBody(request);
  if (!body) return manualFail("INVALID_BODY", "Revisá los datos de la sala.", 400, cors);

  const hasScheduleChange = Object.prototype.hasOwnProperty.call(body, "name") ||
    Object.prototype.hasOwnProperty.call(body, "startAt");
  const youtubeVideoId = Object.prototype.hasOwnProperty.call(body, "youtubeUrl")
    ? parseManualYoutubeId(body.youtubeUrl)
    : undefined;
  if (youtubeVideoId === false) {
    return manualFail("INVALID_YOUTUBE_URL", "Pegá un enlace válido de YouTube o dejalo vacío.", 400, cors);
  }
  if (!hasScheduleChange && youtubeVideoId === undefined) {
    return manualFail("INVALID_ROOM_UPDATE", "No hay cambios para guardar.", 400, cors);
  }

  const existing = await env.DB.prepare(
    "SELECT phase, starts_at, youtube_video_id, " +
    "(SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total " +
    "FROM sa_rooms r WHERE room_id = ?"
  ).bind(roomId).first<{
    phase: string;
    starts_at: string;
    youtube_video_id: string | null;
    total: number;
  }>();
  if (!existing) return manualFail("ROOM_NOT_FOUND", "No encontramos esa sala.", 404, cors);
  if (existing.phase === "finished" || existing.phase === "cancelled") {
    return manualFail("ROOM_LOCKED", "Una sala finalizada no se puede modificar.", 409, cors);
  }

  const now = new Date().toISOString();
  if (hasScheduleChange) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const startAt = typeof body.startAt === "string" ? body.startAt : "";
    const start = new Date(startAt);
    if (!name || name.length > 80 || !Number.isFinite(start.getTime()) || start.getTime() <= Date.now()) {
      return manualFail("INVALID_ROOM_UPDATE", "Ingresá un nombre y una fecha futura válidos.", 400, cors);
    }
    if (existing.phase !== "published" || new Date(existing.starts_at).getTime() <= Date.now() || Number(existing.total) > 0) {
      return manualFail("ROOM_LOCKED", "El nombre y el horario solo se pueden cambiar antes de la inscripción y del inicio.", 409, cors);
    }
    await env.DB.prepare(
      "UPDATE sa_rooms SET room_name = ?, starts_at = ?, youtube_video_id = ?, updated_at = ? " +
      "WHERE room_id = ? AND phase = 'published'"
    ).bind(
      name,
      start.toISOString(),
      youtubeVideoId === undefined ? existing.youtube_video_id : youtubeVideoId,
      now,
      roomId
    ).run();
  } else {
    await env.DB.prepare(
      "UPDATE sa_rooms SET youtube_video_id = ?, updated_at = ? " +
      "WHERE room_id = ? AND phase NOT IN ('finished','cancelled')"
    ).bind(youtubeVideoId, now, roomId).run();
  }
  return getAdminRooms(env, cors);
}

async function getAdminRooms(
  env: ManualEnv,
  cors: Headers,
  offsetValue = 0
): Promise<Response> {
  const pageSize = 50;
  const offset = Number.isSafeInteger(offsetValue) && offsetValue >= 0
    ? Math.min(offsetValue, 100000)
    : 0;
  const result = await env.DB.prepare(
    "SELECT r.room_id, r.room_name, r.starts_at, r.youtube_video_id, r.phase, r.entry_fee_ars, " +
    "r.reward_per_kill_ars, r.created_at, r.updated_at, r.finished_at, " +
    "(SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS registered_count, " +
    "(SELECT COALESCE(SUM(kills), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_kills, " +
    "(SELECT COALESCE(SUM(amount_ars), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_payout_ars " +
    "FROM sa_rooms r ORDER BY CASE WHEN r.phase NOT IN ('finished','cancelled') THEN 0 ELSE 1 END, " +
    "CASE WHEN r.phase = 'published' THEN 0 WHEN r.phase = 'playing' THEN 1 WHEN r.phase = 'processing_payments' THEN 2 ELSE 3 END, " +
    "r.starts_at DESC LIMIT ? OFFSET ?"
  ).bind(pageSize + 1, offset).all<ManualRoomRow>();
  const fetchedRooms = result.results ?? [];
  const hasMore = fetchedRooms.length > pageSize;
  const rooms = fetchedRooms.slice(0, pageSize);
  const entries = await loadEntries(env, rooms.map(room => room.room_id), true);
  let profiles: { freeFireId: string; nickname: string; whatsapp: string; mpAlias: string }[] = [];
  if (offset === 0) {
    const profileResult = await env.DB.prepare(
      "SELECT free_fire_id, nickname, whatsapp, mp_alias FROM sa_players " +
      "WHERE nickname IS NOT NULL AND trim(nickname) <> '' " +
      "ORDER BY updated_at DESC LIMIT 200"
    ).all<{ free_fire_id: string; nickname: string; whatsapp: string | null; mp_alias: string | null }>();
    profiles = (profileResult.results ?? []).map(profile => ({
      freeFireId: profile.free_fire_id,
      nickname: profile.nickname,
      whatsapp: profile.whatsapp ?? "",
      mpAlias: profile.mp_alias ?? ""
    }));
  }
  return manualJson({
    rooms: rooms.map(room => manualRoomDto(room, entries.get(room.room_id) ?? [], true)),
    profiles,
    page: { offset, limit: pageSize, hasMore, nextOffset: offset + rooms.length },
    serverTime: new Date().toISOString()
  }, 200, cors);
}

export async function handleManualPublic(
  url: URL,
  env: ManualEnv,
  cors: Headers
): Promise<Response | null> {
  if (url.pathname === "/v2/rooms" && url.search === "") return getPublicRooms(env, cors);
  return null;
}

export async function handleManualPublicWithRoster(
  url: URL,
  env: ManualEnv,
  cors: Headers
): Promise<Response | null> {
  const match = url.pathname.match(/^\/v2\/rooms\/([0-9a-f-]{36})\/roster$/i);
  if (!match || url.search) return null;
  const roomId = match[1];
  const exists = await env.DB.prepare(
    "SELECT room_id FROM sa_rooms WHERE room_id = ? AND phase NOT IN ('finished','cancelled')"
  ).bind(roomId).first<{ room_id: string }>();
  if (!exists) return manualFail("ROOM_NOT_FOUND", "No encontramos esa sala.", 404, cors);
  const result = await env.DB.prepare(
    "SELECT nickname, seat_number FROM sa_room_entries WHERE room_id = ? ORDER BY seat_number LIMIT 48"
  ).bind(roomId).all<{ nickname: string; seat_number: number }>();
  return manualJson({
    players: (result.results ?? []).map(entry => ({
      nickname: entry.nickname,
      seatNumber: entry.seat_number
    }))
  }, 200, cors, "public, max-age=10, s-maxage=20, stale-while-revalidate=45");
}

export async function handleManualAdmin(
  request: Request,
  url: URL,
  env: ManualEnv,
  cors: Headers,
  ctx: ExecutionContext
): Promise<Response | null> {
  if (url.pathname === "/v2/admin/rooms" && request.method === "GET") {
    const rawOffset = url.searchParams.get("offset");
    const parsedOffset = rawOffset === null ? 0 : Number(rawOffset);
    if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 100000) {
      return manualFail("INVALID_PAGE", "No pudimos cargar esta parte del historial.", 400, cors);
    }
    return getAdminRooms(env, cors, parsedOffset);
  }
  if (url.pathname === "/v2/admin/rooms" && request.method === "POST") return createManualRoom(request, env, cors);

  const roomMatch = url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})$/i);
  if (roomMatch && request.method === "PUT") return updateManualRoom(request, url, env, cors);

  const entriesMatch = url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/entries$/i);
  if (entriesMatch && request.method === "POST") return addManualEntry(request, url, env, cors, ctx);

  const killsMatch = url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/entries\/([0-9a-f-]{36})\/kills$/i);
  if (killsMatch && request.method === "PUT") return updateManualKills(request, url, env, cors);

  const phaseMatch = url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/phase$/i);
  if (phaseMatch && request.method === "POST") return changeManualRoomPhase(request, url, env, cors);

  return null;
}
