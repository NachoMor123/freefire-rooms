export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_PUBLIC_CHAT_ID?: string;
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

export type RoomStateEvent = "published" | "finished";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

function seatLabel(seatNumber: number): string {
  return String(seatNumber).padStart(2, "0");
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
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    }
  );

  const result = await response.json().catch(() => null) as { ok?: boolean; description?: string } | null;
  if (!response.ok || !result?.ok) {
    throw new Error(`Telegram respondió HTTP ${response.status}: ${result?.description ?? "sendMessage failed"}`);
  }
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
    profile.updated ? "🟡 <b>Perfil actualizado</b>" : "🟢 <b>Nuevo perfil registrado</b>",
    "",
    `🎮 Nickname: ${escapeHtml(profile.nickname)}`,
    `🆔 ID Free Fire: <code>${escapeHtml(profile.freeFireId)}</code>`,
    `📱 WhatsApp: ${escapeHtml(profile.whatsapp)}`,
    `💳 Alias Mercado Pago: <code>${escapeHtml(profile.mpAlias)}</code>`,
    "",
    "Perfil guardado en D1."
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
    "🟢 <b>NUEVA INSCRIPCIÓN CONFIRMADA</b>",
    "",
    `🪑 Lugar reservado: <b>${seat}/48</b>`,
    `👥 Reservas confirmadas: <b>${registration.registeredCount}/48</b>`,
    `🎮 Jugador: ${escapeHtml(registration.nickname)}`,
    `🆔 ID Free Fire: <code>${escapeHtml(registration.freeFireId)}</code>`,
    `💰 Importe: <b>$1.400 ARS</b>`,
    "",
    `📍 Este es tu lugar para ocupar dentro de la sala del juego: <b>${seat}</b>.`,
    "Usá este número al ingresar para que podamos ubicarte rápido y verificar que sos vos.",
    "",
    "✅ Pago aprobado y acreditado por Mercado Pago."
  ].join("\n");

  const publicMessage = full
    ? [
        "🔴 <b>SALA COMPLETA</b>",
        "",
        `🪑 Lugar <b>${seat}/48</b> ocupado.`,
        `🎮 Jugador: <b>${escapeHtml(registration.nickname)}</b>`,
        `👥 Ocupación: <b>${registration.registeredCount}/48</b>`,
        "⛔ Cupos cerrados."
      ].join("\n")
    : [
        "🟢 <b>NUEVA RESERVA CONFIRMADA</b>",
        "",
        `🪑 Lugar reservado <b>${seat}/48</b>`,
        `🎮 Jugador: <b>${escapeHtml(registration.nickname)}</b>`,
        `👥 Reservas confirmadas: <b>${registration.registeredCount}/48</b>`,
        `📍 Este es tu lugar para ocupar dentro de la sala del juego: <b>${seat}</b>.`,
        "Usá este número al ingresar para que podamos ubicarte rápido y verificar que sos vos.",
        "✅ Cupos abiertos."
      ].join("\n");

  const tasks: Promise<void>[] = [];
  if (env.TELEGRAM_CHAT_ID) {
    tasks.push(sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, privateMessage));
  }
  if (env.TELEGRAM_PUBLIC_CHAT_ID) {
    tasks.push(sendTelegramMessage(env, env.TELEGRAM_PUBLIC_CHAT_ID, publicMessage));
  }
  if (!tasks.length) {
    console.info("No hay destinos de Telegram configurados para la inscripción.");
    return;
  }
  await Promise.all(tasks);
}

export async function notifyRoomState(
  env: TelegramEnv,
  event: RoomStateEvent
): Promise<void> {
  const messages: Record<RoomStateEvent, { title: string; detail: string }> = {
    published: {
      title: "🟢 <b>SALA PUBLICADA</b>",
      detail: "Inscripciones abiertas. Cupos: 0/48."
    },
    finished: {
      title: "💳 <b>PROCESANDO PAGOS</b>",
      detail: "La sala finalizó. Los pagos están en proceso."
    }
  };
  const selected = messages[event];
  const message = [selected.title, "", selected.detail].join("\n");
  const tasks: Promise<void>[] = [];
  if (env.TELEGRAM_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, message));
  if (env.TELEGRAM_PUBLIC_CHAT_ID) tasks.push(sendTelegramMessage(env, env.TELEGRAM_PUBLIC_CHAT_ID, message));
  if (!tasks.length) {
    console.info("No hay destinos de Telegram configurados para el estado de sala.");
    return;
  }
  await Promise.all(tasks);
}
