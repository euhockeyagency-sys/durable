const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { createHash } = require("node:crypto");
const express = require("express");
const multer = require("multer");
const { createApplicationHandler } = require("./applications");
const { createServices } = require("./services");
const { validateClubRequest } = require("./validation");
const { leagueLabel, labelsFor } = require("./attribution");
const { deadline } = require("./deadlines");
const { messages, normalizeLocale } = require("./messages");
const { resolveLocale, baseUrlFor, altUrlFor, hreflangFor, extraAlternatesFor, EXTRA_LOCALE_COUNTERPART } = require("./locales");
const { leagueEditorial } = require("./league-editorial");
const { leagueFacts } = require("./league-facts");
const { applyLeagueProfiles } = require("./league-profile");
const { applyArticleBlocks } = require("./article-blocks");
const { hideSources } = require("./hide-sources");
const { createSchemaState } = require("./intake/schema-state");
const { guideIndex, relatedGuides } = require("./guide-index");
const { applyMidseason } = require("./midseason");
const { leaguesItemList } = require("./league-list");
const { createAdminAuth } = require("./admin-auth");
const { MARKER: CLUB_NEEDS_MARKER, renderClubNeeds, clubNeedsLocaleFor } = require("./club-needs");
const clubNeedsSubs = require("./club-needs-subscriptions");
const { registerPublicIntakeRoutes, registerAdminIntakeRoutes } = require("./intake/routes");
const { CATEGORY_LABELS, effectiveCategory } = require("./intake/assessment");
const adminView = require("./admin-view");

const PRIORITY_LEAGUE_LINKS = [
  { en: "/leagues/czechia-maxa-liga", ru: "/ligi/chehiya-maxa-liga", title: { en: "Czechia Maxa liga", ru: "Чехия — Maxa liga" } },
  { en: "/leagues/czechia-tipsport-extraliga", ru: "/ligi/chehiya-tipsport-extraliga", title: { en: "Czechia Tipsport Extraliga", ru: "Чехия — Tipsport Extraliga" } },
  { en: "/leagues/finland-mestis", ru: "/ligi/finlyandiya-mestis", title: { en: "Finland Mestis", ru: "Финляндия — Mestis" } },
  { en: "/leagues/germany-del2", ru: "/ligi/germaniya-del2", title: { en: "Germany DEL2", ru: "Германия — DEL2" } },
  { en: "/leagues/sweden-hockeyallsvenskan", ru: "/ligi/shvetsiya-hockeyallsvenskan", title: { en: "Sweden HockeyAllsvenskan", ru: "Швеция — HockeyAllsvenskan" } }
];

// Junior league pages used to fall into PRIORITY_LEAGUE_LINKS too (any
// /leagues/ or /ligi/ path qualified), so each rendered a "related" block
// full of unrelated senior leagues instead of the other 5 junior pages.
const PRIORITY_JUNIOR_LINKS = [
  { en: "/leagues/sweden-j18", ru: "/ligi/shvetsiya-j18", title: { en: "Sweden J18 Nationell", ru: "Швеция — J18 Nationell" } },
  { en: "/leagues/sweden-j20", ru: "/ligi/shvetsiya-j20", title: { en: "Sweden J20 Nationell", ru: "Швеция — J20 Nationell" } },
  { en: "/leagues/finland-junior-hockey", ru: "/ligi/finlyandiya-yuniorskij-hokkej", title: { en: "Finland junior hockey", ru: "Финляндия — юниорский хоккей" } },
  { en: "/leagues/czechia-junior-hockey", ru: "/ligi/chehiya-yuniorskij-hokkej", title: { en: "Czechia junior hockey", ru: "Чехия — юниорский хоккей" } },
  { en: "/leagues/germany-junior-hockey", ru: "/ligi/germaniya-yuniorskij-hokkej", title: { en: "Germany junior hockey", ru: "Германия — юниорский хоккей" } },
  { en: "/leagues/switzerland-junior-hockey", ru: "/ligi/shvejcariya-yuniorskij-hokkej", title: { en: "Switzerland junior hockey", ru: "Швейцария — юниорский хоккей" } },
  { en: "/leagues/canada-junior-hockey", ru: "/ligi/kanada-yuniorskij-hokkej", title: { en: "Canada junior hockey (CHL)", ru: "Канада — юниорский хоккей (CHL)" } },
  { en: "/leagues/usa-ncdc", ru: "/ligi/ssha-ncdc", title: { en: "USA junior hockey (NCDC)", ru: "США — юниорский хоккей (NCDC)" } }
];

