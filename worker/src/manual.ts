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
  registration_open?: number;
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
  instagram_username: string | null;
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

function manualRoomPhase(room: ManualRoomRow): string { return room.phase; }

function parseFreeFireNickname(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const length = Array.from(value).length;
  // Preserve Unicode exactly, including symbols, combining marks and invisible format characters.
  // Reject only line/control characters that could break forms or administrator notifications.
  if (length < 1 || length > 80 || /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(value)) return null;
  return value;
}

function parseInstagramUsername(value: unknown): string | null | false {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return false;
  const raw = value.trim();
  if (!raw) return null;
  const username = (raw.startsWith("@") ? raw.slice(1) : raw).toLowerCase();
  return username.length <= 30 && /^[a-z0-9._]+$/.test(username) ? username : false;
}

function manualInstagramUrl(value: string | null | undefined): string | null {
  const username = parseInstagramUsername(value);
  return typeof username === "string" && username
    ? "https://www.instagram.com/" + username + "/"
    : null;
}

function manualRoomDto(room:ManualRoomRow,entries:ManualEntryRow[],admin:boolean){
 const ordered=admin?entries:[...entries].sort((x,y)=>Number(y.amount_ars)-Number(x.amount_ars)||Number(y.kills)-Number(x.kills)||x.nickname.localeCompare(y.nickname,"es"));
 const players=ordered.map((entry,index)=>admin?{
  entryId:entry.entry_id,nickname:entry.nickname,freeFireId:entry.free_fire_id,
  whatsapp:entry.whatsapp??"",instagramUsername:entry.instagram_username??"",mpAlias:entry.mp_alias??"",kills:Number(entry.kills),amountArs:Number(entry.amount_ars),
  registeredAt:entry.registered_at,updatedAt:entry.updated_at
 }:{
  rank:index+1,nickname:entry.nickname,
  whatsappUrl:/^\d{10}$/.test(entry.whatsapp??"")?"https://wa.me/549"+entry.whatsapp:null,
  instagramUrl:manualInstagramUrl(entry.instagram_username),
  kills:Number(entry.kills),amountArs:Number(entry.amount_ars)
 });
 return {
  id:room.room_id,name:room.room_name,startAt:room.starts_at,youtubeVideoId:room.youtube_video_id,
  phase:manualRoomPhase(room),registrationOpen:Number(room.registration_open??1)===1,
  entryFeeArs:room.entry_fee_ars,rewardPerKillArs:room.reward_per_kill_ars,
  registeredCount:Number(room.registered_count??entries.length),
  ...(admin?{totalKills:Number(room.total_kills??entries.reduce((n,x)=>n+Number(x.kills),0)),totalPayoutArs:Number(room.total_payout_ars??entries.reduce((n,x)=>n+Number(x.amount_ars),0))}:{}),
  finishedAt:room.finished_at,players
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
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, instagram_username, seat_number, " +
    "entry_fee_ars, kills, amount_ars, registered_at, updated_at " +
    "FROM sa_room_entries WHERE room_id IN (" + placeholders + ") ORDER BY room_id, seat_number"
  ).bind(...roomIds).all<ManualEntryRow>();
  for (const entry of result.results ?? []) {
    const safeEntry = admin ? entry : {
      ...entry,
      mp_alias: null
    };
    const current = grouped.get(entry.room_id) ?? [];
    current.push(safeEntry);
    grouped.set(entry.room_id, current);
  }
  return grouped;
}

