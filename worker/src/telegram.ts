export interface TelegramEnv {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface ProfileSavedNotification {
  freeFireId: string;
  nickname: string;
  whatsapp: string;
  mpAlias: string;
  updated: boolean;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] ?? character);
}

export async function notifyProfileSaved(
  env: TelegramEnv,
  profile: ProfileSavedNotification
): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    console.info("Telegram no está configurado; se omite la notificación.");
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

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: message,
        parse_mode: "HTML",
        disable_web_page_preview: true
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Telegram respondió HTTP ${response.status}`);
  }
}