function leagueRelatedLinks(logicalPath, locale) {
  if (!logicalPath.startsWith("/leagues/") && !logicalPath.startsWith("/ligi/")) return "";
  const loc = locale === "ru" ? "ru" : "en";
  const prefix = loc === "ru" ? "/ru" : "";
  const isJunior = PRIORITY_JUNIOR_LINKS.some((link) => link[loc] === logicalPath);
  const list = isJunior ? PRIORITY_JUNIOR_LINKS : PRIORITY_LEAGUE_LINKS;
  const current = list.find((link) => link[loc] === logicalPath);
  const priority = current ? list.filter((link) => link !== current) : list;
  const links = priority
    .map((link) => `<li><a href="${prefix}${link[loc]}">${link.title[loc]}</a></li>`)
    .join("");
  const heading = isJunior
    ? (loc === "ru" ? "Сравнить юниорские маршруты" : "Compare junior routes")
    : (loc === "ru" ? "Сравнить маршруты по лигам" : "Compare league routes");
  return `<section class="related-guides wrap"><h2>${heading}</h2><ul class="related-list"><li><a href="${prefix}${loc === "ru" ? "/otkrytye-ligi-dlya-legionerov" : "/open-hockey-leagues-for-imports"}">${loc === "ru" ? "Самые открытые лиги для легионеров" : "Most open leagues for import players"}</a></li><li><a href="${prefix}/guides/${loc === "ru" ? "transfernye-okna-v-hokkee" : "hockey-transfer-windows"}">${loc === "ru" ? "Трансферные окна" : "Hockey transfer windows"}</a></li>${links}</ul></section>`;
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const PRIMARY_ORIGIN = "https://eurohockeyagency.com";
const PRIMARY_HOST = "eurohockeyagency.com";
// URLs from the previous (Durable) site that Google still has indexed. Search
// Console showed 21 of the 27 indexed URLs returning 404, so every visitor and
// every ranking signal those pages had earned was being thrown away. Each one
// is mapped to the page that replaced it; a redirect to a relevant page keeps
// the signal, a 404 does not.
const LEGACY_PATHS = new Map([
  ["/about", "/agent"],
  ["/about-the-agent", "/agent"],
  ["/about-me", "/agent"],
  ["/clients", "/cases"],
  ["/contact-us", "/contact"],
  ["/contacts", "/contact"],
  ["/parents", "/junior-hockey-for-parents"],
  ["/for-parents", "/junior-hockey-for-parents"],
  ["/ru/for-parents", "/ru/yuniorskij-hokkej-roditelyam"],
  ["/hockey-agent-europe", "/services"],
  ["/hockey-agent-in-europe", "/services"],
  ["/blog", "/guides"],
  // Posts Search Console reports as soft 404s or robots-blocked: the /blog/*
  // fallback below already keeps them out of a 404, but pointing each at the
  // guide on the same subject preserves the topical signal the post earned.
  ["/blog/hockey-cv-template-european-clubs", "/guides/hockey-resume-for-european-clubs"],
  ["/blog/hockey-cv-for-europe--what-every-player-must-include", "/guides/hockey-resume-for-european-clubs"],
  ["/blog/north-american-vs-european-hockey-key-differences", "/guides/junior-hockey-europe-vs-north-america"],
  ["/blog/success-stories-how-players-achieve-their-dreams-in-europe", "/cases"],
  ["/blog/do-i-need-hockey-agent-europe", "/guides/how-a-hockey-agent-works"],
  ["/blog/how-to-get-hockey-tryout-in-europe", "/guides/travelling-for-a-hockey-tryout"],
  // The old blog had one Russian post; it belongs on the Russian tree.
  ["/blog/nuzhen-li-hokkey-agent-v-evrope", "/ru/guides/kak-rabotaet-hokkejnyj-agent"],
  ["/blog/playing-hockey-in-poland--guide-for-import-players--2026-27", "/guides/hockey-in-poland"],
  ["/blog/playing-hockey-in-czech-republic-guide-for-import-players", "/guides/hockey-in-czechia"],
  ["/blog/hockey-cv-template-for-european-clubs--2026-guide", "/guides/hockey-resume-for-european-clubs"],
  ["/blog/essential-steps-to-become-a-professional-hockey-player-in-europe", "/guides/find-a-hockey-club-in-europe"],
  ["/blog/how-to-read-european-hockey-contract", "/guides/how-to-verify-a-hockey-club-offer"],
  ["/blog/visa-work-permit-requirements-hockey-players-sweden", "/guides/work-visa-for-hockey-player"],
  ["/blog/hockey-consulting-for-beginners--everything-you-need-to-know", "/guides/how-a-hockey-agent-works"],
  ["/blog/comparing-sports-agencies-in-europe--key-factors-to-consider", "/guides/how-a-hockey-agent-works"],
  ["/blog/expert-tips-for-choosing-the-right-hockey-agency", "/guides/how-a-hockey-agent-works"],
  ["/blog/how-to-navigate-the-european-sports-agency-landscape--expert-tips", "/guides/how-a-hockey-agent-works"],
  ["/blog/how-european-hockey-is-transforming--differentiation-strategies-in-emerging-leagues--nla--icehl--nhl-pathways", "/european-leagues"],
  ["/blog/comprehensive-guide-to-hockey-career-development-in-europe", "/for-players"],
  ["/blog/european-hockey-agency--your-guide-to-the-world-of-hockey", "/guides"],
  ["/blog/myths-about-off-season-training-for-hockey-players--what-you-really-need-to-know", "/guides"],
  ["/blog/new-post", "/guides"],
  // Search Console (data 16.11.2026): "discovered/crawled – not indexed" while
  // they fell back to the /guides hub. A redirect to an unrelated hub reads as
  // a soft 404, so each goes to the guide on the same subject.
  ["/blog/how-to-play-hockey-in-europe", "/guides/find-a-hockey-club-in-europe"],
  ["/blog/how-to-get-a-hockey-contract-in-europe--complete-player-guide", "/guides/find-a-hockey-club-in-europe"],
  ["/blog/how-to-get-hockey-contract-europe", "/guides/find-a-hockey-club-in-europe"],
  ["/blog/hockey-visa-guide-for-north-american-players-going-to-europe", "/guides/work-visa-for-hockey-player"],
  ["/blog/how-to-build-a-successful-hockey-career--tips-and-strategies-for-players", "/for-players"],
  ["/blog/new-what-european-hockey-clubs-look-for-in-import-players", "/guides/why-good-hockey-stats-do-not-bring-club-offers"],
  ["/blog/success-stories--players-who-transformed-their-careers-with-european-hockey-agencies", "/cases"]
]);

function createApp({ config, services, now, randomUUID, schemaState } = {}) {
  if (!config) throw new Error("createApp requires config");
  const app = express();
  if (config.trustProxy !== false) app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(redirectDuplicateHosts(config));
  app.get([...LEGACY_PATHS.keys()], (req, res) => {
    const query = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
    const target = LEGACY_PATHS.get(req.path) || LEGACY_PATHS.get(req.path.replace(/\/+$/, ""));
    return res.redirect(301, `${target}${query}`);
  });
  // Search Console only lists the URLs it has indexed, so the old blog may hold
  // posts beyond the mapped ones. Send any remaining /blog/... to the hub that
  // replaced it instead of letting it 404.
  app.get("/blog/*path", (_req, res) => res.redirect(301, "/guides"));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      files: 3,
      fileSize: 5 * 1024 * 1024,
      fields: 120,
      fieldSize: 20 * 1024
    }
  });
  const limiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, now: () => (now ? now().getTime() : Date.now()) });
  const clubLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, now: () => (now ? now().getTime() : Date.now()) });
  const appServices = services || ((config.applicationConfigured || config.clubRequestConfigured) ? createServices(config) : null);
  // Knows whether the database accepts a short application (no height, weight,
  // stick hand); the form and the validation follow it.
  const schema = schemaState || createSchemaState({ supabase: appServices && appServices.supabase });
  schema.probe().catch(() => {});

  app.get("/api/health", (_req, res) => {
    // Notification state is reported too: storage alone being configured is not
    // enough — an application nobody is told about is a lost lead. The address
    // is masked so the endpoint stays safe to call publicly.
    res.json({
      ok: true,
      applicationsConfigured: config.applicationConfigured,
      captchaConfigured: Boolean(config.turnstileConfigured),
      notifications: {
        email: Boolean(config.emailConfigured),
        telegram: Boolean(config.telegramConfigured),
        emailTo: maskEmail(config.notificationEmail)
      }
    });
  });
  app.post("/api/applications", limiter, upload.fields([{ name: "files", maxCount: 3 }, { name: "photo", maxCount: 1 }]), createApplicationHandler({
    config,
    services: appServices,
    now,
    randomUUID,
    schemaState: schema
  }));
  registerPublicIntakeRoutes(app, { config, services: appServices, now: now || (() => new Date()), createRateLimiter });
  app.all("/api/applications", (_req, res) => {
    res.set("Allow", "POST").status(405).json({ ok: false, code: "method_not_allowed" });
  });
  app.post("/api/club-request", clubLimiter, express.json({ limit: "20kb" }), createClubRequestHandler({
    config,
    services: appServices,
    now,
    randomUUID
  }));
  app.all("/api/club-request", (_req, res) => {
    res.set("Allow", "POST").status(405).json({ ok: false, code: "method_not_allowed" });
  });

  // Telegram subscription to new confirmed club requests. Off unless
  // config.clubNeedsSubscriptionsEnabled; the store and sender are injectable
  // so tests never touch Supabase or Telegram.
  const subsNow = now || (() => new Date());
  const svc = appServices || {};
  const subsStore = svc.clubNeedsStore || (config.clubNeedsSubscriptionsEnabled && svc.supabase ? clubNeedsSubs.createSupabaseStore(svc.supabase) : null);
  const subsSend = svc.sendSubscriberTelegram || (config.clubNeedsBotToken ? clubNeedsSubs.createTelegramSender(config.clubNeedsBotToken) : null);
  const subsLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000, now: () => subsNow().getTime() });
  app.post("/api/club-needs/subscribe", subsLimiter, express.json({ limit: "4kb" }), clubNeedsSubs.createSubscribeHandler({ config, store: subsStore, now: subsNow }));
  app.post("/api/club-needs/unsubscribe", subsLimiter, express.json({ limit: "2kb" }), clubNeedsSubs.createUnsubscribeHandler({ config, store: subsStore, now: subsNow }));
  app.post("/api/telegram/club-needs-webhook", express.json({ limit: "64kb" }), clubNeedsSubs.createWebhookHandler({ config, store: subsStore, send: subsSend, now: subsNow }));

  // Password-protected admin view. Never linked from the public site and
  // excluded from search indexing; the route is absent unless ADMIN_PASSWORD is
  // set. Sessions are signed cookies (src/admin-auth.js).
  if (config.adminConfigured) {
    const adminPath = "/admin";
    const auth = createAdminAuth({
      password: config.adminPassword,
      secureCookie: String(config.primaryUrl || "").startsWith("https://"),
      now: now || (() => new Date()),
      path: adminPath
    });
    const loginLimiter = createRateLimiter({
      limit: 10,
      windowMs: 15 * 60 * 1000,
      now: () => (now ? now().getTime() : Date.now()),
      onLimit: (_req, res) => res.status(429).type("html").send(renderAdminLoginPage(adminPath, "Too many attempts. Try again in 15 minutes."))
    });
    const requireAdmin = (req, res, next) => {
      const session = auth.sessionFrom(req);
      if (!session) return res.redirect(303, `${adminPath}/login`);
      req.adminSession = session;
      next();
    };
    app.use(adminPath, (_req, res, next) => {
      res.set({ "X-Robots-Tag": "noindex", "Cache-Control": "no-store" });
      next();
    });
    app.get(`${adminPath}/login`, (req, res) => {
      if (auth.sessionFrom(req)) return res.redirect(303, adminPath);
      res.type("html").send(renderAdminLoginPage(adminPath));
    });
    app.post(`${adminPath}/login`, loginLimiter, express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => {
      const password = typeof (req.body || {}).password === "string" ? req.body.password : "";
      if (!password || !auth.checkPassword(password)) {
        return res.status(401).type("html").send(renderAdminLoginPage(adminPath, "Wrong password."));
      }
      auth.issueSession(res);
      res.redirect(303, adminPath);
    });
    app.post(`${adminPath}/logout`, requireAdmin, express.urlencoded({ extended: false, limit: "1kb" }), (req, res) => {
      if (!auth.validCsrf(req.adminSession, (req.body || {}).csrf)) return res.status(403).type("text").send("Invalid request.");
      auth.clearSession(res);
      res.redirect(303, `${adminPath}/login`);
    });
    app.get(adminPath, requireAdmin, async (req, res) => {
      const filters = parseAdminFilters(req.query);
      const { lang, set } = adminView.adminLangFrom(req);
      if (set) res.append("Set-Cookie", adminView.adminLangCookie(lang, adminPath));
      try {
        const [allApplications, clubRequests] = await Promise.all([
          // Falls back to the legacy columns until the intake migration is applied.
          fetchAdminRows(appServices.supabase, "applications", "id, reference_code, status, player_name, birth_year, is_minor, position, current_club, citizenship, phone, email, parent_name, parent_contact, elite_prospects_url, video_urls, source, internal_note, next_contact_at, created_at, retention_until, assessment, assessment_override, review_requested_at")
            .catch(() => fetchAdminRows(appServices.supabase, "applications", "id, reference_code, status, player_name, birth_year, is_minor, position, current_club, citizenship, phone, email, parent_name, parent_contact, elite_prospects_url, video_urls, source, internal_note, next_contact_at, created_at, retention_until")),
          fetchAdminRows(appServices.supabase, "club_requests", "id, reference_code, status, club_name, contact_name, phone, email, country, position_needed, level, message, locale, created_at, retention_until")
        ]);
        const today = adminToday(now);
        const applications = filterAdminApplications(allApplications, filters, today);
        res.type("html").send(renderAdminPage(adminPath, applications, clubRequests, {
          filters,
          total: allApplications.length,
          allApplications,
          csrf: auth.csrfToken(req.adminSession),
          today,
          lang,
          returnTo: adminView.safeReturn(String(req.originalUrl || "").replace(/^[^?]*/, ""))
        }));
      } catch (error) {
        console.error("Admin page query failed", error.message);
        res.status(503).type("text").send("Could not load admin data.");
      }
    });
    registerAdminIntakeRoutes(app, { adminPath, requireAdmin, auth, config, services: appServices, now: now || (() => new Date()) });
    app.post(`${adminPath}/followup`, requireAdmin, express.urlencoded({ extended: false, limit: "8kb" }), async (req, res) => {
      const body = req.body || {};
      if (!auth.validCsrf(req.adminSession, body.csrf)) return res.status(403).type("text").send("Invalid request.");
      const followup = parseAdminFollowup(body);
      if (!followup) return res.status(400).type("text").send("Invalid request.");
      const { error } = await appServices.supabase.from("applications").update(followup.patch).eq("id", followup.id);
      if (error) {
        console.error("Admin follow-up update failed", error.message);
        return res.status(503).type("text").send("Could not save follow-up.");
      }
      // Back to the same tab, filters and row, not the top of an unfiltered list.
      res.redirect(303, adminPath + adminView.safeReturn(body.return) + adminView.safeAnchor(followup.id));
    });
    app.post(`${adminPath}/status`, requireAdmin, express.urlencoded({ extended: false, limit: "1kb" }), async (req, res) => {
      const { table, id, status, csrf, return: back } = req.body || {};
      if (!auth.validCsrf(req.adminSession, csrf)) return res.status(403).type("text").send("Invalid request.");
      if (!ADMIN_TABLES.has(table) || !ADMIN_STATUSES.has(status) || !id) {
        return res.status(400).type("text").send("Invalid request.");
      }
      const { error } = await appServices.supabase.from(table).update({ status }).eq("id", id);
      if (error) {
        console.error("Admin status update failed", error.message);
        return res.status(503).type("text").send("Could not update status.");
      }
      res.redirect(303, adminPath + adminView.safeReturn(back) + adminView.safeAnchor(id));
    });
  }

  app.use((error, _req, res, next) => {
    if (!(error instanceof multer.MulterError)) return next(error);
    const tooLarge = ["LIMIT_FILE_SIZE", "LIMIT_FILE_COUNT", "LIMIT_UNEXPECTED_FILE"].includes(error.code);
    return res.status(tooLarge ? 413 : 400).json({
      ok: false,
      code: tooLarge ? "file_limit_exceeded" : "invalid_multipart",
      errors: { files: tooLarge ? "Превышен лимит количества или размера файлов." : "Не удалось обработать файлы." }
    });
  });

  // Generated from the files on disk, so new pages appear automatically. Each
  // language gets its own sitemap/feed; the locale is resolved from host + path
  // exactly like a page request (so /en/sitemap.xml works pre-migration).
  const localeFeed = (build) => (req, res) => {
    const resolved = resolveLocale(req.headers.host, req.path, config);
    if (resolved.redirect) return res.redirect(resolved.redirect.status, resolved.redirect.location);
    sendBody(req, res, Buffer.from(build(config, resolved.locale)), ".xml");
  };
  app.get("/sitemap.xml", localeFeed(buildSitemap));
  app.get("/ru/sitemap.xml", localeFeed(buildSitemap));
  app.get("/en/sitemap.xml", localeFeed(buildSitemap));
  app.get("/feed.xml", localeFeed(buildFeed));
  app.get("/ru/feed.xml", localeFeed(buildFeed));
  app.get("/en/feed.xml", localeFeed(buildFeed));
  // One-page-per-locale bonus guides (native-language landing pages) — same
  // generic sitemap/feed machinery, applied to public/sv|fi|cs|de/. Each page
  // declares its own feed link in <head> (renderBody), so both routes must
  // exist or that link 404s.
  for (const prefix of ["/sv", "/fi", "/cs", "/de"]) {
    app.get(`${prefix}/sitemap.xml`, localeFeed(buildSitemap));
    app.get(`${prefix}/feed.xml`, localeFeed(buildFeed));
  }

  app.get("*path", (req, res) => servePublic(req, res, config, now, schema));
  app.head("*path", (req, res) => servePublic(req, res, config, now, schema));
  app.use((error, _req, res, _next) => {
    console.error("Unhandled request error", error);
    res.status(500).json({ ok: false, code: "internal_error" });
  });
  return app;
}