async function getPublicRooms(env:ManualEnv,cors:Headers):Promise<Response>{
 const now=new Date().toISOString();
 const result=await env.DB.prepare(
  "SELECT r.room_id,r.room_name,r.starts_at,r.youtube_video_id,r.phase,r.registration_open,r.entry_fee_ars,r.reward_per_kill_ars,r.created_at,r.updated_at,r.finished_at,"+
  "(SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id=r.room_id) AS registered_count,"+
  "(SELECT COALESCE(SUM(kills),0) FROM sa_room_entries e WHERE e.room_id=r.room_id) AS total_kills,"+
  "(SELECT COALESCE(SUM(amount_ars),0) FROM sa_room_entries e WHERE e.room_id=r.room_id) AS total_payout_ars "+
  "FROM sa_rooms r WHERE r.phase NOT IN ('cancelled','finished') "+
  "ORDER BY CASE WHEN r.phase = 'playing' THEN 0 WHEN r.phase = 'processing_payments' THEN 1 ELSE 2 END, " +
  "CASE WHEN r.phase = 'published' THEN r.starts_at END ASC, r.created_at DESC LIMIT 100"
 ).all<ManualRoomRow>();
 const rooms=result.results??[],entries=await loadEntries(env,rooms.map(x=>x.room_id),false);
 const setting=await env.DB.prepare("SELECT setting_value FROM sa_app_settings WHERE setting_key='registration_whatsapp'").first<{setting_value:string}>();
 return manualJson({rooms:rooms.map(r=>manualRoomDto(r,entries.get(r.room_id)??[],false)),serverTime:now,registrationWhatsapp:setting?.setting_value??"5492617177417"},200,cors,"public, max-age=8, s-maxage=12, stale-while-revalidate=20");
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

async function createManualRoom(request:Request,env:ManualEnv,cors:Headers):Promise<Response>{
 const body=await manualBody(request);if(!body)return manualFail("INVALID_BODY","Revisá los datos de la sala.",400,cors);
 const name=typeof body.name==="string"?body.name.trim():"",startAt=typeof body.startAt==="string"?body.startAt:"",start=new Date(startAt);
 if(!name||name.length>80)return manualFail("INVALID_ROOM_NAME","Ingresá un nombre de sala (máximo 80 caracteres).",400,cors);
 if(!startAt||!Number.isFinite(start.getTime()))return manualFail("INVALID_ROOM_DATE","Ingresá una fecha y hora válidas.",400,cors);
 const youtube=parseManualYoutubeId(body.youtubeUrl);if(youtube===false)return manualFail("INVALID_YOUTUBE_URL","Pegá un enlace válido de YouTube o dejalo vacío.",400,cors);
 const fee=Number(body.entryFeeArs??1300),reward=Number(body.rewardPerKillArs??1000);
 if(!Number.isSafeInteger(fee)||fee<0||fee>100000000)return manualFail("INVALID_ENTRY_FEE","El valor de inscripción no es válido.",400,cors);
 if(!Number.isSafeInteger(reward)||reward<0||reward>100000000)return manualFail("INVALID_KILL_REWARD","El valor por kill no es válido.",400,cors);
 const now=new Date().toISOString(),id=crypto.randomUUID();
 await env.DB.prepare("INSERT INTO sa_rooms(room_id,room_name,starts_at,youtube_video_id,phase,registration_open,entry_fee_ars,reward_per_kill_ars,created_at,updated_at) VALUES(?,?,?,?, 'published',0,?,?,?,?)").bind(id,name,start.toISOString(),youtube,fee,reward,now,now).run();
 const room=await env.DB.prepare("SELECT room_id,room_name,starts_at,youtube_video_id,phase,registration_open,entry_fee_ars,reward_per_kill_ars,created_at,updated_at,finished_at,0 AS registered_count,0 AS total_kills,0 AS total_payout_ars FROM sa_rooms WHERE room_id=?").bind(id).first<ManualRoomRow>();
 return manualJson(room?manualRoomDto(room,[],true):null,201,cors);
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
  const nickname = parseFreeFireNickname(body.nickname);
  const freeFireId = typeof body.freeFireId === "string" ? body.freeFireId.trim() : "";
  const whatsapp = typeof body.whatsapp === "string" ? body.whatsapp.replace(/\D/g, "") : "";
  const mpAlias = typeof body.mpAlias === "string" ? body.mpAlias.trim() : "";
  const instagramUsername = parseInstagramUsername(body.instagramUsername);
  if (instagramUsername === false) return manualFail("INVALID_INSTAGRAM", "Ingresá un usuario de Instagram válido, sin @ repetidos, espacios ni enlaces (máximo 30 caracteres).", 400, cors);
  if (nickname === null) return manualFail("INVALID_NICKNAME", "El nickname debe tener entre 1 y 80 caracteres Unicode. Se admiten símbolos, emojis y caracteres invisibles.", 400, cors);
  if (!/^[0-9]{1,32}$/.test(freeFireId)) return manualFail("INVALID_FREE_FIRE_ID", "El ID de Free Fire debe contener entre 1 y 32 números.", 400, cors);
  if (!/^\d{10}$/.test(whatsapp)) return manualFail("INVALID_WHATSAPP", "El WhatsApp debe tener 10 dígitos, sin prefijo.", 400, cors);
  if (!mpAlias || mpAlias.length > 80) return manualFail("INVALID_MP_ALIAS", "Ingresá un alias de Mercado Pago válido.", 400, cors);

  const now = new Date().toISOString();
  const entryId = crypto.randomUUID();
  let inserted: { seat_number: number } | null;
  try {
    inserted = await env.DB.prepare(
      "WITH RECURSIVE seat_candidates(seat_number) AS (" +
      "SELECT 1 UNION ALL SELECT seat_number + 1 FROM seat_candidates WHERE seat_number < 48" +
      ") INSERT INTO sa_room_entries (entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, instagram_username, " +
      "seat_number, entry_fee_ars, kills, amount_ars, registered_at, updated_at) " +
      "SELECT ?, r.room_id, ?, ?, ?, ?, ?, s.seat_number, r.entry_fee_ars, 0, 0, ?, ? " +
      "FROM sa_rooms r CROSS JOIN seat_candidates s " +
      "WHERE r.room_id = ? AND r.phase NOT IN ('finished','cancelled') " +
      "AND (SELECT COUNT(*) FROM sa_room_entries WHERE room_id = r.room_id) < 48 " +
      "AND NOT EXISTS (SELECT 1 FROM sa_room_entries WHERE room_id = r.room_id AND seat_number = s.seat_number) " +
      "AND NOT EXISTS (SELECT 1 FROM sa_room_entries WHERE room_id = r.room_id AND free_fire_id = ?) " +
      "ORDER BY s.seat_number LIMIT 1 RETURNING seat_number"
    ).bind(entryId, freeFireId, nickname, whatsapp, mpAlias, instagramUsername, now, now, roomId, freeFireId)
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
    if (room.phase === "finished" || room.phase === "cancelled") return manualFail("ROOM_LOCKED", "Esta sala ya no admite jugadores.", 409, cors);
    return manualFail("REGISTRATION_CLOSED", "No se pudo cargar el jugador. Revisá la sala e intentá otra vez.", 409, cors);
  }
  const entry = await env.DB.prepare(
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, instagram_username, seat_number, entry_fee_ars, " +
    "kills, amount_ars, registered_at, updated_at FROM sa_room_entries WHERE entry_id = ?"
  ).bind(entryId).first<ManualEntryRow>();
  // Keep a reusable admin profile for future rooms without restoring player login.
  // Existing PIN hashes and device sessions are intentionally untouched.
  try {
    await env.DB.prepare(
      "INSERT INTO sa_players (free_fire_id, nickname, whatsapp, mp_alias, instagram_username, share_contact, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, 0, ?) " +
      "ON CONFLICT(free_fire_id) DO UPDATE SET nickname = excluded.nickname, " +
      "whatsapp = excluded.whatsapp, mp_alias = excluded.mp_alias, instagram_username = excluded.instagram_username, updated_at = excluded.updated_at"
    ).bind(freeFireId, nickname, whatsapp, mpAlias, instagramUsername, now).run();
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
    "Instagram: " + (instagramUsername ? "@" + instagramUsername : "No cargado"),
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
  if (room.phase === "cancelled") return manualFail("ROOM_CANCELLED", "No se pueden editar resultados de una sala dada de baja.", 409, cors);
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
    "SELECT entry_id, room_id, free_fire_id, nickname, whatsapp, mp_alias, instagram_username, seat_number, entry_fee_ars, " +
    "kills, amount_ars, registered_at, updated_at FROM sa_room_entries WHERE entry_id = ?"
  ).bind(entryId).first<ManualEntryRow>();
  return manualJson(entry, 200, cors);
}

async function changeManualRoomPhase(request:Request,url:URL,env:ManualEnv,cors:Headers):Promise<Response>{
 const id=url.pathname.split("/")[4]??"",body=await manualBody(request),phase=typeof body?.phase==="string"?body.phase:"";
 if(!["published","playing","processing_payments","finished","cancelled"].includes(phase))return manualFail("INVALID_ROOM_PHASE","El estado solicitado no es válido.",400,cors);
 const exists=await env.DB.prepare("SELECT room_id FROM sa_rooms WHERE room_id=?").bind(id).first();
 if(!exists)return manualFail("ROOM_NOT_FOUND","No encontramos esa sala.",404,cors);
 const now=new Date().toISOString();
 await env.DB.prepare("UPDATE sa_rooms SET phase=?,registration_open=CASE WHEN ? IN ('finished','cancelled') THEN 0 ELSE registration_open END,finished_at=CASE WHEN ?='finished' THEN COALESCE(finished_at,?) ELSE NULL END,updated_at=? WHERE room_id=?").bind(phase,phase,phase,now,now,id).run();
 return getAdminRooms(env,cors);
}

async function updateManualRoom(request:Request,url:URL,env:ManualEnv,cors:Headers):Promise<Response>{
 const id=url.pathname.split("/")[4]??"",body=await manualBody(request);
 if(!body)return manualFail("INVALID_BODY","Revisá los datos de la sala.",400,cors);
 const exists=await env.DB.prepare("SELECT room_id FROM sa_rooms WHERE room_id=?").bind(id).first();
 if(!exists)return manualFail("ROOM_NOT_FOUND","No encontramos esa sala.",404,cors);
 const sets:string[]=[],values:(string|number|null)[]=[];
 if(Object.prototype.hasOwnProperty.call(body,"name")){
  const name=typeof body.name==="string"?body.name.trim():"";
  if(!name||name.length>80)return manualFail("INVALID_ROOM_NAME","Ingresá un nombre de hasta 80 caracteres.",400,cors);
  sets.push("room_name=?");values.push(name);
 }
 if(Object.prototype.hasOwnProperty.call(body,"startAt")){
  const date=new Date(String(body.startAt??""));if(!Number.isFinite(date.getTime()))return manualFail("INVALID_ROOM_DATE","Ingresá una fecha y hora válidas.",400,cors);
  sets.push("starts_at=?");values.push(date.toISOString());
 }
 if(Object.prototype.hasOwnProperty.call(body,"youtubeUrl")){
  const video=parseManualYoutubeId(body.youtubeUrl);if(video===false)return manualFail("INVALID_YOUTUBE_URL","Pegá un enlace válido de YouTube o dejalo vacío.",400,cors);
  sets.push("youtube_video_id=?");values.push(video);
 }
 if(Object.prototype.hasOwnProperty.call(body,"entryFeeArs")){
  const fee=Number(body.entryFeeArs);if(!Number.isSafeInteger(fee)||fee<0||fee>100000000)return manualFail("INVALID_ENTRY_FEE","El valor de inscripción no es válido.",400,cors);
  sets.push("entry_fee_ars=?");values.push(fee);
 }
 let reward:number|undefined;
 if(Object.prototype.hasOwnProperty.call(body,"rewardPerKillArs")){
  reward=Number(body.rewardPerKillArs);if(!Number.isSafeInteger(reward)||reward<0||reward>100000000)return manualFail("INVALID_KILL_REWARD","El valor por kill no es válido.",400,cors);
  sets.push("reward_per_kill_ars=?");values.push(reward);
 }
 if(Object.prototype.hasOwnProperty.call(body,"registrationOpen")){
  if(typeof body.registrationOpen!=="boolean")return manualFail("INVALID_REGISTRATION_STATE","El estado de inscripción no es válido.",400,cors);
  sets.push("registration_open=?");values.push(body.registrationOpen?1:0);
 }
 if(!sets.length)return manualFail("INVALID_ROOM_UPDATE","No hay cambios para guardar.",400,cors);
 const now=new Date().toISOString();sets.push("updated_at=?");values.push(now);values.push(id);
 const update=env.DB.prepare("UPDATE sa_rooms SET "+sets.join(",")+" WHERE room_id=?").bind(...values);
 if(reward!==undefined){
  const current=await env.DB.prepare("SELECT COALESCE(MAX(kills),0) AS max_kills FROM sa_room_entries WHERE room_id=?").bind(id).first<{max_kills:number}>();
  if(Number(current?.max_kills??0)*reward>100000000)return manualFail("PAYOUT_LIMIT_EXCEEDED","Ese valor por kill supera el límite de premios de la sala. Bajá el valor o revisá las kills cargadas.",400,cors);
  await env.DB.batch([update,env.DB.prepare("UPDATE sa_room_entries SET amount_ars=kills*?,updated_at=? WHERE room_id=?").bind(reward,now,id)]);
 }else await update.run();
 return getAdminRooms(env,cors);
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
    "SELECT r.room_id, r.room_name, r.starts_at, r.youtube_video_id, r.phase, r.registration_open, r.entry_fee_ars, " +
    "r.reward_per_kill_ars, r.created_at, r.updated_at, r.finished_at, " +
    "(SELECT COUNT(*) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS registered_count, " +
    "(SELECT COALESCE(SUM(kills), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_kills, " +
    "(SELECT COALESCE(SUM(amount_ars), 0) FROM sa_room_entries e WHERE e.room_id = r.room_id) AS total_payout_ars " +
    "FROM sa_rooms r WHERE r.phase NOT IN ('finished','cancelled') ORDER BY CASE WHEN r.phase = 'playing' THEN 0 WHEN r.phase = 'processing_payments' THEN 1 ELSE 2 END, " +
    "CASE WHEN r.phase = 'published' THEN r.starts_at END ASC, r.created_at DESC LIMIT ? OFFSET ?"
  ).bind(pageSize + 1, offset).all<ManualRoomRow>();
  const fetchedRooms = result.results ?? [];
  const hasMore = fetchedRooms.length > pageSize;
  const rooms = fetchedRooms.slice(0, pageSize);
  const entries = await loadEntries(env, rooms.map(room => room.room_id), true);

  return manualJson({
    rooms: rooms.map(room => manualRoomDto(room, entries.get(room.room_id) ?? [], true)),
    page: { offset, limit: pageSize, hasMore, nextOffset: offset + rooms.length },
    serverTime: new Date().toISOString()
  }, 200, cors);
}

