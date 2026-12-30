export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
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

export interface EarningAnnouncementNotification {
  freeFireId: string;
  nickname: string;
  seatNumber: number;
  amountArs: number;
}

export interface RoomScheduleNotification {
  startAt: string;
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

async function sendAdminMessage(env: TelegramEnv, message: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.info("Telegram privado no configurado; se omite el aviso administrativo.");
    return;
  }
  const response = await fetch(
    "https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: message,
        disable_web_page_preview: true
      }),
      signal: AbortSignal.timeout(7_000)
    }
  );
  const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    throw new Error("Telegram privado respondió HTTP " + response.status + ": " + (result?.description ?? "sendMessage failed"));
  }
}

export async function notifyProfileSaved(env: TelegramEnv, profile: ProfileSavedNotification): Promise<void> {
  await sendAdminMessage(env, [
    profile.updated ? "🟡 PERFIL ACTUALIZADO" : "🟢 NUEVO PERFIL",
    "🎮 Nickname: " + profile.nickname,
    "🆔 ID Free Fire: " + profile.freeFireId,
    "📱 WhatsApp: " + profile.whatsapp,
    "💳 Alias MP: " + profile.mpAlias
  ].join("\n"));
}

export async function notifyRegistration(env: TelegramEnv, registration: RegistrationNotification): Promise<void> {
  await sendAdminMessage(env, [
    "🟢 INSCRIPCIÓN CONFIRMADA",
    "🪑 Lugar: " + seatLabel(registration.seatNumber) + "/48",
    "👥 Jugadores: " + registration.registeredCount + "/48",
    "🎮 Jugador: " + registration.nickname,
    "🆔 ID Free Fire: " + registration.freeFireId
  ].join("\n"));
}

export async function notifyRoomScheduled(env: TelegramEnv, schedule: RoomScheduleNotification): Promise<void> {
  const appUrl = (env.APP_ORIGIN || "https://salas-argentina.pages.dev").replace(/\/$/, "");
  await sendAdminMessage(env, [
    schedule.rescheduled ? "📅 SALA REPROGRAMADA" : "🟢 SALA PUBLICADA",
    "🕒 Inicio: " + argentinaDateTime(schedule.startAt),
    appUrl
  ].join("\n"));
}

export async function notifyRoomState(env: TelegramEnv, _event: RoomStateEvent): Promise<void> {
  await sendAdminMessage(env, "🏁 SALA FINALIZADA. La jornada pasó a procesamiento administrativo.");
}

export async function notifyEarningAnnouncement(env: TelegramEnv, earning: EarningAnnouncementNotification): Promise<void> {
  const amount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 }).format(earning.amountArs);
  await sendAdminMessage(env, [
    "🏁 RESULTADO REGISTRADO",
    "🎮 Jugador: " + earning.nickname,
    "🆔 ID Free Fire: " + earning.freeFireId,
    "🪑 Lugar: " + seatLabel(earning.seatNumber) + "/48",
    "💰 Importe: $" + amount + " ARS"
  ].join("\n"));
}