// Consolidate every legacy host onto the single primary domain, preserving the
// path and query so search engines transfer signals page-by-page:
//   - the former Russian domain (and its www) -> https://.com/ru/<same path>
//   - www of the primary domain, and any stray Railway host -> primary origin
// The primary host itself passes straight through to normal routing.
function redirectDuplicateHosts(config) {
  const primaryHost = config.primaryHost || PRIMARY_HOST;
  const legacyRuHost = config.legacyRuHost;

  return function redirectDuplicateHost(req, res, next) {
    const host = String(req.headers.host || "").split(":")[0].trim().toLowerCase();
    if (!host || host === primaryHost) return next();
    const originalUrl = req.originalUrl || "/";

    // Legacy Russian domain -> the /ru/ tree on the primary domain. Every old
    // .ru URL kept the Russian content at the root, so it maps under /ru/.
    if (legacyRuHost && (host === legacyRuHost || host === `www.${legacyRuHost}`)) {
      return res.redirect(301, `${config.ruUrl}${originalUrl === "/" ? "/" : originalUrl}`);
    }

    // www of the primary domain, or any leftover Railway host -> primary origin.
    if (host === `www.${primaryHost}` || host.endsWith(".up.railway.app")) {
      return res.redirect(301, `${config.enUrl}${originalUrl}`);
    }

    return next(); // unknown host: serve as the primary domain, never reflected
  };
}

// "euhockeyagency@gmail.com" -> "eu***@gmail.com": enough to confirm the right
// mailbox is configured, not enough to harvest the address.
function maskEmail(value) {
  const [user, domain] = String(value || "").split("@");
  if (!user || !domain) return null;
  return `${user.slice(0, 2)}***@${domain}`;
}

function createRateLimiter({ limit, windowMs, now, onLimit }) {
  const clients = new Map();
  return (req, res, next) => {
    const timestamp = now();
    const key = req.ip || req.socket.remoteAddress || "unknown";
    let state = clients.get(key);
    if (!state || state.resetAt <= timestamp) state = { count: 0, resetAt: timestamp + windowMs };
    state.count += 1;
    clients.set(key, state);
    res.set("RateLimit-Limit", String(limit));
    res.set("RateLimit-Remaining", String(Math.max(0, limit - state.count)));
    res.set("RateLimit-Reset", String(Math.ceil(state.resetAt / 1000)));
    if (state.count > limit) {
      res.set("Retry-After", String(Math.ceil((state.resetAt - timestamp) / 1000)));
      if (onLimit) return onLimit(req, res);
      return res.status(429).json({ ok: false, code: "rate_limit_exceeded", message: "Слишком много попыток. Попробуйте через 15 минут." });
    }
    next();
  };
}

function createClubRequestHandler({ config, services, now = () => new Date(), randomUUID = cryptoRandomUUID } = {}) {
  return async function submitClubRequest(req, res) {
    const locale = normalizeLocale((req.body || {}).locale);
    const m = messages(locale);
    const configured = config.clubRequestConfigured !== undefined
      ? config.clubRequestConfigured
      : Boolean(config.emailConfigured || config.telegramConfigured);
    if (!configured || !services) {
      return res.status(503).json({
        ok: false,
        code: "service_unavailable",
        message: m.serviceUnavailable,
        contactEmail: config.contactEmail
      });
    }

    const validation = validateClubRequest(req.body || {}, Boolean(config.turnstileConfigured), locale);
    if (!validation.ok) {
      return res.status(400).json({ ok: false, code: "validation_error", errors: validation.errors });
    }

    if (config.turnstileConfigured) {
      try {
        const result = await services.verifyTurnstile({
          token: validation.value.turnstileToken,
          ip: req.ip,
          idempotencyKey: randomUUID(),
          action: "club_request"
        });
        if (!result.success) {
          return res.status(422).json({
            ok: false,
            code: "verification_failed",
            errors: { turnstile: m.verificationFailed }
          });
        }
      } catch (error) {
        console.error("Club request Turnstile verification unavailable", error.message);
        return res.status(503).json({
          ok: false,
          code: "verification_unavailable",
          message: m.verificationUnavailable,
          contactEmail: config.contactEmail
        });
      }
    }

    const createdAt = now();
    const reference = createClubRequestReference(createdAt, randomUUID);
    const clubRequestId = randomUUID();
    const clubRequest = { ...validation.value, id: clubRequestId, reference, createdAt: createdAt.toISOString() };
    const retentionUntil = new Date(createdAt);
    retentionUntil.setUTCFullYear(retentionUntil.getUTCFullYear() + 1);
    const row = toClubRequestRow(clubRequest, retentionUntil);

    const { error: insertError } = await services.supabase.from("club_requests").insert(row);
    if (insertError) {
      console.error("Club request persistence failed", insertError.message);
      return res.status(503).json({
        ok: false,
        code: "persistence_failed",
        message: m.persistenceFailed,
        contactEmail: config.contactEmail
      });
    }

    // Persistence has already succeeded. Notification failures must not turn
    // this response into an error, otherwise the club retries and creates a
    // duplicate request — the same reasoning as applications (src/applications.js).
    try {
      await deliverClubRequestNotifications(services, row, config);
    } catch (error) {
      console.error("Club request notification delivery failed after the request was stored", error.message);
    }
    return res.status(201).json({ ok: true, reference });
  };
}

function toClubRequestRow(clubRequest, retentionUntil) {
  return {
    id: clubRequest.id,
    reference_code: clubRequest.reference,
    status: "new",
    club_name: clubRequest.clubName,
    contact_name: clubRequest.contactName,
    email: clubRequest.email,
    phone: clubRequest.phone,
    country: clubRequest.country,
    position_needed: clubRequest.positionNeeded,
    level: clubRequest.level,
    message: clubRequest.message,
    data_consent_at: clubRequest.createdAt,
    locale: clubRequest.locale,
    retention_until: retentionUntil.toISOString()
  };
}

async function deliverClubRequestNotifications(services, row, config = {}) {
  const clubRequest = {
    reference: row.reference_code,
    clubName: row.club_name,
    contactName: row.contact_name,
    email: row.email,
    phone: row.phone,
    country: row.country,
    positionNeeded: row.position_needed,
    level: row.level,
    message: row.message,
    locale: row.locale
  };
  const channels = [];
  if (config.telegramConfigured !== false) channels.push(["telegram", () => services.sendClubRequestTelegram(clubRequest)]);
  if (config.emailConfigured !== false) channels.push(["email", () => services.sendClubRequestEmail(clubRequest)]);
  if (!channels.length) {
    console.error(
      `No notification channel is configured — club request ${row.reference_code} was stored but not delivered. ` +
      "Set RESEND_API_KEY (email) or TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (Telegram)."
    );
    return;
  }
  await Promise.all(channels.map(async ([channel, send]) => {
    let providerId = null;
    let status = "sent";
    let errorMessage = null;
    try {
      providerId = await send();
    } catch (error) {
      status = "failed";
      errorMessage = String(error.message || error).slice(0, 1000);
      console.error(
        `${channel} notification failed for club request ${row.reference_code} (request is stored, deliver it manually)`,
        errorMessage
      );
    }
    try {
      const { error } = await services.supabase.from("club_request_notifications").insert({
        club_request_id: row.id,
        channel,
        status,
        provider_id: providerId,
        error_message: errorMessage,
        attempted_at: new Date().toISOString()
      });
      if (error) console.error(`${channel} club request notification audit failed`, error.message);
    } catch (error) {
      console.error(`${channel} club request notification audit failed`, error.message);
    }
  }));
}