async function searchAdminPlayers(url:URL,env:ManualEnv,cors:Headers):Promise<Response>{
 let q=(url.searchParams.get("q")??"").replace(/\D/g,"");if(q.startsWith("549")&&q.length>10)q=q.slice(3);
 if(q.length<3||q.length>32)return manualFail("INVALID_SEARCH","Ingresá al menos 3 números de ID o WhatsApp.",400,cors);
 const r=await env.DB.prepare("SELECT free_fire_id,nickname,whatsapp,mp_alias,instagram_username FROM sa_players WHERE free_fire_id LIKE ? OR whatsapp LIKE ? ORDER BY updated_at DESC LIMIT 20").bind(q+"%",q+"%").all<{free_fire_id:string;nickname:string|null;whatsapp:string|null;mp_alias:string|null;instagram_username:string|null}>();
 return manualJson({players:(r.results??[]).map(p=>({freeFireId:p.free_fire_id,nickname:p.nickname??"",whatsapp:p.whatsapp??"",instagramUsername:p.instagram_username??"",mpAlias:p.mp_alias??""}))},200,cors);
}
async function readAdminSettings(env:ManualEnv,cors:Headers):Promise<Response>{
 const r=await env.DB.prepare("SELECT setting_value FROM sa_app_settings WHERE setting_key='registration_whatsapp'").first<{setting_value:string}>();
 return manualJson({registrationWhatsapp:r?.setting_value??"5492617177417"},200,cors);
}
async function writeAdminSettings(request:Request,env:ManualEnv,cors:Headers):Promise<Response>{
 const body=await manualBody(request),number=typeof body?.registrationWhatsapp==="string"?body.registrationWhatsapp.replace(/\D/g,""):"";
 if(!/^549\d{10}$/.test(number))return manualFail("INVALID_WHATSAPP_DESTINATION","Ingresá el WhatsApp con código de país. Ejemplo: 5492617177417.",400,cors);
 const now=new Date().toISOString();
 await env.DB.prepare("INSERT INTO sa_app_settings(setting_key,setting_value,updated_at) VALUES('registration_whatsapp',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(number,now).run();
 return manualJson({registrationWhatsapp:number},200,cors);
}
async function savePublicProfile(request:Request,env:ManualEnv,cors:Headers):Promise<Response>{
 const body=await manualBody(request);
 if(!body)return manualFail("INVALID_BODY","Revisá los datos e intentá otra vez.",400,cors);

 const nickname=parseFreeFireNickname(body.nickname);
 const id=typeof body.freeFireId==="string"?body.freeFireId.trim():"";
 const whatsapp=typeof body.whatsapp==="string"?body.whatsapp.replace(/\D/g,""):"";
 const alias=typeof body.mpAlias==="string"?body.mpAlias.trim():"";
 const instagramUsername=parseInstagramUsername(body.instagramUsername);

 if(instagramUsername===false)return manualFail("INVALID_INSTAGRAM","Ingresá un usuario de Instagram válido: letras, números, puntos o guion bajo, hasta 30 caracteres. Podés escribirlo con o sin @.",400,cors);
 if(nickname===null)return manualFail("INVALID_NICKNAME","El nickname debe tener entre 1 y 80 caracteres Unicode. Se admiten símbolos, emojis y caracteres invisibles.",400,cors);
 if(!/^\d{1,32}$/.test(id))return manualFail("INVALID_FREE_FIRE_ID","La ID debe contener entre 1 y 32 números.",400,cors);
 if(!/^\d{10}$/.test(whatsapp))return manualFail("INVALID_WHATSAPP","El WhatsApp debe tener exactamente 10 dígitos, sin prefijo.",400,cors);
 if(!alias||alias.length>80)return manualFail("INVALID_MP_ALIAS","Ingresá un alias de Mercado Pago válido.",400,cors);

 try{
  const existing=await env.DB.prepare(
   "SELECT whatsapp,mp_alias,auth_pin_hash FROM sa_players WHERE free_fire_id=? LIMIT 1"
  ).bind(id).first<{whatsapp:string|null;mp_alias:string|null;auth_pin_hash:string|null}>();

  if(existing?.auth_pin_hash){
   return manualFail("PROFILE_PROTECTED","Esta ID tiene un perfil protegido. Contactá a administración para actualizarlo.",409,cors);
  }

  let currentContact=existing;
  if(!currentContact?.whatsapp||!currentContact?.mp_alias){
   const roomContact=await env.DB.prepare(
    "SELECT e.whatsapp,e.mp_alias FROM sa_room_entries e JOIN sa_rooms r ON r.room_id=e.room_id " +
    "WHERE e.free_fire_id=? AND r.phase='published' ORDER BY r.starts_at ASC LIMIT 1"
   ).bind(id).first<{whatsapp:string|null;mp_alias:string|null}>();

   if(roomContact){
    currentContact={
     whatsapp:currentContact?.whatsapp??roomContact.whatsapp,
     mp_alias:currentContact?.mp_alias??roomContact.mp_alias,
     auth_pin_hash:currentContact?.auth_pin_hash??null
    };
   }
  }

  if(currentContact&&(
   (currentContact.whatsapp&&currentContact.whatsapp!==whatsapp)||
   (currentContact.mp_alias&&currentContact.mp_alias!==alias)
  )){
   return manualFail("PROFILE_DATA_MISMATCH","Esa ID ya tiene datos guardados. Para actualizar el perfil, ingresá el mismo WhatsApp y alias que figuran actualmente. Si alguno cambió, contactá a administración.",409,cors);
  }

  const ip=request.headers.get("CF-Connecting-IP")??"unknown";
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("sa-profile:"+ip));
  const key=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,"0")).join("");
  const window=Math.floor(Date.now()/3600000);
  const rate=await env.DB.prepare(
   "INSERT INTO sa_auth_rate_limits(rate_key,window_start,attempts) VALUES(?,?,1) " +
   "ON CONFLICT(rate_key) DO UPDATE SET attempts=CASE WHEN window_start=excluded.window_start THEN attempts+1 ELSE 1 END," +
   "window_start=excluded.window_start RETURNING attempts"
  ).bind(key,window).first<{attempts:number}>();

  if(Number(rate?.attempts??0)>12){
   return manualFail("PROFILE_RATE_LIMIT","Alcanzaste el límite de intentos. Probá más tarde.",429,cors);
  }

  const now=new Date().toISOString();
  const writes=await env.DB.batch([
   env.DB.prepare(
    "INSERT INTO sa_players(free_fire_id,nickname,whatsapp,mp_alias,instagram_username,share_contact,updated_at) " +
    "VALUES(?,?,?,?,?,1,?) ON CONFLICT(free_fire_id) DO UPDATE SET nickname=excluded.nickname," +
    "whatsapp=excluded.whatsapp,mp_alias=excluded.mp_alias,instagram_username=excluded.instagram_username," +
    "share_contact=1,updated_at=excluded.updated_at WHERE sa_players.auth_pin_hash IS NULL"
   ).bind(id,nickname,whatsapp,alias,instagramUsername,now),
   env.DB.prepare(
    "UPDATE sa_room_entries SET nickname=?,whatsapp=?,mp_alias=?,instagram_username=?,updated_at=? " +
    "WHERE free_fire_id=? AND room_id IN (SELECT room_id FROM sa_rooms WHERE phase='published') " +
    "AND EXISTS (SELECT 1 FROM sa_players WHERE free_fire_id=? AND auth_pin_hash IS NULL)"
   ).bind(nickname,whatsapp,alias,instagramUsername,now,id,id)
  ]);

  if(Number(writes[0]?.meta?.changes??0)!==1){
   return manualFail("PROFILE_PROTECTED","Esta ID tiene un perfil protegido. Contactá a administración para actualizarlo.",409,cors);
  }

  const updatedEntries=Number(writes[1]?.meta?.changes??0);
  return manualJson({saved:true,updatedEntries},200,cors);
 }catch(error){
  console.error("No se pudo guardar el perfil del jugador:",error);
  return manualFail("PROFILE_SAVE_FAILED","No pudimos guardar tus datos. No se modificó la inscripción. Intentá nuevamente.",503,cors);
 }
}
async function cancelRoom(id:string,env:ManualEnv,cors:Headers):Promise<Response>{
 const now=new Date().toISOString(),r=await env.DB.prepare("UPDATE sa_rooms SET phase='cancelled',registration_open=0,updated_at=? WHERE room_id=? AND phase<>'cancelled'").bind(now,id).run();
 if(Number(r.meta.changes??0)!==1)return manualFail("ROOM_NOT_FOUND","No encontramos una sala activa para dar de baja.",404,cors);
 return manualJson({cancelled:true,historyPreserved:true},200,cors);
}
async function removeRoomPlayer(roomId:string,entryId:string,env:ManualEnv,cors:Headers):Promise<Response>{
 const r=await env.DB.prepare("DELETE FROM sa_room_entries WHERE room_id=? AND entry_id=?").bind(roomId,entryId).run();
 if(Number(r.meta.changes??0)!==1)return manualFail("ENTRY_NOT_FOUND","No encontramos ese jugador en la sala.",404,cors);
 return manualJson({deleted:true,profilePreserved:true},200,cors);
}

