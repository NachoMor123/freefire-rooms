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
  credentialsPublished: boolean;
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
    "✅ Mercado Pago aprobó y acreditó el pago.",
    registration.credentialsPublished
      ? "🔐 ID Y CONTRASEÑA: YA PUBLICADAS. El jugador puede verlas en la app."
      : "🔒 CREDENCIALES PENDIENTES. Se mostrarán automáticamente en la app cuando administración las publique."
  ].join("\n");

  const publicMessage = full
    ? [
        "🔴 SALA COMPLETA",
        `🪑 Último lugar: ${seat}/48`,
        `🎮 Jugador: ${registration.nickname}`,
        registration.credentialsPublished
          ? "🔐 Credenciales disponibles para el jugador en la app."
          : "🔒 Credenciales pendientes de publicación."
      ].join("\n")
    : [
        "🟢 NUEVO LUGAR CONFIRMADO",
        `🪑 Lugar: ${seat}/48`,
        `🎮 Jugador: ${registration.nickname}`,
        `👥 Confirmados: ${registration.registeredCount}/48`,
        registration.credentialsPublished
          ? "🔐 Credenciales disponibles para el jugador en la app."
          : "🔒 Credenciales pendientes de publicación."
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
  const appUrl = (env.APP_ORIGIN || "https://salas-argentina.pages.dev").replace(/\/$/, "");
  const message = [
    "🇦🇷 SALAS ARGENTINA",
    schedule.rescheduled
      ? "📅 SALA REPROGRAMADA · INSCRIPCIONES ABIERTAS"
      : "🟢 SALA PUBLICADA · INSCRIPCIONES ABIERTAS",
    "🎮 SOLO · BERMUDA",
    "🪑 Capacidad: 48 jugadores.",
    `🕒 Inicio: ${argentinaDateTime(schedule.startAt)}`,
    "🔓 Podés reservar tu lugar desde ahora.",
    "🔐 Cuando se cree la sala, el ID y la contraseña aparecerán dentro de la app. Solo podrán verlos los jugadores inscriptos con su lugar confirmado.",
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

// One message per selected player is sent to the configured public Telegram group.
// The amount is an admin-recorded result, not a claim that a bank transfer was made.
export async function notifyEarningAnnouncement(
  env: TelegramEnv,
  earning: EarningAnnouncementNotification
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_PUBLIC_CHAT_ID) {
    throw new Error("TELEGRAM_PUBLIC_CHAT_NOT_CONFIGURED");
  }

  const amount = new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 0
  }).format(earning.amountArs);

  const message = [
    "🇦🇷 SALAS ARGENTINA",
    "🏁 RESULTADO VALIDADO",
    `🎮 Jugador: ${earning.nickname}`,
    `🆔 ID Free Fire: ${earning.freeFireId}`,
    `🪑 Lugar: ${seatLabel(earning.seatNumber)}/48`,
    `💰 RESULTADO REGISTRADO: $${amount} ARS`,
    "✅ Importe cargado y validado por administración.",
    "🔥 ¡Gracias por dejar todo en la partida!"
  ].join("\n");

  await sendTelegramMessage(env, env.TELEGRAM_PUBLIC_CHAT_ID, message);
}
