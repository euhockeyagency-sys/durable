const path = require("node:path");

// Only storage is required to accept an application. Captcha and notification
// channels are optional: each switches itself on as soon as its keys are set.
const REQUIRED_APPLICATION_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY"
];

// Resend's shared test sender. It may only deliver to the address the Resend
// account was registered with, which is exactly our notification recipient, so
// it works with zero DNS setup. Replace it with RESEND_FROM on a verified
// domain once eurohockeyagency.com has the DKIM/SPF records.
const DEFAULT_RESEND_FROM = "EHA Website <onboarding@resend.dev>";

function loadConfig(env = process.env) {
  const missingApplicationKeys = REQUIRED_APPLICATION_KEYS.filter((key) => !env[key]);
  // Consolidated single-domain model: the whole site lives on ONE primary
  // domain — English at the root, Russian under /ru/. The former Russian
  // domain (LEGACY_RU_HOST) is kept only as a 301 source so its already
  // indexed URLs move to the primary domain without losing search equity.
  // The default is the live domain, so a deploy is correct even before the
  // server .env is updated; PRIMARY_URL makes it explicit.
  const primaryUrl = (env.PRIMARY_URL || "https://eurohockeyagency.com").replace(/\/$/, "");
  const ruPrefix = "/" + (env.RU_PREFIX || "ru").replace(/^\/+|\/+$/g, "");
  const legacyRuHost = (env.LEGACY_RU_HOST || "eurohockeyagency.ru").trim().toLowerCase();
  let primaryHost = "";
  try { primaryHost = new URL(primaryUrl).host.toLowerCase(); } catch { /* leave empty */ }
  // The agent's own address is the single source of truth for where mail goes:
  // NOTIFICATION_EMAIL only has to be set when notifications should land
  // somewhere other than the public contact address.
  const contactEmail = env.CONTACT_EMAIL || env.NOTIFICATION_EMAIL || "privacy@eurohockeyagency.com";
  const notificationEmail = env.NOTIFICATION_EMAIL || env.CONTACT_EMAIL || "";
  const resendFrom = env.RESEND_FROM || DEFAULT_RESEND_FROM;
  // Turnstile's secret is read from TURNSTILE_SECRET, falling back to the
  // older TURNSTILE_SECRET_KEY so an environment set under either name keeps
  // the captcha working. Never inline the value — it only ever comes from env.
  const turnstileSecret = env.TURNSTILE_SECRET || env.TURNSTILE_SECRET_KEY || "";
  const telegramConfigured = Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
  const emailConfigured = Boolean(env.RESEND_API_KEY && resendFrom && notificationEmail);
  return {
    port: Number(env.PORT || 3000),
    publicDir: path.join(__dirname, "..", "public"),
    siteUrl: primaryUrl,
    primaryUrl,
    primaryHost,
    ruPrefix,
    legacyRuHost,
    // English is the root of the primary domain; Russian lives under /ru/.
    enUrl: primaryUrl,
    ruUrl: primaryUrl + ruPrefix,
    contactEmail,
    privacyPolicyVersion: env.PRIVACY_POLICY_VERSION || "2026-11-18",
    supabaseUrl: env.SUPABASE_URL || "",
    supabaseSecretKey: env.SUPABASE_SECRET_KEY || "",
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
    turnstileSecretKey: turnstileSecret,
    turnstileExpectedHostname: env.TURNSTILE_EXPECTED_HOSTNAME || "",
    telegramBotToken: env.TELEGRAM_BOT_TOKEN || "",
    telegramChatId: env.TELEGRAM_CHAT_ID || "",
    resendApiKey: env.RESEND_API_KEY || "",
    resendFrom,
    notificationEmail,
    trustProxy: env.TRUST_PROXY === "true" || /^\d+$/.test(env.TRUST_PROXY || "")
      ? (env.TRUST_PROXY === "true" ? 1 : Number(env.TRUST_PROXY))
      : false,
    applicationConfigured: missingApplicationKeys.length === 0,
    missingApplicationKeys,
    turnstileConfigured: Boolean(env.TURNSTILE_SITE_KEY && turnstileSecret),
    telegramConfigured,
    emailConfigured,
    // Player subscription to new club requests (src/club-needs-subscriptions.js).
    // Uses a SEPARATE bot from the agent notifications above. The public form
    // stays hidden until every piece is set AND CLUB_NEEDS_SUBSCRIPTIONS=on.
    clubNeedsBotToken: env.TELEGRAM_SUBSCRIBER_BOT_TOKEN || "",
    clubNeedsBotUsername: (env.TELEGRAM_SUBSCRIBER_BOT_USERNAME || "").replace(/^@/, ""),
    clubNeedsWebhookSecret: env.TELEGRAM_SUBSCRIBER_WEBHOOK_SECRET || "",
    clubNeedsSubscriptionsEnabled: env.CLUB_NEEDS_SUBSCRIPTIONS === "on"
      && Boolean(env.TELEGRAM_SUBSCRIBER_BOT_TOKEN)
      && /^[A-Za-z0-9_]{5,32}$/.test((env.TELEGRAM_SUBSCRIBER_BOT_USERNAME || "").replace(/^@/, ""))
      && /^[A-Za-z0-9_-]{32,256}$/.test(env.TELEGRAM_SUBSCRIBER_WEBHOOK_SECRET || "")
      && missingApplicationKeys.length === 0,
    // Club requests are persisted to Supabase before notifying, exactly like
    // applications, so both notification channels AND storage must be ready
    // before the public form is enabled.
    clubRequestConfigured: telegramConfigured && emailConfigured && missingApplicationKeys.length === 0,
    // The admin view is protected by a password login (src/admin-auth.js). A
    // short or missing password disables the route entirely.
    adminPassword: env.ADMIN_PASSWORD || "",
    // Pages do not show information sources (owner decision 17.12.2026, src/hide-sources.js).
    // SHOW_SOURCES=on brings them back, e.g. for an internal fact check.
    hideSources: env.SHOW_SOURCES !== "on",
    // Intake automation. Elite Prospects data only via the official, licensed
    // API (organisation key); without it the form is filled in manually.
    eliteProspectsApiKey: env.EP_API_KEY || "",
    eliteProspectsConfigured: Boolean(env.EP_API_KEY),
    // "sandbox": record notifications as they would be sent, contact nobody.
    notifyMode: env.NOTIFY_MODE === "sandbox" ? "sandbox" : "live",
    whatsappToken: env.WHATSAPP_TOKEN || "",
    whatsappPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || "",
    whatsappTo: env.WHATSAPP_TO || "",
    whatsappTemplate: env.WHATSAPP_TEMPLATE || "",
    whatsappTemplateLanguage: env.WHATSAPP_TEMPLATE_LANGUAGE || "ru",
    whatsappApiVersion: env.WHATSAPP_API_VERSION || "v21.0",
    whatsappConfigured: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_TO && env.WHATSAPP_TEMPLATE),
    adminConfigured: Boolean(env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= 12) && missingApplicationKeys.length === 0
  };
}

module.exports = { loadConfig, REQUIRED_APPLICATION_KEYS, DEFAULT_RESEND_FROM };