export async function handleManualPublic(request:Request,url:URL,env:ManualEnv,cors:Headers):Promise<Response|null>{
 if(request.method==="GET"&&url.pathname==="/v2/rooms"&&url.search==="")return getPublicRooms(env,cors);
 if(request.method==="POST"&&url.pathname==="/v2/player/profile")return savePublicProfile(request,env,cors);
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
    "SELECT nickname, whatsapp, instagram_username, kills, amount_ars FROM sa_room_entries " +
    "WHERE room_id = ? ORDER BY amount_ars DESC, kills DESC, nickname COLLATE NOCASE LIMIT 48"
  ).bind(roomId).all<{ nickname: string; whatsapp: string | null; instagram_username: string | null; kills:number; amount_ars:number }>();
  return manualJson({
    players: (result.results ?? []).map((entry,index) => ({
      rank:index+1,
      nickname:entry.nickname,
      whatsappUrl:/^\d{10}$/.test(entry.whatsapp ?? "") ? "https://wa.me/549"+entry.whatsapp : null,
      instagramUrl:manualInstagramUrl(entry.instagram_username),
      kills:Number(entry.kills),
      amountArs:Number(entry.amount_ars)
    }))
  }, 200, cors, "public, max-age=8, s-maxage=12, stale-while-revalidate=20");
}