const ADMIN_TABLES = new Set(["applications", "club_requests"]);
const ADMIN_STATUSES = new Set(["new", "contacted", "qualified", "rejected", "archived"]);

async function fetchAdminRows(supabase, table, columns) {
  const { data, error } = await supabase.from(table).select(columns).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}

const ADMIN_POSITIONS = ["forward", "defense", "goalie"];
const ADMIN_AGE_GROUPS = ["minor", "adult"];
const ADMIN_FOLLOWUPS = ["due", "upcoming", "none"];
const ADMIN_APPLICANTS = ["player", "parent_guardian"];
const ADMIN_BAND_LABELS = { top: "top", mid: "2–3", low: "lower" };

function parseAdminFilters(query = {}) {
  const one = (value) => (typeof value === "string" ? value.trim() : "");
  const status = one(query.status);
  const position = one(query.position);
  const age = one(query.age);
  const followup = one(query.followup);
  const applicant = one(query.applicant);
  const view = one(query.view);
  const period = one(query.period);
  return {
    view: adminView.ADMIN_VIEWS.includes(view) ? view : "all",
    period: adminView.ADMIN_PERIODS.includes(period) ? period : "30",
    q: one(query.q).slice(0, 80),
    status: ADMIN_STATUSES.has(status) ? status : "",
    position: ADMIN_POSITIONS.includes(position) ? position : "",
    age: ADMIN_AGE_GROUPS.includes(age) ? age : "",
    followup: ADMIN_FOLLOWUPS.includes(followup) ? followup : "",
    applicant: ADMIN_APPLICANTS.includes(applicant) ? applicant : ""
  };
}

const adminToday = (now) => (now ? now() : new Date()).toISOString().slice(0, 10);

// Validates the follow-up form. The date must be a real calendar day (or empty
// to clear it); the note is trimmed and capped to the database limit.
function parseAdminFollowup(body) {
  const id = typeof body.id === "string" ? body.id : "";
  const date = typeof body.next_contact_at === "string" ? body.next_contact_at.trim() : "";
  const note = typeof body.internal_note === "string" ? body.internal_note.trim() : "";
  if (!id || note.length > 4000) return null;
  if (date) {
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  }
  return { id, patch: { internal_note: note || null, next_contact_at: date || null } };
}

// Filtering happens in memory over the (already capped) list the page loads;
// at the current volume that is simpler than pushing filters into Supabase.
function filterAdminApplications(applications, filters, today = adminToday()) {
  const needle = filters.q.toLowerCase();
  const view = filters.view || "all";
  const filtered = applications.filter((a) => {
    // Tabs: new = unprocessed queue; today = contact due today or overdue;
    // active = contacted/qualified; closed = rejected/archived.
    if (view === "new" && a.status !== "new") return false;
    if (view === "today" && !(a.next_contact_at && a.next_contact_at <= today && !["rejected", "archived"].includes(a.status))) return false;
    if (view === "active" && !["contacted", "qualified"].includes(a.status)) return false;
    if (view === "closed" && !["rejected", "archived"].includes(a.status)) return false;
    if (filters.status && a.status !== filters.status) return false;
    if (filters.position && a.position !== filters.position) return false;
    if (filters.age && (filters.age === "minor") !== Boolean(a.is_minor)) return false;
    if (filters.followup === "due" && !(a.next_contact_at && a.next_contact_at <= today)) return false;
    if (filters.followup === "upcoming" && !(a.next_contact_at && a.next_contact_at > today)) return false;
    if (filters.followup === "none" && a.next_contact_at) return false;
    if (filters.applicant && a.source?.applicant_type !== filters.applicant) return false;
    if (!needle) return true;
    return [a.player_name, a.current_club, a.reference_code, a.email, a.phone, a.internal_note, a.source?.intent, a.source?.source_page, a.source?.referrer]
      .some((field) => String(field || "").toLowerCase().includes(needle));
  });
  // The unprocessed queue is worked oldest first.
  if ((filters.status === "new" || view === "new") && !filters.followup) {
    filtered.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  }
  // The most overdue contact first when working the follow-up queue.
  if (filters.followup === "due" || filters.followup === "upcoming" || view === "today") {
    filtered.sort((a, b) => String(a.next_contact_at).localeCompare(String(b.next_contact_at)));
  }
  return filtered;
}

