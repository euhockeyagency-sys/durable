const { createClient } = require("@supabase/supabase-js");
const { Resend } = require("resend");
const { telegramContactBlock } = require("./intake/telegram-contact");

function createServices(config, { telegramFetch = globalThis.fetch } = {}) {
  const supabase = config.applicationConfigured
    ? createClient(config.supabaseUrl, config.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
    : null;
  const resend = config.resendApiKey ? new Resend(config.resendApiKey) : null;

  return {
    supabase,
    async verifyTurnstile({ token, ip, idempotencyKey, action = "profile_application" }) {
      const body = new URLSearchParams({
        secret: config.turnstileSecretKey,
        response: token,
        idempotency_key: idempotencyKey
      });
      if (ip) body.set("remoteip", ip);
      const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        body,
        signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error(`Turnstile returned ${response.status}`);
      const result = await response.json();
      if (result.success && config.turnstileExpectedHostname && result.hostname !== config.turnstileExpectedHostname) {
        return { success: false, errorCodes: ["hostname-mismatch"] };
      }
      if (result.success && result.action !== action) {
        return { success: false, errorCodes: ["action-mismatch"] };
      }
      return { success: Boolean(result.success), errorCodes: result["error-codes"] || [] };
    },
    async sendEmail(application, text) {
      if (!resend) throw new Error("Resend is not configured");
      const result = await resend.emails.send({
        from: config.resendFrom,
        to: [config.notificationEmail],
        replyTo: application.email || undefined,
        subject: `Новая заявка ${application.reference_code}: ${application.player_name}`,
        text: text || notificationText(application)
      }, { idempotencyKey: `application-${application.id}-email` });
      if (result.error) throw new Error(result.error.message || "Resend delivery failed");
      return result.data?.id || null;
    },
    async sendTelegram(application, text) {
      const baseText = text || notificationText(application);
      const contact = telegramContactBlock(application);
      let privateChat = false;
      // Contact details must not be delivered to a group or channel. Verify
      // with Telegram before adding them; ordinary alerts still work if the
      // verification is unavailable.
      if (contact) {
        try {
          const check = await telegramFetch(`https://api.telegram.org/bot${config.telegramBotToken}/getChat`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: config.telegramChatId }),
            signal: AbortSignal.timeout(4000)
          });
          const chat = await check.json();
          privateChat = check.ok && chat.ok === true && chat.result?.type === "private"
            && String(chat.result.id) === String(config.telegramChatId).trim();
        } catch { /* preserve the original alert without personal contacts */ }
      }
      const message = privateChat ? `${contact}\n\n${baseText}`.slice(0, 3900) : baseText;
      const response = await telegramFetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: config.telegramChatId,
          text: message,
          disable_web_page_preview: true
        }),
        signal: AbortSignal.timeout(10_000)
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.description || `Telegram returned ${response.status}`);
      return String(result.result?.message_id || "") || null;
    },
    // WhatsApp Business Cloud API (official). Business-initiated messages need
    // an approved template; the card is shortened to template parameters and
    // the full card stays in the admin panel. Off unless all WHATSAPP_* are set.
    async sendWhatsApp(application) {
      if (!config.whatsappConfigured) throw new Error("WhatsApp is not configured");
      const category = application.assessment_override?.category || application.assessment?.category || "manual_review";
      const response = await fetch(`https://graph.facebook.com/${config.whatsappApiVersion}/${config.whatsappPhoneNumberId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.whatsappToken}` },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: config.whatsappTo,
          type: "template",
          template: {
            name: config.whatsappTemplate,
            language: { code: config.whatsappTemplateLanguage },
            components: [{ type: "body", parameters: [application.reference_code, application.player_name, category].map((t) => ({ type: "text", text: String(t).slice(0, 60) })) }]
          }
        }),
        signal: AbortSignal.timeout(10_000)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error?.message || `WhatsApp returned ${response.status}`);
      return result.messages?.[0]?.id || null;
    },
    async sendClubRequestEmail(clubRequest) {
      if (!resend) throw new Error("Resend is not configured");
      const result = await resend.emails.send({
        from: config.resendFrom,
        to: [config.notificationEmail],
        replyTo: clubRequest.email || undefined,
        subject: `Запрос клуба ${clubRequest.reference}: ${clubRequest.clubName}`,
        text: clubRequestText(clubRequest)
      }, { idempotencyKey: `club-request-${clubRequest.reference}-email` });
      if (result.error) throw new Error(result.error.message || "Resend delivery failed");
      return result.data?.id || null;
    },
    async sendClubRequestTelegram(clubRequest) {
      const response = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: config.telegramChatId,
          text: clubRequestText(clubRequest),
          disable_web_page_preview: true
        }),
        signal: AbortSignal.timeout(10_000)
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.description || `Telegram returned ${response.status}`);
      return String(result.result?.message_id || "") || null;
    }
  };
}

function notificationText(a) {
  const position = { forward: "Нападающий", defense: "Защитник", goalie: "Вратарь" }[a.position] || a.position;
  const locale = a.source?.locale === "en" ? "английская (com)" : "русская (ru)";
  const measurements = [
    a.height_cm !== null && a.height_cm !== undefined && a.height_cm !== "" ? `${a.height_cm} см` : null,
    a.weight_kg !== null && a.weight_kg !== undefined && a.weight_kg !== "" ? `${a.weight_kg} кг` : null
  ].filter(Boolean).join(" / ");
  const parent = [a.parent_name, a.parent_contact].filter(Boolean).join("; ");
  return [
    `Новая заявка ${a.reference_code} · версия сайта: ${locale}`,
    a.source?.intent ? `Тип заявки: ${a.source.intent}` : null,
    a.source?.source_page ? `Источник: ${a.source.source_page}` : null,
    `Игрок: ${a.player_name}, ${a.birth_year}`,
    `Позиция: ${position}${measurements ? `; ${measurements}` : ""}`,
    `Гражданство: ${a.citizenship}`,
    `Клуб: ${a.current_club}`,
    `Контакт: ${a.phone}${a.email ? `; ${a.email}` : ""}`,
    a.elite_prospects_url ? `Elite Prospects: ${a.elite_prospects_url}` : null,
    ...(a.video_urls || []).map((url, index) => `Видео ${index + 1}: ${url}`),
    parent && (a.is_minor || a.source?.applicant_type === "parent_guardian") ? `Родитель: ${parent}` : null,
    a.source?.calculator ? `Калькулятор (со слов игрока): ${calculatorSummary(a.source.calculator)}` : null,
    a.message ? `Комментарий: ${a.message}` : null
  ].filter(Boolean).join("\n");
}

function calculatorSummary(calculator) {
  const band = { top: "высшие дивизионы", mid: "2–3 дивизионы", low: "низшие дивизионы" }[calculator.band] || calculator.band;
  const leagues = calculator.leagues?.length ? `; лиги: ${calculator.leagues.join(", ")}` : "";
  return `${band}, балл ${calculator.score}${leagues}`;
}

function clubRequestText(request) {
  const locale = request.locale === "en" ? "English" : "Русский";
  return [
    `Новый запрос клуба ${request.reference} · ${locale}`,
    `Клуб: ${request.clubName}`,
    `Контактное лицо: ${request.contactName}`,
    `Контакты: ${[request.email, request.phone].filter(Boolean).join("; ")}`,
    `Страна/рынок: ${request.country}`,
    `Нужная позиция: ${request.positionNeeded}`,
    `Лига/уровень: ${request.level}`,
    `Запрос: ${request.message}`
  ].join("\n");
}

module.exports = { createServices, notificationText, calculatorSummary, clubRequestText };
