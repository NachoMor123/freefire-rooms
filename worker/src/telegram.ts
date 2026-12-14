export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface NewPlayerNotification {
  email: string;
  nickname: string;
  gameId: string;
}

export interface PaymentConfirmedNotification extends NewPlayerNotification {
  roomName: string;
  seatNumber: number;
  amountArs: number;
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

async function sendMessage(env: TelegramEnv, text: string): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.info("Telegram no configurado; se omite el aviso.");
    return;
  }

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Telegram API respondió HTTP ${response.status}`);
  }
}

export function notifyPlayerRegistered(
  env: TelegramEnv,
  player: NewPlayerNotification
): Promise<void> {
  const message = [
    "🟢 <b>Nuevo jugador registrado</b>",
    "",
    `📧 Correo: ${escapeHtml(player.email)}`,
    `🎮 Nickname: ${escapeHtml(player.nickname)}`,
    `🆔 ID Free Fire: <code>${escapeHtml(player.gameId)}</code>`,
    "",
    "El perfil quedó guardado correctamente."
  ].join("\n");

  return sendMessage(env, message);
}

/**
 * Call this only after a trusted payment webhook has been verified and the
 * corresponding registration has been committed as confirmed in D1.
 */
export function notifyPaymentConfirmed(
  env: TelegramEnv,
  payment: PaymentConfirmedNotification
): Promise<void> {
  const message = [
    "💰 <b>Inscripción confirmada</b>",
    "",
    `🏆 Sala: ${escapeHtml(payment.roomName)}`,
    `🎮 Jugador: ${escapeHtml(payment.nickname)}`,
    `🆔 ID Free Fire: <code>${escapeHtml(payment.gameId)}</code>`,
    `📧 Correo: ${escapeHtml(payment.email)}`,
    `🔢 Lugar: ${payment.seatNumber}`,
    `💵 Importe: $${payment.amountArs.toLocaleString("es-AR")}`,
    "",
    "Pago verificado y registro confirmado en D1."
  ].join("\n");

  return sendMessage(env, message);
}