// Whole days since the record was created, by calendar date (UTC).
function adminAgeDays(createdAt, today) {
  const created = String(createdAt || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(created)) return null;
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${created}T00:00:00Z`)) / 86400000));
}

const ADMIN_STALE_DAYS = 7;

// What the owner needs to see first: unprocessed records, how old the oldest
// is, and which ones the retention sweep is holding back (see
// supabase/functions/cleanup-applications/cleanup.mjs).
function adminQueueSummary(rows, today) {
  const unprocessed = rows.filter((row) => row.status === "new");
  const ages = unprocessed.map((row) => adminAgeDays(row.created_at, today)).filter((age) => age !== null);
  return {
    count: unprocessed.length,
    oldest: ages.length ? Math.max(...ages) : null,
    stale: ages.filter((age) => age > ADMIN_STALE_DAYS).length,
    held: unprocessed.filter((row) => row.retention_until && String(row.retention_until).slice(0, 10) < today).length
  };
}

function renderAdminPage(adminPath, applications, clubRequests, { filters = parseAdminFilters(), total = applications.length, allApplications = applications, csrf = "", today = adminToday(), lang = "en", returnTo = "" } = {}) {
  const s = adminView.adminStrings(lang);
  const ret = `<input type="hidden" name="return" value="${htmlEscape(returnTo)}">`;
  const statusOptions = [...ADMIN_STATUSES]
    .map((status) => `<option value="${status}">${status}</option>`).join("");
  const statusForm = (table, id, currentStatus) => `<form method="post" action="${adminPath}/status">` +
    `<input type="hidden" name="table" value="${table}"><input type="hidden" name="id" value="${htmlEscape(id)}"><input type="hidden" name="csrf" value="${htmlEscape(csrf)}">${ret}` +
    `<select name="status" aria-label="${s.cols.status}">${statusOptions.replace(`value="${currentStatus}"`, `value="${currentStatus}" selected`)}</select>` +
    `<button type="submit">${s.save}</button></form>`;
  const selectFilter = (name, label, options) => `<label>${label} <select name="${name}"><option value="">${s.any}</option>` +
    options.map((option) => `<option value="${option}"${filters[name] === option ? " selected" : ""}>${option}</option>`).join("") +
    `</select></label>`;
  const view = filters.view || "all";
  const filterForm = `<form class="filters" method="get" action="${adminPath}">` +
    (view !== "all" ? `<input type="hidden" name="view" value="${htmlEscape(view)}">` : "") +
    `<label>${s.search} <input name="q" value="${htmlEscape(filters.q)}" placeholder="${s.searchPh}" maxlength="80"></label>` +
    selectFilter("status", s.status, [...ADMIN_STATUSES]) +
    selectFilter("position", s.position, ADMIN_POSITIONS) +
    selectFilter("age", s.age, ADMIN_AGE_GROUPS) +
    selectFilter("followup", s.followup, ADMIN_FOLLOWUPS) +
    selectFilter("applicant", s.applicant, ADMIN_APPLICANTS) +
    `<button type="submit">${s.filter}</button> <a href="${adminPath}${view !== "all" ? `?view=${view}` : ""}">${s.reset}</a> <span>${applications.length} ${s.of} ${total}</span></form>`;
  const parentLeads = allApplications.filter((a) => a.source?.applicant_type === "parent_guardian");
  const qualified = allApplications.filter((a) => a.status === "qualified");
  const parentQualified = parentLeads.filter((a) => a.status === "qualified");
  const rejected = allApplications.filter((a) => a.status === "rejected");
  const pct = (part, whole) => whole ? `${Math.round(part / whole * 100)}%` : "—";
  const queue = adminQueueSummary(allApplications, today);
  const clubQueue = adminQueueSummary(clubRequests, today);
  const dueToday = allApplications.filter((a) => a.next_contact_at && a.next_contact_at <= today && !["rejected", "archived"].includes(a.status)).length;
  const tabCount = { new: queue.count, today: dueToday, active: allApplications.filter((a) => ["contacted", "qualified"].includes(a.status)).length, closed: allApplications.filter((a) => ["rejected", "archived"].includes(a.status)).length, clubs: clubRequests.length, all: allApplications.length };
  const tabs = `<nav class="tabs">${adminView.ADMIN_VIEWS.map((v) => `<a href="${adminPath}${v === "all" ? "" : `?view=${v}`}"${v === view ? ' class="on" aria-current="page"' : ""}>${s.views[v]} (${tabCount[v]})</a>`).join("")}</nav>`;
  const queueSummary = `<div class="summary queue"><div><b>${queue.count}</b><span><a href="${adminPath}?status=new">${s.unprocessed}</a></span></div>` +
    `<div><b>${queue.oldest === null ? "—" : `${queue.oldest} d`}</b><span>${s.oldest}</span></div>` +
    `<div${queue.stale ? ' class="due"' : ""}><b>${queue.stale}</b><span>${s.stale(ADMIN_STALE_DAYS)}</span></div>` +
    `<div${queue.held ? ' class="due"' : ""}><b>${queue.held}</b><span>${s.held}</span></div>` +
    `<div><b>${clubQueue.count}</b><span>${s.clubNew}</span></div>` +
    `<div><b>${clubQueue.oldest === null ? "—" : `${clubQueue.oldest} d`}</b><span>${s.clubOldest}</span></div></div>` +
    (queue.held || clubQueue.held ? `<p class="due">${s.retention(queue.held + clubQueue.held)}</p>` : "");
  const ageCell = (row) => {
    const age = adminAgeDays(row.created_at, today);
    if (age === null) return htmlEscape(row.created_at || "—");
    const stale = row.status === "new" && age > ADMIN_STALE_DAYS;
    return `${htmlEscape(String(row.created_at).slice(0, 10))}<br><small${stale ? ' class="due"' : ""}>${age} d${stale ? ` · ${s.waiting}` : ""}</small>`;
  };
  const qualitySummary = `<div class="summary quality"><div><b>${allApplications.length}</b><span>${s.loaded}</span></div><div><b>${parentLeads.length}</b><span>${s.parentLeads}</span></div><div><b>${qualified.length}</b><span>${s.qualified}</span></div><div><b>${pct(qualified.length, allApplications.length)}</b><span>${s.qualifiedRate}</span></div><div><b>${pct(parentQualified.length, parentLeads.length)}</b><span>${s.parentRate}</span></div><div><b>${rejected.length}</b><span>${s.rejected}</span></div></div>`;
  // Calculator data is what the player's browser sent, not something verified.
  const calculatorCell = (calculator) => calculator
    ? `${htmlEscape(ADMIN_BAND_LABELS[calculator.band] || calculator.band)} · ${htmlEscape(calculator.score)}` +
      (calculator.leagues?.length ? `<br><small>${calculator.leagues.map(htmlEscape).join(", ")}</small>` : "")
    : "";
  const followupForm = (a) => {
    const overdue = a.next_contact_at && a.next_contact_at <= today && !["rejected", "archived"].includes(a.status);
    return `<form method="post" action="${adminPath}/followup" class="followup">` +
      `<input type="hidden" name="id" value="${htmlEscape(a.id)}"><input type="hidden" name="csrf" value="${htmlEscape(csrf)}">${ret}` +
      `<textarea name="internal_note" rows="3" maxlength="4000" aria-label="Internal note for ${htmlEscape(a.player_name)}">${htmlEscape(a.internal_note || "")}</textarea>` +
      `<label>${s.nextContact} <input type="date" name="next_contact_at" value="${htmlEscape(a.next_contact_at || "")}"></label>` +
      (overdue ? ` <strong class="due">${s.due}</strong>` : "") +
      `<button type="submit">${s.save}</button></form>`;
  };
  const sourceCell = (source) => { const src = source || {}; const bits = []; if (src.applicant_type) bits.push(`<b>${htmlEscape(src.applicant_type)}</b>`); if (src.intent) bits.push(`intent: ${htmlEscape(src.intent)}`); if (src.country || src.league) bits.push(`target: ${[src.country, src.league ? leagueLabel(src.league) : null].filter(Boolean).map(htmlEscape).join(" · ")}`); if (src.source_page) bits.push(`page: ${htmlEscape(src.source_page)}`); if (src.landing_page && src.landing_page !== src.source_page) bits.push(`landing: ${htmlEscape(src.landing_page)}`); if (src.from_calculator) bits.push("from calculator"); if (src.utm_source) bits.push(`utm: ${htmlEscape(src.utm_source)}${src.utm_campaign ? ` / ${htmlEscape(src.utm_campaign)}` : ""}`); if (!src.source_page && src.referrer) bits.push(`ref: ${htmlEscape(src.referrer)}`); return bits.join("<br>"); };
  const categoryCell = (a) => {
    if (!a.assessment && !a.assessment_override) return "";
    const cat = effectiveCategory(a.assessment, a.assessment_override);
    return `${htmlEscape(CATEGORY_LABELS[cat] || cat)}${a.assessment_override ? " <small>(override)</small>" : ""}${a.review_requested_at ? "<br><small>review requested</small>" : ""}`;
  };
  const c = s.cols;
  const applicationRows = applications.map((a) => `<tr id="a-${htmlEscape(a.id)}"><td data-label="${c.ref}"><a href="${adminPath}/applications/${htmlEscape(a.id)}">${htmlEscape(a.reference_code)}</a><br><small>${categoryCell(a)}</small></td>` +
    `<td data-label="${c.player}">${htmlEscape(a.player_name)}<br><small>${htmlEscape(a.birth_year)}${a.is_minor ? ` (${s.minor})` : ""} · ${htmlEscape(a.position)}</small></td>` +
    `<td data-label="${c.club}">${htmlEscape(a.current_club)}</td>` +
    `<td data-label="${c.contact}">${adminView.contactCell(a, s)}</td>` +
    `<td data-label="${c.missing}">${adminView.missingCell(a, s)}</td>` +
    `<td data-label="${c.source}">${sourceCell(a.source)}</td>` +
    `<td data-label="${c.calc}">${calculatorCell(a.source?.calculator)}</td>` +
    `<td data-label="${c.followup}">${followupForm(a)}</td>` +
    `<td data-label="${c.created}">${ageCell(a)}</td><td data-label="${c.status}">${statusForm("applications", a.id, a.status)}</td></tr>`).join("");
  const cc = s.clubCols;
  const clubRequestRows = clubRequests.map((r) => `<tr id="a-${htmlEscape(r.id)}"><td data-label="${cc.ref}">${htmlEscape(r.reference_code)}</td>` +
    `<td data-label="${cc.club}">${htmlEscape(r.club_name)}${r.country ? `<br><small>${htmlEscape(r.country)}</small>` : ""}</td><td data-label="${cc.contactName}">${htmlEscape(r.contact_name)}</td>` +
    `<td data-label="${cc.contact}">${adminView.contactCell({ phone: r.phone, email: r.email }, s)}</td>` +
    `<td data-label="${cc.need}">${[r.position_needed, r.level].filter(Boolean).map(htmlEscape).join(" · ")}${r.message ? `<br><small>${htmlEscape(String(r.message).slice(0, 240))}</small>` : ""}</td>` +
    `<td data-label="${cc.created}">${ageCell(r)}</td><td data-label="${cc.status}">${statusForm("club_requests", r.id, r.status)}</td></tr>`).join("");
  const base = Object.fromEntries(Object.entries({ view: view === "all" ? "" : view, q: filters.q, status: filters.status, position: filters.position, age: filters.age, followup: filters.followup, applicant: filters.applicant }).filter(([, v]) => v));
  const analytics = adminView.renderAnalytics(adminView.sourceAnalytics(allApplications, filters.period || "30", today, leagueLabel), s, filters.period || "30", adminPath, base);
  const appTable = `<table class="list"><tr><th>${c.ref}</th><th>${c.player}</th><th>${c.club}</th><th>${c.contact}</th><th>${c.missing}</th><th>${c.source}</th><th>${c.calc}</th><th>${c.followup}</th><th>${c.created}</th><th>${c.status}</th></tr>${applicationRows || `<tr><td colspan="10">${s.empty}</td></tr>`}</table>`;
  const clubTable = `<h1>${s.clubs}</h1><table class="list"><tr><th>${cc.ref}</th><th>${cc.club}</th><th>${cc.contactName}</th><th>${cc.contact}</th><th>${cc.need}</th><th>${cc.created}</th><th>${cc.status}</th></tr>${clubRequestRows || `<tr><td colspan="7">${s.empty}</td></tr>`}</table>`;
  const otherLang = lang === "ru" ? "en" : "ru";
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>EHA admin</title>` +
    `<style>${adminView.ADMIN_CSS}</style></head><body>` +
    `<div class="top"><a href="${adminPath}?${new URLSearchParams({ ...base, lang: otherLang }).toString()}">${s.lang}</a><form method="post" action="${adminPath}/logout" class="logout"><input type="hidden" name="csrf" value="${htmlEscape(csrf)}"><button type="submit">${s.logout}</button></form></div>` +
    `<h1>${view === "clubs" ? s.clubs : s.title}</h1>${tabs}${queueSummary}` +
    (view === "clubs" ? clubTable : `${qualitySummary}${filterForm}${appTable}${view === "all" ? clubTable : ""}${analytics}`) +
    adminView.ADMIN_SCRIPT + `</body></html>`;
}

