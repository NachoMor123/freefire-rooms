export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_PUBLIC_CHAT_ID?: string;
  APP_ORIGIN?: string;
}

export interface ProfileSavedNotification {
  freeFireId: string;
  nickname: string;
  whatsapp: string;
  mpAlias: string;
  updated: boolean;
}

export interface RegistrationNotification {
  seatNumber: number;
  registeredCount: number;
  freeFireId: string;
  nickname: string;
}

export interface RoomScheduleNotification {
  startAt: string;
  registrationOpensAt: string;
  registrationOpenBeforeMinutes: number;
  rescheduled?: boolean;
}

export type RoomStateEvent = "finished";

function seatLabel(seatNumber: number): string {
  return String(seatNumber).padStart(2, "0");
}

function argentinaDateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "A confirmar";
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

async function sendTelegramMessage(
  env: TelegramEnv,
  chatId: string | undefined,
  message: string
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !chatId) return;

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(8_000)
    }
  );

  const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    throw new Error(`Telegram respondió HTTP ${response.status}: ${result?.description ?? "sendMessage failed"}`);
  }
}

async function sendToConfiguredChats(env: TelegramEnv, message: string): Promise<void> {
  const tasks: Promise<void>[] = [];
  if (env.TELEGRAM_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, message));
  if (env.TELEGRAM_PUBLIC_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_PUBLIC_CHAT_ID, message));
  if (!tasks.length) {
    console.info("No hay destinos de Telegram configurados.");
    return;
  }
  await Promise.all(tasks);
}

export async function notifyProfileSaved(
  env: TelegramEnv,
  profile: ProfileSavedNotification
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.info("Telegram privado no está configurado; se omite la notificación.");
    return;
  }

  const message = [
    profile.updated ? "🟡 PERFIL ACTUALIZADO" : "🟢 NUEVO PERFIL",
    `🎮 Nickname: ${profile.nickname}`,
    `🆔 ID Free Fire: ${profile.freeFireId}`,
    `📱 WhatsApp: ${profile.whatsapp}`,
    `💳 Alias MP: ${profile.mpAlias}`
  ].join("\n");

  await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, message);
}

export async function notifyRegistration(
  env: TelegramEnv,
  registration: RegistrationNotification
): Promise<void> {
  const seat = seatLabel(registration.seatNumber);
  const full = registration.registeredCount >= 48;

  const privateMessage = [
    "🟢 PAGO CONFIRMADO",
    `🪑 Lugar: ${seat}/48`,
    `👥 Confirmados: ${registration.registeredCount}/48`,
    `🎮 Jugador: ${registration.nickname}`,
    `🆔 ID: ${registration.freeFireId}`,
    "💰 Importe: $1.400 ARS",
    "✅ Mercado Pago aprobó y acreditó el pago."
  ].join("\n");

  const publicMessage = full
    ? [
        "🔴 SALA COMPLETA",
        `🪑 Último lugar: ${seat}/48`,
        `🎮 Jugador: ${registration.nickname}`,
        "⛔ Inscripciones cerradas."
      ].join("\n")
    : [
        "🟢 NUEVO LUGAR CONFIRMADO",
        `🪑 Lugar: ${seat}/48`,
        `🎮 Jugador: ${registration.nickname}`,
        `👥 Confirmados: ${registration.registeredCount}/48`
      ].join("\n");

  const tasks: Promise<void>[] = [];
  if (env.TELEGRAM_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, privateMessage));
  if (env.TELEGRAM_PUBLIC_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_PUBLIC_CHAT_ID, publicMessage));
  if (!tasks.length) console.info("No hay destinos de Telegram configurados para la inscripción.");
  await Promise.all(tasks);
}

export async function notifyRoomScheduled(
  env: TelegramEnv,
  schedule: RoomScheduleNotification
): Promise<void> {
  const message = [
    "🇦🇷 SALAS ARGENTINA",
    schedule.rescheduled ? "📅 SALA REPROGRAMADA" : "📅 PRÓXIMA SALA PROGRAMADA",
    "🎮 SOLO · BERMUDA",
    `🕒 Inicio: ${argentinaDateTime(schedule.startAt)}`,
    `🔓 Inscripciones: ${argentinaDateTime(schedule.registrationOpensAt)}`,
    "🔒 Todavía no se puede pagar."
  ].join("\n");

  await sendToConfiguredChats(env, message);
}

export async function notifyRegistrationOpen(
  env: TelegramEnv,
  schedule: RoomScheduleNotification,
  registeredCount: number
): Promise<void> {
  const appUrl = (env.APP_ORIGIN || "https://salas-argentina.pages.dev").replace(/\/$/, "");
  const available = Math.max(0, 48 - Math.min(48, registeredCount));
  const message = [
    "🇦🇷 SALAS ARGENTINA",
    "🟢 INSCRIPCIONES ABIERTAS",
    "🎮 SOLO · BERMUDA",
    `🪑 Lugares disponibles: ${available}/48`,
    "💰 Inscripción: $1.400 ARS",
    `🕒 Inicio: ${argentinaDateTime(schedule.startAt)}`,
    appUrl
  ].join("\n");

  await sendToConfiguredChats(env, message);
}

export async function notifyRoomState(
  env: TelegramEnv,
  event: RoomStateEvent
): Promise<void> {
  const message = event === "finished"
    ? "🏁 SALA FINALIZADA\nLa jornada terminó."
    : "";
  if (message) await sendToConfiguredChats(env, message);
}