export async function handleManualAdmin(request:Request,url:URL,env:ManualEnv,cors:Headers,ctx:ExecutionContext):Promise<Response|null>{
 if(url.pathname==="/v2/admin/rooms"&&request.method==="GET"){
  const raw=url.searchParams.get("offset"),offset=raw===null?0:Number(raw);
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000)return manualFail("INVALID_PAGE","No pudimos cargar las salas activas.",400,cors);
  return getAdminRooms(env,cors,offset);
 }
 if(url.pathname==="/v2/admin/rooms"&&request.method==="POST")return createManualRoom(request,env,cors);
 if(url.pathname==="/v2/admin/players/search"&&request.method==="GET")return searchAdminPlayers(url,env,cors);
 if(url.pathname==="/v2/admin/settings"&&request.method==="GET")return readAdminSettings(env,cors);
 if(url.pathname==="/v2/admin/settings"&&request.method==="PUT")return writeAdminSettings(request,env,cors);
 const playerDelete=url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/entries\/([0-9a-f-]{36})$/i);
 if(playerDelete&&request.method==="DELETE")return removeRoomPlayer(playerDelete[1],playerDelete[2],env,cors);
 const room=url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})$/i);
 if(room&&request.method==="DELETE")return cancelRoom(room[1],env,cors);
 if(room&&request.method==="PUT")return updateManualRoom(request,url,env,cors);
 const entries=url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/entries$/i);
 if(entries&&request.method==="POST")return addManualEntry(request,url,env,cors,ctx);
 const kills=url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/entries\/([0-9a-f-]{36})\/kills$/i);
 if(kills&&request.method==="PUT")return updateManualKills(request,url,env,cors);
 const phase=url.pathname.match(/^\/v2\/admin\/rooms\/([0-9a-f-]{36})\/phase$/i);
 if(phase&&request.method==="POST")return changeManualRoomPhase(request,url,env,cors);
 return null;
}