function renderAdminLoginPage(adminPath, error = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><title>EHA admin</title>` +
    `<style>body{font:16px/1.4 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#0b1520;background:#f2f4f6}` +
    `form{background:#fff;padding:24px;border-radius:8px;width:min(340px,90vw);display:grid;gap:12px}` +
    `input,button{font:inherit;padding:10px}[role=alert]{color:#b00020;margin:0}</style></head><body>` +
    `<form method="post" action="${adminPath}/login"><h1 style="margin:0;font-size:20px">EHA admin</h1>` +
    (error ? `<p role="alert">${htmlEscape(error)}</p>` : "") +
    `<label>Password<br><input type="password" name="password" autocomplete="current-password" required autofocus style="width:100%;box-sizing:border-box"></label>` +
    `<button type="submit">Log in</button></form></body></html>`;
}

function cryptoRandomUUID() {
  return require("node:crypto").randomUUID();
}

function createClubRequestReference(now, randomUUID = cryptoRandomUUID) {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const suffix = randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase();
  return `EHA-CLUB-${year}${month}-${suffix}`;
}

function securityHeaders(_req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    // No "preload": submitting to the browser preload list is practically
    // irreversible (it sticks for months after removal), so that step waits
    // until we're certain no http-only subdomain will ever need this domain.
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data: https://mc.yandex.ru https://*.mc.yandex.ru https://mc.yandex.com https://*.mc.yandex.com https://www.google-analytics.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://mc.yandex.ru https://mc.yandex.com https://www.googletagmanager.com https://hub.5.231.31.3.sslip.io; frame-src https://challenges.cloudflare.com https://mc.yandex.ru https://mc.yandex.com; connect-src 'self' https://challenges.cloudflare.com https://mc.yandex.ru https://*.mc.yandex.ru https://mc.yandex.com https://*.mc.yandex.com https://mc.yandex.md https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://hub.5.231.31.3.sslip.io; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  });
  next();
}

// Theme boot: sets <html data-theme> before first paint so the page never
// flashes the wrong palette. The site always opens in the dark navy theme;
// light is used only when the visitor picked it with the header toggle in
// site.js (owner's decision, 16 Nov 2026: the system preference is ignored).
// Runs inline and first in <head> additions, ahead of the critical CSS.
const THEME_BOOT = `<meta name="color-scheme" content="dark light"><script>(function(){var t;try{t=localStorage.getItem("eha-theme")}catch(e){}document.documentElement.setAttribute("data-theme",t==="light"?"light":"dark")})()</script>`;

// Yandex Metrika is not loaded server-side: site.js injects tag.js and calls
// ym(...,'init',...) only after the visitor accepts analytics cookies (the same
// choice GA4 Consent Mode reads), so no request reaches mc.yandex.ru before
// consent. No noscript pixel either: it cannot be consent-gated.
const YANDEX_METRIKA = "";

// Consent Mode v2: analytics_storage defaults to denied and is only granted
// once the cookie banner in site.js reads an accepted choice from
// localStorage — either just now or from a previous visit. Must run before
// the gtag.js script tag so no event fires with an undefined consent state.
// Page scripts whose URLs get a ?v= content version (see renderBody).
const VERSIONED_SCRIPTS = ["assets/level-calculator.js", "assets/transfer-calendar.js", "assets/cost-calculator.js", "assets/season-cost-data.js", "assets/season-cost-estimator.js", "assets/readiness-checklist.js", "assets/available-players.js", "assets/club-brief.js", "assets/intake-form.js", "assets/leagues.ru.js", "assets/leagues.en.js"];

const GOOGLE_ANALYTICS = `<!-- Google tag (gtag.js) --><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{analytics_storage:'denied'});</script><script async src="https://www.googletagmanager.com/gtag/js?id=G-TPD2W77SZ3"></script><script>gtag('js',new Date());(function(){var u=new URL(location.href);u.searchParams.delete('ref');u.searchParams.delete('token');gtag('config','G-TPD2W77SZ3',{page_location:u.href})})();</script><!-- /Google tag -->`;

// Cache-busting: CSS/JS are cached for a week, so their URLs must change when the
// file changes — otherwise returning visitors keep the stale version for days.
let assetVersions = null;
function assetVersion(config, file) {
  if (!assetVersions) {
    assetVersions = {};
    for (const name of ["styles.css", "site.js", ...VERSIONED_SCRIPTS]) {
      try { assetVersions[name] = Math.round(fs.statSync(path.join(config.publicDir, name)).mtimeMs).toString(36); }
      catch { assetVersions[name] = "0"; }
    }
  }
  return assetVersions[file] || "0";
}

// Per-article share image when public/assets/covers/<slug>.jpg exists. Covers
// are shared across languages, so only the base URL differs per locale.
let coverCache = null;
function coverFor(config, logicalPath, baseUrl) {
  if (!coverCache) {
    try { coverCache = new Set(fs.readdirSync(path.join(config.publicDir, "assets", "covers"))); }
    catch { coverCache = new Set(); }
  }
  const slug = logicalPath.split("/").filter(Boolean).pop();
  return slug && coverCache.has(`${slug}.jpg`)
    ? `${baseUrl}/assets/covers/${slug}.jpg`
    : `${baseUrl}/assets/og-cover.jpg`;
}

// The .webp (not the .jpg used for og:image) is what the on-page <img> in
// .article-figure actually requests, and is almost always that page's LCP
// element — so it's the file worth preloading, when one exists.
function coverWebpFor(config, logicalPath) {
  if (!coverCache) {
    try { coverCache = new Set(fs.readdirSync(path.join(config.publicDir, "assets", "covers"))); }
    catch { coverCache = new Set(); }
  }
  const slug = logicalPath.split("/").filter(Boolean).pop();
  return slug && coverCache.has(`${slug}.webp`) ? `/assets/covers/${slug}.webp` : null;
}

function htmlEscape(value) {
  return String(value)
    .replaceAll("&", "&amp;").replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Build Open Graph + Twitter Card tags from the page's own <title>/description.
function buildSocialTags(html, pageUrl, isArticle, imageUrl, locale) {
  if (html.includes('property="og:title"')) return ""; // page already declares its own OG
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
  if (!titleMatch) return "";
  const fullTitle = titleMatch[1].trim();
  const ogTitle = htmlEscape(fullTitle.split(" | ")[0].trim());
  const ogDesc = htmlEscape((descMatch ? descMatch[1] : "").trim());
  const url = htmlEscape(pageUrl);
  const img = htmlEscape(imageUrl);
  return `<meta property="og:type" content="${isArticle ? "article" : "website"}">` +
    `<meta property="og:site_name" content="European Hockey Agency">` +
    `<meta property="og:locale" content="${locale === "en" ? "en_US" : "ru_RU"}">` +
    `<meta property="og:title" content="${ogTitle}">` +
    `<meta property="og:description" content="${ogDesc}">` +
    `<meta property="og:url" content="${url}">` +
    `<meta property="og:image" content="${img}">` +
    `<meta property="og:image:width" content="1200">` +
    `<meta property="og:image:height" content="630">` +
    `<meta name="twitter:card" content="summary_large_image">` +
    `<meta name="twitter:title" content="${ogTitle}">` +
    `<meta name="twitter:description" content="${ogDesc}">` +
    `<meta name="twitter:image" content="${img}">`;
}

// The only files served from the shared public/ root (everything else lives in a
// language directory). Keep in sync with the actual contents of public/.
const SHARED_ROOT_ALLOW = /^\/(?:assets\/|favicon\.(?:svg|ico)$|robots\.txt$|llms\.txt$|site\.js$|styles\.css$|google[0-9a-f]+\.html$|yandex_[0-9a-f]+\.html$)/i;

function servePublic(req, res, config, now, schemaState) {
  let pathname;
  try {
    pathname = decodeURIComponent(req.path);
  } catch {
    return res.status(400).type("text").send("Bad request");
  }
  if (pathname.includes("\0")) return res.status(400).type("text").send("Bad request");

  const resolved = resolveLocale(req.headers.host, pathname, config);
  if (resolved.redirect) {
    // Keep ?utm_… and other query parameters across the 301.
    const qi = req.originalUrl.indexOf("?");
    return res.redirect(resolved.redirect.status, resolved.redirect.location + (qi >= 0 ? req.originalUrl.slice(qi) : ""));
  }
  const { locale, root, logicalPath, urlPrefix = "" } = resolved;
  const queryString = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";

  // One URL per page: /index.html, /ru/index.html and /<page>.html are 301s to
  // the clean URL, and the bare /ru prefix to /ru/ (the canonical RU home).
  if (urlPrefix && req.path === urlPrefix) return res.redirect(301, `${urlPrefix}/${queryString}`);
  if (/\.html$/i.test(logicalPath) && !SHARED_ROOT_ALLOW.test(logicalPath)) {
    const clean = logicalPath.replace(/\.html$/i, "").replace(/\/index$/i, "/");
    if (clean !== "/404" && !clean.startsWith("//")) return res.redirect(301, `${urlPrefix}${clean === "/" && urlPrefix ? "/" : clean}${queryString}`);
  }
  // The error page itself is not a page: a real 404 status, not 200 + noindex.
  if (/^\/404(\.html)?$/i.test(logicalPath)) return serveNotFound(req, res, config, locale, root);

  const requested = logicalPath === "/" ? "/index.html"
    : (path.extname(logicalPath) ? logicalPath : `${logicalPath}.html`);
  const publicRoot = path.resolve(config.publicDir) + path.sep;
  // Try the language directory first. The shared root holds only assets and the
  // handful of language-neutral files below (styles, script, favicon, robots,
  // search-engine verification), so it is tried ONLY for those — otherwise a
  // language path like /ru/ru/services would resolve against the shared root and
  // serve a duplicate URL that should have 404'd.
  const candidates = [path.resolve(config.publicDir, root, `.${requested}`)];
  if (SHARED_ROOT_ALLOW.test(requested)) {
    candidates.push(path.resolve(config.publicDir, `.${requested}`));
  }
  const seasonPlan = logicalPath === "/contact" && new URLSearchParams(queryString).get("intent")?.trim() === "season_plan";
  const context = { locale, logicalPath, urlPrefix, now, schemaState, seasonPlan };

  const tryNext = (index) => {
    if (index >= candidates.length) {
      // Pages live at slash-less URLs; send /services/ to /services instead of
      // a 404. "//host/" is left alone so the Location can't leave the site.
      const trimmed = req.path.replace(/\/+$/, "");
      if (trimmed && trimmed !== req.path && !trimmed.startsWith("//")) {
        const query = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
        return res.redirect(301, `${trimmed}${query}`);
      }
      return serveNotFound(req, res, config, locale, root);
    }
    const filePath = candidates[index];
    if (!filePath.startsWith(publicRoot)) return res.status(403).type("text").send("Forbidden");
    fs.readFile(filePath, (error, data) => {
      if (error) return tryNext(index + 1);
      const extension = path.extname(filePath);
      if (extension === ".html") {
        const source = path.relative(config.publicDir, filePath).split(path.sep).join("/");
        res.set("X-EHA-Source", source);
        res.set("X-EHA-Source-SHA256", createHash("sha256").update(data).digest("hex"));
      }
      sendBody(req, res, renderBody(data, extension, config, context), extension, 200);
    });
  };
  tryNext(0);
}

// Applies template tokens and, for HTML, injects social tags + analytics.
// `context` carries the resolved locale and the language-neutral logical path.
const MEASUREMENTS_BLOCK = /<!-- MEASUREMENTS:START -->([\s\S]*?)<!-- MEASUREMENTS:END -->/;
function applyMeasurements(html, required, inMain = required) {
  html = html.replaceAll("{{MEASUREMENTS}}", required ? "required" : "optional");
  const match = html.match(MEASUREMENTS_BLOCK);
  if (!match) return html.replace("<!-- MEASUREMENTS_SLOT -->", "");
  if (!inMain) return html.replace("<!-- MEASUREMENTS_SLOT -->", "").replace(MEASUREMENTS_BLOCK, "$1");
  const block = !required ? match[1] : match[1].replace(/<(input|select)\b([^>]*name="(?:heightCm|weightKg|stickHand)"[^>]*)>/g, "<$1$2 required>");
  return html.replace(MEASUREMENTS_BLOCK, "").replace("<!-- MEASUREMENTS_SLOT -->", block);
}

// Article / BlogPosting / NewsArticle JSON-LD without "image" gets the page's
// own og:image (the social preview the page already declares), so the
// structured data and the visible share image never disagree. Pages whose
// Article already names an image are left untouched.
const ARTICLE_TYPES = new Set(["Article", "NewsArticle", "BlogPosting"]);
function addArticleImage(html) {
  const og = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1];
  if (!og || !/^https?:\/\//.test(og)) return html;
  return html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (whole, open, body, close) => {
    let data;
    try { data = JSON.parse(body); } catch { return whole; }
    if (!data || !ARTICLE_TYPES.has(data["@type"]) || data.image) return whole;
    data.image = [og];
    return open + JSON.stringify(data).replace(/</g, "\\u003c") + close;
  });
}

function renderBody(data, extension, config, context) {
  if (![".html", ".txt", ".xml"].includes(extension)) return data;
  const { locale, logicalPath, urlPrefix = "", now, schemaState } = context;
  // baseUrlFor already returns .com for EN and .com/ru for RU, so canonical,
  // og:url, hreflang, sitemap and feed all read the same consolidated URLs.
  const baseUrl = baseUrlFor(locale, config);
  // English is at the domain root, so the {{EN}} link-prefix token is now empty
  // (kept only so any older template that still uses it resolves cleanly).
  // Russian internal links get the /ru/ prefix applied by prefixInternalLinks.
  const enPrefix = "";
  let html = data.toString("utf8")
    .replaceAll("{{BASE_URL}}", baseUrl)
    // Cross-locale absolute links, used only by the one-page bonus-locale
    // guides (sv/fi/cs/de) to point at the full EN/RU versions and at shared
    // /assets/ — those pages' own {{BASE_URL}} is locale-prefixed (.../sv),
    // so a plain {{BASE_URL}} would be wrong for a link into the EN/RU tree.
    .replaceAll("{{BASE_URL_EN}}", baseUrlFor("en", config))
    .replaceAll("{{BASE_URL_RU}}", baseUrlFor("ru", config))
    .replaceAll("{{EN}}", enPrefix)
    // Russian internal links are logical (no /ru/); prefixInternalLinks applies
    // the /ru/ prefix below, so the RU link-prefix token resolves to empty just
    // like {{EN}}. Without this the raw token shipped to the browser as a broken
    // relative URL (e.g. /ru/ligi/x/{{RU}}/services).
    .replaceAll("{{RU}}", "")
    .replaceAll("{{ALT_URL}}", altUrlFor(locale, logicalPath, config))
    .replaceAll("{{TURNSTILE_SITE_KEY}}", config.turnstileSiteKey)
    .replaceAll("{{CONTACT_EMAIL}}", config.contactEmail)
    .replaceAll("{{PRIVACY_POLICY_VERSION}}", config.privacyPolicyVersion);
  if (extension === ".html") html = addArticleImage(html);
  // Club requests are filtered per request (open, cleared for publication, not
  // past validUntil), so an expired request disappears without a redeploy.
  const clubNeedsLocale = extension === ".html" ? clubNeedsLocaleFor(logicalPath, locale) : null;
  if (clubNeedsLocale) {
    const subscribe = config.clubNeedsSubscriptionsEnabled ? clubNeedsSubs.renderSubscriptionBlock(clubNeedsLocale) : "";
    html = html.replace(CLUB_NEEDS_MARKER, renderClubNeeds(clubNeedsLocale, now ? now() : new Date()) + subscribe);
  }
  // Short application form: height, weight and stick hand live in the optional
  // details block; while the database still requires them they are moved back
  // into the main fields and marked required.
  // {{DEADLINE:<id>:<part>}} renders a shared deadline (src/deadlines.js) as a date in the page language.
  if (extension === ".html" && html.includes("{{DEADLINE:")) html = html.replace(/\{\{DEADLINE:([a-z0-9-]+):([a-z]+)\}\}/g, (_m, id, part) => deadline(id, part, locale, { time: false }));
  if (extension === ".html" && html.includes("{{ATTRIBUTION_LABELS}}")) html = html.replace("{{ATTRIBUTION_LABELS}}", JSON.stringify(labelsFor(locale)).replace(/</g, "\\u003c"));
  if (extension === ".html" && html.includes("{{MEASUREMENTS}}")) html = applyMeasurements(html, false, Boolean(context.seasonPlan)); // owner decision 18.12.2026: height, weight and stick hand are optional, in the details block (the season plan has none, so there they stay in the main form)
  // The pilot has no additional-details section. Move any required measurements
  // to the main form first, then remove the optional block from the response.
  if (extension === ".html" && context.seasonPlan) {
    html = html.replace(/<details class="form-more" id="form-more">[\s\S]*?<\/details>/, "");
  }
  // League profiles (src/league-profiles.js): league page body, FAQ JSON-LD and
  // rule summaries on country guides, all from one record per league.
  if (extension === ".html" && (html.includes("<!-- LEAGUE_") || html.includes("<!-- IMPORT_RULES_TABLE -->"))) html = applyLeagueProfiles(html, logicalPath, locale);
  if (extension === ".html" && (html.includes("<!-- LEAGUE_COMPARE:") || html.includes("<!-- LEAGUE_DEADLINES:") || html.includes("<!-- TRANSFER_CALENDAR -->") || html.includes("<!-- EHA_BYLINE -->"))) html = applyArticleBlocks(html, logicalPath, locale);
  if (extension === ".html") html = applyMidseason(html, logicalPath, locale, typeof now === "function" ? now() : new Date());
  if (extension === ".html" && urlPrefix) {
    html = prefixInternalLinks(html, urlPrefix);
  }
  if (extension === ".html") {
    const facts = leagueFacts(logicalPath, locale);
    if (facts) {
      // Classic league pages: before section 3. League-profile pages: before
      // the rules table (src/league-profile.js renders id="import-rules").
      if (html.includes('<section data-country-section="3"')) html = html.replace('<section data-country-section="3"', `${facts}<section data-country-section="3"`);
      else html = html.replace('<section class="league-profile-section" id="import-rules">', `${facts}<section class="league-profile-section" id="import-rules">`);
    }
    const editorial = leagueEditorial(logicalPath, locale);
    if (editorial) html = html.replace('<section data-country-section="11"', `${editorial}<section data-country-section="11"`);
    if (logicalPath === "/guides") html = html.replace('<section class="cta"', `${guideIndex(locale)}<section class="cta"`);
    else if (logicalPath.startsWith("/guides/")) html = html.replace("</main>", `${relatedGuides(logicalPath, locale)}</main>`);
    else if (logicalPath.startsWith("/leagues/") || logicalPath.startsWith("/ligi/")) html = html.replace("</main>", `${leagueRelatedLinks(logicalPath, locale)}</main>`);
  }
  if (extension === ".html" && config.hideSources) html = hideSources(html, logicalPath);
  if (extension === ".html" && !config.turnstileConfigured) {
    html = html
      .replace(/<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js" async defer><\/script>\s*/g, "")
      .replace(/<div class="cf-turnstile"[^>]*><\/div>/g, "");
  }
  if (extension === ".html") {
    const stylesheetHref = `/styles.css?v=${assetVersion(config, "styles.css")}`;
    html = html
      .replaceAll('href="/styles.css"', `href="${stylesheetHref}"`)
      .replaceAll('src="/site.js"', `src="/site.js?v=${assetVersion(config, "site.js")}"`);
    for (const name of VERSIONED_SCRIPTS) html = html.replaceAll(`src="/${name}"`, `src="/${name}?v=${assetVersion(config, name)}"`);
  }
  if (extension === ".html" && html.includes("</head>")) {
    const pageUrl = joinUrl(baseUrl, logicalPath);
    const isArticle = logicalPath.startsWith("/guides/");
    const social = buildSocialTags(html, pageUrl, isArticle, coverFor(config, logicalPath, baseUrl), locale);
    const fontSubset = locale === "ru" ? "oswald-cyrillic" : "oswald-latin"; // h1–h3 render in Oswald 700
    const bodyFontSubset = locale === "ru" ? "manrope-cyrillic" : "manrope-latin";
    const fontPreload = `<link rel="preload" as="font" href="/assets/fonts/${fontSubset}.woff2" type="font/woff2" crossorigin><link rel="preload" as="font" href="/assets/fonts/${bodyFontSubset}.woff2" type="font/woff2" crossorigin>`;
    const isCoverPage = logicalPath.startsWith("/guides/") || logicalPath.startsWith("/leagues/") || logicalPath.startsWith("/ligi/");
    const coverWebp = isCoverPage ? coverWebpFor(config, logicalPath) : null;
    let coverPreload = "";
    if (coverWebp) {
      coverPreload = `<link rel="preload" as="image" fetchpriority="high" href="${coverWebp}">`;
      // Preloading an image still marked loading="lazy" is a wasted, contradictory
      // hint, so the first (hero) article-figure image loses lazy-loading here.
      html = html.replace(/(<figure class="article-figure"><img[^>]*?)\s*loading="lazy"([^>]*>)/, '$1 fetchpriority="high"$2');
    }
    const criticalCss = readCriticalCss(config);
    const stylesheetHref = `/styles.css?v=${assetVersion(config, "styles.css")}`;
    // The full stylesheet is render-blocking on purpose. Loading it async
    // (media="print" + onload) painted inner pages with only the critical
    // header/hero rules and then re-laid them out: lab CLS 0.45–0.98 on
    // /for-players and /level-calculator (Nov 2026). The inline critical CSS
    // stays for the theme variables and the first-screen rules.
    const deferredStylesheet = `<link rel="stylesheet" href="${stylesheetHref}">`;
    const feedTitle = locale === "en" ? "EHA — resources for players" : "EHA — материалы для хоккеистов";
    const feed = `<link rel="alternate" type="application/rss+xml" title="${feedTitle}" href="${baseUrl}/feed.xml">`;
    // The leagues hub lists its member pages as an ItemList, mirroring the
    // countries hub, so both engines can read what the hub collects.
    const hubItemList = (logicalPath === "/european-leagues" || logicalPath === "/ligi-evropy")
      ? leaguesItemList(locale, baseUrl) : "";
    html = html.replace(`<link rel="stylesheet" href="${stylesheetHref}">`, deferredStylesheet)
      .replace("</head>", `${THEME_BOOT}${fontPreload}${coverPreload}<style data-critical-css>${criticalCss}</style>${social}${buildHreflang(logicalPath, locale, config)}${feed}${hubItemList}${YANDEX_METRIKA}${GOOGLE_ANALYTICS}</head>`);
  }
  // Accessibility: a keyboard/screen-reader "skip to content" link as the first
  // focusable element, jumping past the header straight to <main>. Injected
  // server-side so every page shares it; only added when there is a target.
  if (extension === ".html" && html.includes("<main")) {
    const skipText = locale === "ru" ? "Перейти к содержимому" : "Skip to content";
    html = html
      .replace(/<main(?![^>]*\sid=)/, '<main id="main"')
      .replace("<body>", `<body>\n<a class="skip-link" href="#main">${skipText}</a>`);
  }
  return Buffer.from(html);
}

function readCriticalCss(config) {
  try { return fs.readFileSync(path.join(config.publicDir, "assets", "critical.css"), "utf8"); }
  catch { return ""; }
}

function prefixInternalLinks(html, prefix) {
  const seg = prefix.replace(/^\/+/, ""); // "/ru" -> "ru"
  return html.replace(/href="\/([^"]*)"/g, (match, target) => {
    if (/^(?:assets\/|styles\.css(?:\?|$)|site\.js(?:\?|$)|favicon\.(?:svg|ico)$)/.test(target)) return match;
    // Idempotent: a link already under the prefix must not be prefixed again,
    // or it becomes a duplicate /ru/ru/... URL.
    if (target === seg || target.startsWith(`${seg}/`)) return match;
    return `href="${prefix}/${target}"`;
  });
}

function joinUrl(base, logicalPath) {
  return logicalPath === "/" ? `${base}/` : base + logicalPath;
}

// hreflang alternates for bilingual pages; empty for pages with no declared
// translation (assets, untranslated guides).
function buildHreflang(logicalPath, locale, config) {
  const alts = hreflangFor(logicalPath, locale, config);
  if (!alts) return "";
  return `<link rel="alternate" hreflang="ru" href="${htmlEscape(alts.ru)}">` +
    `<link rel="alternate" hreflang="en" href="${htmlEscape(alts.en)}">` +
    `<link rel="alternate" hreflang="x-default" href="${htmlEscape(alts.en)}">`;
}

function sendBody(req, res, body, extension, status = 200) {
  res.status(status);
  res.set("Content-Type", CONTENT_TYPES[extension] || "application/octet-stream");
  const cacheableHtml = extension === ".html" && status === 200;
  let cacheControl;
  if (extension === ".html") {
    cacheControl = cacheableHtml ? "public, max-age=0, must-revalidate" : "no-cache, no-store, must-revalidate";
  } else if (/\.(?:woff2?|ttf|otf|webp|jpe?g|png|gif|svg|ico|avif)$/i.test(req.path) || req.query.v !== undefined) {
    // Content-stable assets (fonts and images, whose contents change only under a
    // new filename) and ?v= cache-busted CSS/JS ship a new URL on every change,
    // so they can be cached for a year and never revalidated.
    cacheControl = "public, max-age=31536000, immutable";
  } else {
    cacheControl = "public, max-age=604800";
  }
  res.set("Cache-Control", cacheControl);
  if (cacheableHtml) {
    const etag = `"${createHash("sha256").update(body).digest("hex")}"`;
    res.set("ETag", etag);
    if (req.headers["if-none-match"] === etag) return res.status(304).end();
  }
  const compressible = [".html", ".css", ".js", ".svg", ".txt", ".xml"].includes(extension);
  const acceptedEncoding = req.headers["accept-encoding"] || "";
  if (compressible && /br/.test(acceptedEncoding)) {
    zlib.brotliCompress(body, (brotliError, compressed) => {
      if (brotliError) return res.send(body);
      res.set("Content-Encoding", "br");
      res.set("Vary", "Accept-Encoding");
      res.send(compressed);
    });
    return;
  }
  if (compressible && /gzip/.test(acceptedEncoding)) {
    zlib.gzip(body, (gzipError, compressed) => {
      if (gzipError) return res.send(body);
      res.set("Content-Encoding", "gzip");
      res.set("Vary", "Accept-Encoding");
      res.send(compressed);
    });
    return;
  }
  if (compressible) res.set("Vary", "Accept-Encoding");
  res.send(body);
}

// Branded 404 page in the requested language; falls back to plain text.
function serveNotFound(req, res, config, locale = "ru", root = "ru") {
  res.set("X-Robots-Tag", "noindex");
  fs.readFile(path.join(config.publicDir, root, "404.html"), (error, data) => {
    if (error) return res.status(404).type("text").send("Not found");
    sendBody(req, res, renderBody(data, ".html", config, { locale, logicalPath: "/404" }), ".html", 404);
  });
}

const SITEMAP_EXCLUDED = /^(404|application-success|google[0-9a-f]+|yandex_[0-9a-f]+)\.html$/i;

// Collect every .html page in one language's directory (public/<locale>/),
// excluding utility pages, with its git-based modification date when the
// deployment generated public/assets/lastmod.json. Slugs are language-neutral
// logical paths (the locale directory is not part of the URL).
function collectPages(publicDir, locale = "ru", lastmodPath = path.join(publicDir, "assets", "lastmod.json")) {
  const pages = [];
  const root = path.join(publicDir, locale);
  let lastmod = {};
  try { lastmod = JSON.parse(fs.readFileSync(lastmodPath, "utf8")); } catch { /* local checkout before deploy */ }
  const walk = (dir, prefix) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "assets") walk(full, `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith(".html") && !SITEMAP_EXCLUDED.test(entry.name)) {
        const slug = entry.name === "index.html" && prefix === "" ? "/" : `/${prefix}${entry.name.replace(/\.html$/, "")}`;
        // Only a date from the content-change map (scripts/generate-lastmod.js)
        // is used; without one the page has no lastmod rather than a guess
        // such as the deploy time.
        const relative = path.relative(path.join(publicDir, ".."), full).split(path.sep).join("/");
        const gitDate = lastmod[relative];
        const mtime = /^\d{4}-\d{2}-\d{2}$/.test(gitDate || "") ? new Date(`${gitDate}T00:00:00Z`) : null;
        pages.push({ slug, mtime, file: full });
      }
    }
  };
  walk(root, "");
  return pages;
}

function xmlEscape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function buildSitemap(config, locale = "ru") {
  const base = baseUrlFor(locale, config);
  // No <changefreq>/<priority>: Google ignores both and Yandex barely uses them,
  // so they are pure noise. <lastmod> (from the git commit map) is the only hint
  // the crawlers actually act on.
  const rows = collectPages(config.publicDir, locale, config.lastmodPath)
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map(({ slug, mtime }) => {
      // The same EN/RU pairs as the <link rel="alternate"> tags in the page head
      // (hreflangFor reads the PAGES table), so the two signals never disagree.
      // Bonus-locale pages (de/cs/fi/sv) join the cluster of their EN/RU
      // country guide, exactly as the alternates in the page heads do.
      const counterpart = EXTRA_LOCALE_COUNTERPART[locale];
      const alts = locale === "en" || locale === "ru" ? hreflangFor(slug, locale, config)
        : counterpart ? hreflangFor(counterpart, "en", config) : null;
      const extra = extraAlternatesFor(slug, locale, config);
      const link = (lang, href) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${xmlEscape(href)}"/>`;
      const links = alts
        ? extra.map(([l, u]) => link(l, u)).join("") + link("ru", alts.ru) + link("en", alts.en) + link("x-default", alts.en)
        : "";
      return `  <url><loc>${xmlEscape(joinUrl(base, slug))}</loc>${mtime ? `<lastmod>${mtime.toISOString().slice(0, 10)}</lastmod>` : ""}${links}</url>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join("\n")}\n</urlset>\n`;
}

const FEED_META = {
  ru: {
    title: "European Hockey Agency — материалы для хоккеистов",
    description: "Как найти клуб в Европе: лиги, резюме, видео, выбор уровня."
  },
  en: {
    title: "European Hockey Agency — resources for players",
    description: "How to find a club in Europe: leagues, resume, video, picking a level."
  },
  sv: { title: "European Hockey Agency — resurser för spelare", description: "Ishockey i Sverige: ligor, löner och tillstånd." },
  fi: { title: "European Hockey Agency — resursseja pelaajille", description: "Jääkiekko Suomessa: sarjat, palkat ja luvat." },
  cs: { title: "European Hockey Agency — zdroje pro hráče", description: "Hokej v Česku: soutěže, platy a víza." },
  de: { title: "European Hockey Agency — Ressourcen für Spieler", description: "Eishockey in Deutschland: Ligen, Gehälter und Visa." }
};

function buildFeed(config, locale = "ru") {
  const base = baseUrlFor(locale, config);
  const meta = FEED_META[locale] || FEED_META.ru;
  const items = collectPages(config.publicDir, locale, config.lastmodPath)
    .filter(({ slug }) => slug.startsWith("/guides/") || slug.startsWith("/leagues/") || slug.startsWith("/ligi/") || slug.startsWith("/news/") || slug.startsWith("/novosti/"))
    .sort((a, b) => (b.mtime ? b.mtime.getTime() : 0) - (a.mtime ? a.mtime.getTime() : 0))
    .map(({ slug, mtime, file }) => {
      let html = "";
      try { html = fs.readFileSync(file, "utf8"); } catch { /* skip content */ }
      const title = (html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || slug).split(" | ")[0].trim();
      const description = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1] || "";
      const url = joinUrl(base, slug);
      return `    <item>\n      <title>${xmlEscape(title)}</title>\n      <link>${xmlEscape(url)}</link>\n` +
        `      <guid isPermaLink="true">${xmlEscape(url)}</guid>\n${mtime ? `      <pubDate>${mtime.toUTCString()}</pubDate>\n` : ""}` +
        `      <description>${xmlEscape(description)}</description>\n    </item>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n` +
    `    <title>${xmlEscape(meta.title)}</title>\n` +
    `    <link>${xmlEscape(base)}/guides</link>\n` +
    `    <description>${xmlEscape(meta.description)}</description>\n` +
    `    <language>${locale}</language>\n${items.join("\n")}\n  </channel>\n</rss>\n`;
}

module.exports = {
  createApp,
  createRateLimiter,
  createClubRequestHandler,
  createClubRequestReference,
  servePublic,
  buildSitemap,
  buildFeed
};