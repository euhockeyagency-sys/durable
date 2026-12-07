const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const request = require("supertest");
const { createApp } = require("../src/app");
const { PAGES } = require("../src/locales");

function config(overrides = {}) {
  const primaryUrl = "https://eha.test";
  return {
    port: 3000,
    publicDir: require("node:path").join(__dirname, "..", "public"),
    // Consolidated single-domain model: English at the primary root, Russian
    // under /ru/, and a legacy Russian host kept only as a 301 source.
    siteUrl: primaryUrl,
    primaryUrl,
    primaryHost: "eha.test",
    enUrl: primaryUrl,
    ruUrl: `${primaryUrl}/ru`,
    ruPrefix: "/ru",
    legacyRuHost: "eha-legacy.test",
    contactEmail: "privacy@eha.test",
    privacyPolicyVersion: "test-v1",
    turnstileSiteKey: "test-site-key",
    trustProxy: false,
    applicationConfigured: true,
    missingApplicationKeys: [],
    turnstileConfigured: true,
    telegramConfigured: true,
    emailConfigured: true,
    ...overrides
  };
}

function serviceMock(options = {}) {
  const rows = {
    applications: [], application_files: [], application_notifications: [],
    club_requests: [], club_request_notifications: []
  };
  const uploaded = [];
  const removed = [];
  const supabase = {
    from(table) {
      return {
        async insert(value) {
          if (table === "applications" && options.persistenceFailure) return { error: new Error("database down") };
          if (table === "application_files" && options.metadataFailure) return { error: new Error("metadata down") };
          if (table === "application_notifications" && options.notificationAuditFailure) throw new Error("audit down");
          if (table === "club_requests" && options.clubPersistenceFailure) return { error: new Error("database down") };
          if (table === "club_request_notifications" && options.clubNotificationAuditFailure) throw new Error("audit down");
          rows[table].push(value);
          return { error: null };
        },
        update(patch) {
          return { async eq(column, id) {
            const row = rows[table].find((r) => r[column] === id);
            if (row) Object.assign(row, patch);
            return { error: row ? null : new Error("not found") };
          } };
        },
        select() {
          return {
            order() { return this; },
            limit() { return Promise.resolve({ data: rows[table], error: null }); }
          };
        },
        delete() {
          return { async eq(_column, id) { rows[table] = rows[table].filter((row) => row.id !== id && row.application_id !== id); return { error: null }; } };
        }
      };
    },
    storage: {
      from() {
        return {
          async upload(storagePath) { uploaded.push(storagePath); return { error: options.uploadFailure ? new Error("upload down") : null }; },
          async remove(paths) { removed.push(...paths); return { error: null }; }
        };
      }
    }
  };
  return {
    rows, uploaded, removed, supabase,
    async verifyTurnstile() {
      if (options.turnstileError) throw new Error("turnstile down");
      return { success: !options.turnstileInvalid };
    },
    async sendEmail() { if (options.emailFailure) throw new Error("email down"); return "email-id"; },
    async sendTelegram() { if (options.telegramFailure) throw new Error("telegram down"); return "telegram-id"; },
    async sendClubRequestEmail() { if (options.clubEmailFailure) throw new Error("email down"); return "club-email-id"; },
    async sendClubRequestTelegram() { if (options.clubTelegramFailure) throw new Error("telegram down"); return "club-telegram-id"; }
  };
}

function validRequest(agent, overrides = {}) {
  const fields = {
    playerName: "Иван Иванов",
    birthYear: "2000",
    citizenship: "Беларусь",
    currentClub: "HC Test",
    position: "forward",
    heightCm: "185",
    weightKg: "85",
    stickHand: "left",
    phone: "+375291234567",
    email: "ivan@example.com",
    eliteProspectsUrl: "https://www.eliteprospects.com/player/123/test",
    dataConsent: "true",
    "cf-turnstile-response": "valid-token",
    ...overrides
  };
  let call = agent.post("/api/applications");
  for (const [name, value] of Object.entries(fields)) call = call.field(name, value);
  return call;
}

function validClubRequest(agent, overrides = {}) {
  return agent.post("/api/club-request").send({
    clubName: "HC Test",
    contactName: "Anna Smith",
    email: "anna@example.com",
    country: "Poland",
    positionNeeded: "Centre",
    level: "Senior Division 1",
    message: "Two-way centre available from August.",
    dataConsent: true,
    turnstileToken: "valid-token",
    locale: "en",
    ...overrides
  });
}

test("redirects www and the legacy Russian host onto the primary domain", async () => {
  const app = createApp({ config: config(), services: serviceMock() });

  for (const [host, path, expected] of [
    // www of the primary domain -> primary root, path and query preserved.
    ["www.eha.test", "/guides/hockey-in-poland?source=www", "https://eha.test/guides/hockey-in-poland?source=www"],
    // Legacy Russian domain -> the /ru/ tree on the primary domain.
    ["eha-legacy.test", "/guides/hokkej-v-polshe?source=www", "https://eha.test/ru/guides/hokkej-v-polshe?source=www"],
    ["eha-legacy.test", "/", "https://eha.test/ru/"],
    ["www.eha-legacy.test", "/services", "https://eha.test/ru/services"]
  ]) {
    const response = await request(app).get(path).set("Host", host).expect(301);
    assert.equal(response.headers.location, expected);
  }
});

test("redirects Railway platform hosts to the primary origin", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app)
    .get("/guides/hockey-in-poland")
    .set("Host", "euro-hockey-agency-production.up.railway.app")
    .expect(301);
  assert.equal(response.headers.location, "https://eha.test/guides/hockey-in-poland");
});

test("serves the primary domain without redirecting", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  await request(app).get("/").set("Host", "eha.test").expect(200);
  await request(app).get("/ru/").set("Host", "eha.test").expect(200);
});

test("a trailing slash redirects to the slash-less page and keeps the query", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const cases = [
    ["/services/", "/services"],
    ["/leagues/sweden-hockeyettan/?utm_source=x", "/leagues/sweden-hockeyettan?utm_source=x"],
    ["/ru/guides/", "/ru/guides"],
    ["/sv/ishockey-i-sverige/", "/sv/ishockey-i-sverige"]
  ];
  for (const [from, to] of cases) {
    const response = await request(app).get(from).set("Host", "eha.test").expect(301);
    assert.equal(response.headers.location, to);
    await request(app).get(to).set("Host", "eha.test").expect(200);
  }
  await request(app).get("/no-such-page/").set("Host", "eha.test").expect(301);
  await request(app).get("/no-such-page").set("Host", "eha.test").expect(404);
  const external = await request(app).get("//evil.example/").set("Host", "eha.test");
  assert.notEqual(external.headers.location, "//evil.example");
});

test("HTML responses support revalidation with ETag", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const first = await request(app).get("/").set("Host", "eha.test").expect(200);
  assert.match(first.headers.etag, /^"[a-f0-9]{64}"$/);
  assert.equal(first.headers["cache-control"], "public, max-age=0, must-revalidate");
  await request(app).get("/").set("Host", "eha.test").set("If-None-Match", first.headers.etag).expect(304);
});

test("rendered pages preload the locale-specific Oswald subset", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const en = await request(app).get("/").set("Host", "eha.test").expect(200);
  const ru = await request(app).get("/ru/").set("Host", "eha.test").expect(200);
  assert.match(en.text, /preload" as="font" href="\/assets\/fonts\/oswald-latin\.woff2/);
  assert.match(ru.text, /preload" as="font" href="\/assets\/fonts\/oswald-cyrillic\.woff2/);
});

test("rendered HTML sets the theme before first paint and ships both palettes", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").set("Host", "eha.test");
  const boot = response.text.indexOf('localStorage.getItem("eha-theme")');
  const critical = response.text.indexOf("<style data-critical-css>");
  assert.ok(boot > 0 && boot < critical, "theme boot script must run before the critical CSS");
  assert.match(response.text, /<meta name="color-scheme" content="dark light">/);
  assert.match(response.text, /setAttribute\("data-theme",t==="light"\?"light":"dark"\)/, "dark is the default; light only when saved");
  assert.doesNotMatch(response.text, /prefers-color-scheme/, "the system preference must not pick the theme");
  assert.match(response.text, /:root\[data-theme="light"\]\{--bg:/);
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "styles.css"), "utf8");
  assert.match(css, /:root\[data-theme="light"\],/);
  assert.match(css, /\.theme-toggle\{/);
});

test("rendered HTML inlines critical CSS and loads the full stylesheet without a layout-shifting async swap", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").set("Host", "eha.test").expect(200);
  assert.match(response.text, /<style data-critical-css>/);
  assert.match(response.text, /<link rel="stylesheet" href="\/styles\.css\?v=[a-z0-9]+">/);
  assert.doesNotMatch(response.text, /media="print" onload=/);
});

test("the sitemap carries lastmod from the content-change map only, and no changefreq or priority noise", async () => {
  const os = require("node:os");
  const lastmodPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lastmod-")), "lastmod.json");
  fs.writeFileSync(lastmodPath, JSON.stringify({ "public/en/agent.html": "2026-11-17" }));
  const app = createApp({ config: config({ lastmodPath }), services: serviceMock() });
  const res = await request(app).get("/sitemap.xml").set("Host", "eha.test").expect(200);
  assert.match(res.text, /<loc>https:\/\/eha\.test\/agent<\/loc><lastmod>2026-11-17<\/lastmod><xhtml:link/);
  // a page without a content date gets no lastmod instead of the deploy time
  assert.match(res.text, /<loc>https:\/\/eha\.test\/services<\/loc><xhtml:link/);
  assert.equal((res.text.match(/<lastmod>/g) || []).length, 1);
  assert.doesNotMatch(res.text, /<changefreq>/);
  assert.doesNotMatch(res.text, /<priority>/);
});

test("the leagues hub carries an ItemList of its league pages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  for (const [route, host, needle] of [
    ["/european-leagues", "eha.test", "https://eha.test/leagues/"],
    ["/ru/ligi-evropy", "eha.test", "https://eha.test/ru/ligi/"]
  ]) {
    const res = await request(app).get(route).set("Host", host).expect(200);
    assert.match(res.text, /"@type":"ItemList"/);
    assert.match(res.text, /"@type":"ListItem"/);
    assert.ok(res.text.includes(needle), `${route} ItemList should link ${needle}`);
  }
});

test("the guides hub links every published guide in both languages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const guidePages = PAGES.filter((p) => p.en.startsWith("/guides/"));
  for (const [route, column, prefix] of [["/guides", "en", ""], ["/ru/guides", "ru", "/ru"]]) {
    const res = await request(app).get(route).set("Host", "eha.test").expect(200);
    assert.match(res.text, /class="guide-index/);
    const missing = guidePages
      .map((p) => `${prefix}${p[column]}`)
      .filter((href) => !res.text.includes(`href="${href}"`));
    assert.deepEqual(missing, [], `guides hub ${route} is missing links:\n${missing.join("\n")}`);
  }
});

test("related-guides links give every guide at least three inbound links", () => {
  const { GUIDES, relatedGuides } = require("../src/guide-index");
  const inbound = new Map(GUIDES.map((g) => [g.en, 0]));
  for (const g of GUIDES) {
    const html = relatedGuides(`/guides/${g.en}`, "en");
    for (const target of GUIDES) {
      if (html.includes(`href="/guides/${target.en}"`)) inbound.set(target.en, inbound.get(target.en) + 1);
    }
  }
  const thin = [...inbound].filter(([, n]) => n < 3).map(([slug, n]) => `${slug}: ${n}`);
  assert.deepEqual(thin, [], `guides with fewer than 3 inbound related-links:\n${thin.join("\n")}`);
});

test("a guide page renders the related-guides block in both languages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const en = await request(app).get("/guides/hockey-in-estonia").set("Host", "eha.test").expect(200);
  assert.match(en.text, /class="related-guides/);
  assert.ok((en.text.match(/class="related-list"[\s\S]*?<\/ul>/)[0].match(/<a /g) || []).length >= 3);
  const ru = await request(app).get("/ru/guides/hokkej-v-estonii").set("Host", "eha.test").expect(200);
  assert.match(ru.text, /Ещё материалы по теме/);
});

test("priority league pages receive distinct editorial assessments in both languages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const routes = [
    "/leagues/czechia-maxa-liga", "/leagues/czechia-tipsport-extraliga",
    "/leagues/germany-del2", "/leagues/germany-oberliga",
    "/leagues/denmark-1-division", "/leagues/denmark-metal-ligaen",
    "/leagues/poland-1-liga-mhl", "/leagues/poland-tauron-hokej-liga",
    "/ru/ligi/chehiya-maxa-liga", "/ru/ligi/chehiya-tipsport-extraliga",
    "/ru/ligi/germaniya-del2", "/ru/ligi/germaniya-oberliga",
    "/ru/ligi/daniya-1-division", "/ru/ligi/daniya-metal-ligaen",
    "/ru/ligi/polsha-1-liga-mhl", "/ru/ligi/polsha-tauron-hokej-liga"
  ];
  for (const route of routes) {
    const response = await request(app).get(route).set("Host", "eha.test").expect(200);
    assert.match(response.text, /class="editorial-assessment"/);
  }
});

test("league pages with verified facts render a season-labelled club table in both languages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const en = await request(app).get("/leagues/finland-mestis").set("Host", "eha.test").expect(200);
  assert.match(en.text, /Clubs: 2025\/26 season/);
  assert.match(en.text, /<table[ >]/);
  assert.match(en.text, /Kokkola/);
  assert.match(en.text, /rel="nofollow noopener"/); // sources cited, external and non-endorsing
  const ru = await request(app).get("/ru/ligi/finlyandiya-mestis").set("Host", "eha.test").expect(200);
  assert.match(ru.text, /Клубы: сезон 2025\/26/);
  assert.match(ru.text, /Коккола/);
});

test("club tables cover multiple leagues, with an arena column only when data exists", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  // Full table: Swiss NL carries arena + capacity columns.
  const swiss = await request(app).get("/leagues/switzerland-national-league").set("Host", "eha.test").expect(200);
  assert.match(swiss.text, /PostFinance Arena/);
  assert.match(swiss.text, /<th>Capacity<\/th>/);
  // Club-and-city-only: Slovak Extraliga must NOT invent an arena column.
  const slovak = await request(app).get("/leagues/slovakia-tipsport-liga").set("Host", "eha.test").expect(200);
  assert.match(slovak.text, /HC Košice/);
  assert.doesNotMatch(slovak.text, /<th>Arena<\/th>/);
  // Russian mirror resolves and localises the city.
  const swissRu = await request(app).get("/ru/ligi/shvejcariya-national-league").set("Host", "eha.test").expect(200);
  assert.match(swissRu.text, /Цюрих/);
  // ICEHL club information lives in the page templates; the legacy season table is deliberately not appended.
  const icehl = await request(app).get("/leagues/austria-ice-hockey-league").set("Host", "eha.test").expect(200);
  assert.match(icehl.text, /Ljubljana/);
  assert.doesNotMatch(icehl.text, /class="league-clubs"/);
  const icehlRu = await request(app).get("/ru/ligi/avstriya-ice-hockey-league").set("Host", "eha.test").expect(200);
  assert.match(icehlRu.text, /Словения/);
  assert.doesNotMatch(icehlRu.text, /class="league-clubs"/);
  // Ligue Magnus has arenas but no capacities: Arena column shown, Capacity not.
  const magnus = await request(app).get("/leagues/france-ligue-magnus").set("Host", "eha.test").expect(200);
  assert.match(magnus.text, /<th>Arena<\/th>/);
  assert.doesNotMatch(magnus.text, /<th>Capacity<\/th>/);
});

test("compresses HTML with Brotli when the client supports it", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").set("Host", "eha.test").set("Accept-Encoding", "br").expect(200);
  assert.equal(response.headers["content-encoding"], "br");
  assert.equal(response.headers.vary, "Accept-Encoding");
});

test("robots.txt advertises both sitemaps on the primary origin", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app)
    .get("/robots.txt")
    .set("Host", "eha.test")
    .expect(200);
  assert.match(response.text, /Sitemap: https:\/\/eha\.test\/sitemap\.xml/);
  assert.match(response.text, /Sitemap: https:\/\/eha\.test\/ru\/sitemap\.xml/);
});

test("does not load an invalid Turnstile widget when captcha is not configured", async () => {
  const app = createApp({
    config: config({ turnstileConfigured: false, turnstileSiteKey: "" }),
    services: serviceMock()
  });
  const response = await request(app).get("/for-clubs").expect(200);
  assert.doesNotMatch(response.text, /challenges\.cloudflare\.com\/turnstile/);
  assert.doesNotMatch(response.text, /class="cf-turnstile"/);
});

test("loads Turnstile when captcha is configured", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/for-clubs").expect(200);
  assert.match(response.text, /challenges\.cloudflare\.com\/turnstile/);
  assert.match(response.text, /class="cf-turnstile" data-sitekey="test-site-key"/);
});

test("loads Google Analytics with consent defaulted to denied", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").expect(200);
  assert.match(response.text, /gtag\('consent','default',\{analytics_storage:'denied'\}\)/);
  assert.match(response.text, /googletagmanager\.com\/gtag\/js\?id=G-TPD2W77SZ3/);
  assert.match(response.headers["content-security-policy"], /https:\/\/www\.googletagmanager\.com/);
});

test("stores a valid club request in Supabase and notification audits", async () => {
  const services = serviceMock();
  const app = createApp({ config: config({ clubRequestConfigured: true }), services, now: () => new Date("2026-07-23T12:00:00Z") });
  const response = await validClubRequest(request(app)).expect(201);
  assert.equal(response.body.ok, true);
  assert.match(response.body.reference, /^EHA-CLUB-202607-[A-F0-9]{6}$/);
  assert.equal(services.rows.club_requests.length, 1);
  assert.equal(services.rows.club_requests[0].status, "new");
  assert.deepEqual(services.rows.club_request_notifications.map((row) => row.status), ["sent", "sent"]);
});

test("returns 503 and stores nothing when club request persistence fails", async () => {
  const services = serviceMock({ clubPersistenceFailure: true });
  const app = createApp({ config: config({ clubRequestConfigured: true }), services });
  await validClubRequest(request(app)).expect(503);
  assert.equal(services.rows.club_requests.length, 0);
});

test("club request accepts phone when email is empty", async () => {
  const services = serviceMock();
  const app = createApp({ config: config({ clubRequestConfigured: true }), services });
  await validClubRequest(request(app), { email: "", phone: "+48123456789" }).expect(201);
});

test("club request requires at least one contact method", async () => {
  const services = serviceMock();
  const app = createApp({ config: config({ clubRequestConfigured: true }), services });
  const response = await validClubRequest(request(app), { email: "", phone: "" }).expect(400);
  assert.ok(response.body.errors.email);
  assert.ok(response.body.errors.phone);
});

test("club request honeypot prevents notification delivery", async () => {
  let calls = 0;
  const services = serviceMock();
  services.sendClubRequestEmail = async () => { calls += 1; };
  services.sendClubRequestTelegram = async () => { calls += 1; };
  const app = createApp({ config: config({ clubRequestConfigured: true }), services });
  await validClubRequest(request(app), { website: "https://spam.example" }).expect(400);
  assert.equal(calls, 0);
});

test("keeps a saved club request when a notification channel fails", async () => {
  const services = serviceMock({ clubEmailFailure: true });
  const app = createApp({ config: config({ clubRequestConfigured: true }), services });
  const response = await validClubRequest(request(app)).expect(201);
  assert.equal(response.body.ok, true);
  assert.equal(services.rows.club_requests.length, 1);
  const statuses = services.rows.club_request_notifications.map((row) => row.status).sort();
  assert.deepEqual(statuses, ["failed", "sent"]);
});

const ADMIN_PASSWORD = "test-admin-password-1234";
const adminConfig = () => config({ adminConfigured: true, adminPassword: ADMIN_PASSWORD });

async function adminLogin(app, password = ADMIN_PASSWORD) {
  const response = await request(app).post("/admin/login").type("form").send({ password });
  const cookie = (response.headers["set-cookie"] || []).map((entry) => entry.split(";")[0]).find((entry) => entry.startsWith("eha_admin="));
  return { response, cookie };
}

function csrfFrom(html) {
  return html.match(/name="csrf" value="([a-f0-9]+)"/)[1];
}

test("the admin routes are absent without an admin password", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  await request(app).get("/admin").expect(404);
  await request(app).get("/admin/login").expect(404);
});

test("admin requires a login: anonymous requests are redirected and the old secret URL is gone", async () => {
  const app = createApp({ config: adminConfig(), services: serviceMock() });
  const anonymous = await request(app).get("/admin").expect(303);
  assert.equal(anonymous.headers.location, "/admin/login");
  await request(app).post("/admin/status").type("form").send({ table: "applications", id: "x", status: "new" }).expect(303);
  await request(app).get("/admin/test-admin-secret-1234").expect(404);
  const login = await request(app).get("/admin/login").expect(200);
  assert.equal(login.headers["x-robots-tag"], "noindex");
  assert.equal(login.headers["cache-control"], "no-store");
  assert.match(login.text, /type="password"/);
});

test("wrong password is rejected without a session; correct password sets a hardened cookie", async () => {
  const app = createApp({ config: adminConfig(), services: serviceMock() });
  const bad = await adminLogin(app, "not-the-password");
  assert.equal(bad.response.status, 401);
  assert.equal(bad.cookie, undefined);
  const empty = await request(app).post("/admin/login").type("form").send({}).expect(401);
  assert.equal((empty.headers["set-cookie"] || []).length, 0);

  const good = await adminLogin(app);
  assert.equal(good.response.status, 303);
  assert.equal(good.response.headers.location, "/admin");
  const setCookie = good.response.headers["set-cookie"][0];
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /Path=\/admin/);
  assert.doesNotMatch(setCookie, new RegExp(ADMIN_PASSWORD));
});

test("admin session rejects tampered and expired cookies and dies with a password change", async () => {
  let clock = new Date("2026-07-18T12:00:00Z");
  const app = createApp({ config: adminConfig(), services: serviceMock(), now: () => clock });
  const { cookie } = await adminLogin(app);
  await request(app).get("/admin").set("Cookie", cookie).expect(200);
  await request(app).get("/admin").set("Cookie", `${cookie}0`).expect(303);
  const [name, value] = cookie.split("=");
  const forged = value.split(".").map((part, index) => (index === 0 ? String(Number(part) + 86400000) : part)).join(".");
  await request(app).get("/admin").set("Cookie", `${name}=${forged}`).expect(303);

  const rotated = createApp({ config: config({ adminConfigured: true, adminPassword: "another-password-5678" }), services: serviceMock(), now: () => clock });
  await request(rotated).get("/admin").set("Cookie", cookie).expect(303);

  clock = new Date("2026-07-19T12:00:01Z");
  await request(app).get("/admin").set("Cookie", cookie).expect(303);
});

test("login attempts are rate limited", async () => {
  const app = createApp({ config: adminConfig(), services: serviceMock() });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await request(app).post("/admin/login").type("form").send({ password: "wrong" }).expect(401);
  }
  const limited = await request(app).post("/admin/login").type("form").send({ password: ADMIN_PASSWORD }).expect(429);
  assert.match(limited.text, /Too many attempts/);
  assert.equal((limited.headers["set-cookie"] || []).length, 0);
});

test("admin page lists applications and club requests with noindex", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(201);
  await validClubRequest(request(app)).expect(201);
  const { cookie } = await adminLogin(app);
  const response = await request(app).get("/admin").set("Cookie", cookie).expect(200);
  assert.equal(response.headers["x-robots-tag"], "noindex");
  assert.equal(response.headers["cache-control"], "no-store");
  assert.match(response.text, /Иван Иванов/);
  assert.match(response.text, /HC Test/);
});

test("admin status update needs a session and a valid CSRF token, and rejects an unknown status", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(201);
  const applicationId = services.rows.applications[0].id;
  const { cookie } = await adminLogin(app);
  const csrf = csrfFrom((await request(app).get("/admin").set("Cookie", cookie)).text);
  const post = (fields) => request(app).post("/admin/status").set("Cookie", cookie).type("form").send(fields);

  await post({ table: "applications", id: applicationId, status: "contacted" }).expect(403);
  await post({ table: "applications", id: applicationId, status: "contacted", csrf: "0".repeat(64) }).expect(403);
  assert.equal(services.rows.applications[0].status, "new");

  await post({ table: "applications", id: applicationId, status: "contacted", csrf }).expect(303);
  assert.equal(services.rows.applications[0].status, "contacted");
  await post({ table: "applications", id: applicationId, status: "not-a-real-status", csrf }).expect(400);
});


test("admin shows and filters applicant source context", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app), { playerName: "Parent Lead", applicantType: "parent_guardian", parentName: "Parent", parentContact: "parent@example.com", parentConsent: "true", sourcePage: "/junior-hockey-for-parents", intent: "assessment" }).expect(201);
  await validRequest(request(app), { playerName: "Player Lead" }).expect(201);
  const { cookie } = await adminLogin(app);
  const parent = await request(app).get("/admin?applicant=parent_guardian").set("Cookie", cookie).expect(200);
  assert.match(parent.text, /Parent Lead/);
  assert.doesNotMatch(parent.text, /Player Lead/);
  assert.match(parent.text, /\/junior-hockey-for-parents/);
  assert.match(parent.text, /intent: free_assessment/); // legacy alias "assessment" is stored under the canonical value
  assert.match(parent.text, /parent qualified rate/);
});

test("logout clears the session and requires the CSRF token", async () => {
  const app = createApp({ config: adminConfig(), services: serviceMock() });
  const { cookie } = await adminLogin(app);
  const csrf = csrfFrom((await request(app).get("/admin").set("Cookie", cookie)).text);
  await request(app).post("/admin/logout").set("Cookie", cookie).type("form").send({}).expect(403);
  const out = await request(app).post("/admin/logout").set("Cookie", cookie).type("form").send({ csrf }).expect(303);
  assert.match(out.headers["set-cookie"][0], /Max-Age=0/);
});

test("stores well-formed calculator context and drops malformed context", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app), { calcBand: "mid", calcScore: "71", calcLeagues: "Alps Hockey League|ICE Hockey League|A|B|C" }).expect(201);
  assert.deepEqual(services.rows.applications[0].source.calculator, { band: "mid", score: 71, leagues: ["Alps Hockey League", "ICE Hockey League", "A"] });
  await validRequest(request(app), { calcBand: "elite", calcScore: "71" }).expect(201);
  assert.equal(services.rows.applications[1].source.calculator, null);
  await validRequest(request(app)).expect(201);
  assert.equal(services.rows.applications[2].source.calculator, null);
});

test("admin page shows calculator context and filters by position, age and search", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const { cookie } = await adminLogin(app);
  const admin = (query = "") => request(app).get(`/admin${query}`).set("Cookie", cookie).expect(200);
  await validRequest(request(app), { playerName: "Forward Adult", calcBand: "top", calcScore: "90", calcLeagues: "Test <b>League</b>" }).expect(201);
  await validRequest(request(app), {
    playerName: "Goalie Minor", position: "goalie", birthYear: "2010", currentClub: "Minor Club",
    parentName: "Parent", parentContact: "parent@example.com", parentConsent: "true"
  }).expect(201);

  const all = await admin();
  assert.match(all.text, /Forward Adult/);
  assert.match(all.text, /Goalie Minor/);
  assert.match(all.text, /top · 90/);
  assert.match(all.text, /Test &lt;b&gt;League&lt;\/b&gt;/);
  assert.doesNotMatch(all.text, /Test <b>League/);

  const goalies = await admin("?position=goalie");
  assert.match(goalies.text, /Goalie Minor/);
  assert.doesNotMatch(goalies.text, /Forward Adult/);

  const adults = await admin("?age=adult");
  assert.match(adults.text, /Forward Adult/);
  assert.doesNotMatch(adults.text, /Goalie Minor/);

  const search = await admin("?q=minor%20club");
  assert.match(search.text, /Goalie Minor/);
  assert.doesNotMatch(search.text, /Forward Adult/);

  // Unknown filter values are ignored rather than emptying the list or being echoed unescaped.
  const junk = await admin("?position=%22%3E%3Cscript%3E&q=%22%3E%3Cscript%3E");
  assert.doesNotMatch(junk.text, /<script>/);
});

test("admin follow-up: saves a note and next contact date, validates input, needs CSRF", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(201);
  const applicationId = services.rows.applications[0].id;
  const { cookie } = await adminLogin(app);
  const csrf = csrfFrom((await request(app).get("/admin").set("Cookie", cookie)).text);
  const post = (fields) => request(app).post("/admin/followup").set("Cookie", cookie).type("form").send(fields);

  await post({ id: applicationId, internal_note: "x", next_contact_at: "2026-08-01" }).expect(403);
  assert.equal(services.rows.applications[0].internal_note, undefined);

  await post({ id: applicationId, internal_note: "  Called, wants Slovakia <b>  ", next_contact_at: "2026-08-01", csrf }).expect(303);
  assert.equal(services.rows.applications[0].internal_note, "Called, wants Slovakia <b>");
  assert.equal(services.rows.applications[0].next_contact_at, "2026-08-01");

  for (const bad of [{ next_contact_at: "2026-02-30" }, { next_contact_at: "tomorrow" }, { next_contact_at: "2026-8-1" }, { internal_note: "n".repeat(4001) }]) {
    await post({ id: applicationId, csrf, ...bad }).expect(400);
  }
  await post({ csrf, internal_note: "no id" }).expect(400);
  assert.equal(services.rows.applications[0].next_contact_at, "2026-08-01");

  const page = await request(app).get("/admin").set("Cookie", cookie).expect(200);
  assert.match(page.text, /Called, wants Slovakia &lt;b&gt;/);
  assert.doesNotMatch(page.text, /Slovakia <b>/);
  assert.match(page.text, /name="next_contact_at" value="2026-08-01"/);

  await post({ id: applicationId, internal_note: "", next_contact_at: "", csrf }).expect(303);
  assert.equal(services.rows.applications[0].internal_note, null);
  assert.equal(services.rows.applications[0].next_contact_at, null);
});

test("admin follow-up filter: due, upcoming and none, most overdue first, note is searchable", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  for (const [name, date, note] of [["Player Late", "2026-07-01", "call agent about visa"], ["Player Today", "2026-07-18", ""], ["Player Later", "2026-09-01", ""], ["Player None", "", ""]]) {
    await validRequest(request(app), { playerName: name }).expect(201);
    Object.assign(services.rows.applications.at(-1), { next_contact_at: date || null, internal_note: note || null });
  }
  const { cookie } = await adminLogin(app);
  const names = async (query) => {
    const html = (await request(app).get(`/admin?${query}`).set("Cookie", cookie).expect(200)).text;
    return [...html.matchAll(/Player (Later|Late|Today|None)/g)].map((m) => m[1]).filter((n, i, all) => all.indexOf(n) === i);
  };
  assert.deepEqual(await names("followup=due"), ["Late", "Today"]);
  assert.deepEqual(await names("followup=upcoming"), ["Later"]);
  assert.deepEqual(await names("followup=none"), ["None"]);
  assert.deepEqual(await names("q=visa"), ["Late"]);
  const overdue = (await request(app).get("/admin?followup=due").set("Cookie", cookie)).text;
  assert.equal((overdue.match(/class="due"/g) || []).length, 2);
});

test("the level calculator script URL is cache-busted", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/level-calculator").expect(200);
  assert.match(response.text, /src="\/assets\/level-calculator\.js\?v=[a-z0-9]+"/);
});

test("the cost calculator script URL is cache-busted in both languages", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  for (const route of ["/junior-season-cost-calculator", "/ru/kalkulyator-stoimosti-sezona"]) {
    const response = await request(app).get(route).set("Host", "eha.test").expect(200);
    assert.match(response.text, /src="\/assets\/cost-calculator\.js\?v=[a-z0-9]+"/);
  }
});

test("club request rate limiter rejects the sixth attempt", async () => {
  const app = createApp({ config: config({ clubRequestConfigured: true }), services: serviceMock() });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await request(app).post("/api/club-request").send({}).expect(400);
  }
  await request(app).post("/api/club-request").send({}).expect(429);
});

test("stores a valid adult application and notification audits", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app)).expect(201);
  assert.equal(response.body.ok, true);
  assert.match(response.body.reference, /^EHA-202607-[A-F0-9]{6}$/);
  assert.equal(services.rows.applications.length, 1);
  assert.equal(services.rows.application_notifications.length, 2);
  assert.deepEqual(services.rows.application_notifications.map((row) => row.status).sort(), ["sent", "sent"]);
});

test("accepts an application with no Elite Prospects profile", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app), { eliteProspectsUrl: "" }).expect(201);
  assert.equal(services.rows.applications[0].elite_prospects_url, null);
});

test("rejects a malformed Elite Prospects link but allows leaving it blank", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app), { eliteProspectsUrl: "not a url" }).expect(400);
  assert.ok(response.body.errors.eliteProspectsUrl);
  assert.equal(services.rows.applications.length, 0);
});

test("returns English validation errors when locale=en, Russian by default", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const en = await validRequest(request(app), { locale: "en", playerName: "" }).expect(400);
  assert.equal(en.body.errors.playerName, "Enter your first and last name.");
  const ru = await validRequest(request(app), { playerName: "" }).expect(400);
  assert.equal(ru.body.errors.playerName, "Укажите имя и фамилию.");
});

test("records the applicant locale in the stored source", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app), { locale: "en" }).expect(201);
  assert.equal(services.rows.applications[0].source.locale, "en");
});

test("rejects an application with neither email nor phone", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app), { email: "", phone: "" }).expect(400);
  assert.equal(response.body.code, "validation_error");
  assert.ok(response.body.errors.email && response.body.errors.phone);
  assert.equal(services.rows.applications.length, 0);
});

test("one contact is enough: email only or phone only is accepted, without citizenship and club", async () => {
  for (const [contact, stored] of [[{ phone: "" }, { phone: "" }], [{ email: "" }, { email: null }]]) {
    const services = serviceMock();
    const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
    await validRequest(request(app), { ...contact, citizenship: "", currentClub: "" }).expect(201);
    const row = services.rows.applications[0];
    for (const [k, v] of Object.entries(stored)) assert.equal(row[k], v, k);
    assert.equal(row.citizenship, "");
    assert.equal(row.current_club, "");
  }
});

test("rejects a malformed email", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app), { email: "ivan@example" }).expect(400);
  assert.ok(response.body.errors.email);
  assert.equal(services.rows.applications.length, 0);
});

test("requires parent details and consent for a minor", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app), { birthYear: "2010" }).expect(400);
  assert.equal(response.body.code, "validation_error");
  assert.ok(response.body.errors.parentName);
  assert.ok(response.body.errors.parentContact);
  assert.ok(response.body.errors.parentConsent);
  assert.equal(services.rows.applications.length, 0);
});

test("accepts a minor when parent fields are present", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app), {
    birthYear: "2010",
    parentName: "Пётр Иванов",
    parentContact: "+375291111111",
    parentConsent: "true"
  }).expect(201);
  assert.equal(services.rows.applications[0].is_minor, true);
  assert.ok(services.rows.applications[0].parent_consent_at);
});

test("rejects a forged PDF by signature", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app))
    .attach("files", Buffer.from("not a pdf"), { filename: "resume.pdf", contentType: "application/pdf" })
    .expect(400);
  assert.ok(response.body.errors.files);
});

test("stores a valid PDF in the private application path", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app))
    .attach("files", Buffer.from("%PDF-1.4\nvalid test"), { filename: "resume.pdf", contentType: "application/pdf" })
    .expect(201);
  assert.equal(services.uploaded.length, 1);
  assert.match(services.uploaded[0], /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(services.rows.application_files.length, 1);
});

test("removes an uploaded object when file metadata cannot be saved", async () => {
  const services = serviceMock({ metadataFailure: true });
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app))
    .attach("files", Buffer.from("%PDF-1.4\nvalid test"), { filename: "resume.pdf", contentType: "application/pdf" })
    .expect(503);
  assert.deepEqual(services.removed, services.uploaded);
  assert.equal(services.rows.applications.length, 0);
});

test("rejects a file larger than 5 MB with 413", async () => {
  const app = createApp({ config: config(), services: serviceMock(), now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app))
    .attach("files", Buffer.alloc(5 * 1024 * 1024 + 1, 1), { filename: "large.jpg", contentType: "image/jpeg" })
    .expect(413);
});

test("rejects a filled honeypot before external services are used", async () => {
  const services = serviceMock();
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app), { website: "https://spam.example" }).expect(400);
  assert.ok(response.body.errors.website);
  assert.equal(services.rows.applications.length, 0);
});

test("returns 422 when Turnstile rejects the token", async () => {
  const app = createApp({ config: config(), services: serviceMock({ turnstileInvalid: true }), now: () => new Date("2026-07-18T12:00:00Z") });
  const response = await validRequest(request(app)).expect(422);
  assert.equal(response.body.code, "verification_failed");
});

test("returns 503 and stores nothing when persistence fails", async () => {
  const services = serviceMock({ persistenceFailure: true });
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(503);
  assert.equal(services.rows.applications.length, 0);
});

test("keeps a saved application when notifications fail", async () => {
  const services = serviceMock({ emailFailure: true, telegramFailure: true });
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(201);
  assert.equal(services.rows.applications.length, 1);
  assert.deepEqual(services.rows.application_notifications.map((row) => row.status), ["failed", "failed"]);
});

test("keeps a saved application when notification audit fails", async () => {
  const services = serviceMock({ notificationAuditFailure: true });
  const app = createApp({ config: config(), services, now: () => new Date("2026-07-18T12:00:00Z") });
  await validRequest(request(app)).expect(201);
  assert.equal(services.rows.applications.length, 1);
});

test("application forms collect the fields required to assess age and eligibility", () => {
  for (const locale of ["en", "ru"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", locale, "contact.html"), "utf8");
    assert.match(html, /name="birthYear" type="number"/);
    assert.match(html, /name="citizenship"/);
    assert.match(html, /name="currentClub"/);
    assert.doesNotMatch(html, /name="birthYear" value="2000"/);
    assert.doesNotMatch(html, /video\/(?:mp4|quicktime|webm)/);
  }
});

test("limits the sixth attempt from one address", async () => {
  const app = createApp({ config: config(), services: serviceMock(), now: () => new Date("2026-07-18T12:00:00Z") });
  for (let attempt = 0; attempt < 5; attempt += 1) await request(app).post("/api/applications").expect(400);
  await request(app).post("/api/applications").expect(429);
});

// The consolidated model has a single domain, so there is no separate "split"
// config anymore; kept as a thin alias so existing callers still read naturally.
function splitConfig(overrides = {}) {
  return config(overrides);
}

test("every bilingual page exists as a file in both language directories", () => {
  const publicDir = path.join(__dirname, "..", "public");
  const toFile = (slug) => (slug === "/" ? "/index" : slug) + ".html";
  for (const page of PAGES) {
    assert.ok(fs.existsSync(path.join(publicDir, "ru", `.${toFile(page.ru)}`)), `missing RU file for ${page.ru}`);
    assert.ok(fs.existsSync(path.join(publicDir, "en", `.${toFile(page.en)}`)), `missing EN file for ${page.en}`);
  }
});

test("routes expose the exact source file and content hash", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const publicDir = path.join(__dirname, "..", "public");
  const routes = [
    ["/", "en/index.html", "en"],
    ["/agent", "en/agent.html", "en"],
    ["/services", "en/services.html", "en"],
    ["/guides", "en/guides.html", "en"],
    ["/ru/", "ru/index.html", "ru"],
    ["/ru/agent", "ru/agent.html", "ru"],
    ["/ru/services", "ru/services.html", "ru"],
    ["/ru/guides", "ru/guides.html", "ru"]
  ];

  for (const [route, source, lang] of routes) {
    const response = await request(app).get(route).set("Host", "eha.test").expect(200);
    const expectedHash = require("node:crypto")
      .createHash("sha256")
      .update(fs.readFileSync(path.join(publicDir, source)))
      .digest("hex");
    assert.equal(response.headers["x-eha-source"], source);
    assert.equal(response.headers["x-eha-source-sha256"], expectedHash);
    assert.equal(response.headers["cache-control"], "public, max-age=0, must-revalidate");
    assert.match(response.text, new RegExp(`<html lang="${lang}"`));
  }
});

test("the /ru/ prefix serves Russian files with prefixed navigation", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  for (const [route, source] of [
    ["/ru/", "ru/index.html"],
    ["/ru/agent", "ru/agent.html"],
    ["/ru/services", "ru/services.html"],
    ["/ru/guides", "ru/guides.html"]
  ]) {
    const response = await request(app)
      .get(route)
      .set("Host", "eha.test")
      .expect(200);
    assert.equal(response.headers["x-eha-source"], source);
    assert.match(response.text, /<html lang="ru"/);
    assert.match(response.text, /href="\/ru\/services"/);
    assert.doesNotMatch(response.text, /href="\/ru\/styles\.css/);
  }
  const home = await request(app).get("/ru/").set("Host", "eha.test");
  assert.match(home.text, /rel="canonical" href="https:\/\/eha\.test\/ru\/"/);
});

test("legacy public URLs redirect permanently to the current structure", async () => {
  const app = createApp({ config: splitConfig(), services: serviceMock() });
  for (const [legacy, current] of [
    ["/about", "/agent"],
    ["/about-the-agent", "/agent"],
    ["/about-me", "/agent"],
    ["/clients", "/cases"],
    ["/contact-us", "/contact"],
    ["/hockey-agent-europe", "/services"]
  ]) {
    const response = await request(app)
      .get(`${legacy}?source=search`)
      .set("Host", "eurohockeyagency.com")
      .expect(301);
    assert.equal(response.headers.location, `${current}?source=search`);
  }
});

// Google still has the previous Durable site indexed; these URLs used to 404,
// discarding both the visitors arriving from search and the ranking signal the
// posts had earned.
test("old blog posts redirect to the guide that replaced them", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  for (const [legacy, current] of [
    ["/blog", "/guides"],
    ["/blog/playing-hockey-in-poland--guide-for-import-players--2026-27", "/guides/hockey-in-poland"],
    ["/blog/playing-hockey-in-czech-republic-guide-for-import-players", "/guides/hockey-in-czechia"],
    ["/blog/hockey-cv-template-for-european-clubs--2026-guide", "/guides/hockey-resume-for-european-clubs"],
    ["/blog/essential-steps-to-become-a-professional-hockey-player-in-europe", "/guides/find-a-hockey-club-in-europe"],
    ["/blog/how-to-read-european-hockey-contract", "/guides/how-to-verify-a-hockey-club-offer"],
    ["/blog/visa-work-permit-requirements-hockey-players-sweden", "/guides/work-visa-for-hockey-player"],
    ["/blog/expert-tips-for-choosing-the-right-hockey-agency", "/guides/how-a-hockey-agent-works"],
    ["/blog/comprehensive-guide-to-hockey-career-development-in-europe", "/for-players"],
    // Reported by Search Console as soft 404s / robots-blocked.
    ["/blog/hockey-cv-template-european-clubs", "/guides/hockey-resume-for-european-clubs"],
    ["/blog/how-to-get-hockey-tryout-in-europe", "/guides/travelling-for-a-hockey-tryout"],
    ["/blog/north-american-vs-european-hockey-key-differences", "/guides/junior-hockey-europe-vs-north-america"],
    ["/hockey-agent-in-europe", "/services"],
    ["/hockey-agent-europe", "/services"],
    // Fell back to the hub; GSC 16.11.2026 listed them as not indexed.
    ["/blog/how-to-play-hockey-in-europe", "/guides/find-a-hockey-club-in-europe"],
    ["/blog/how-to-get-hockey-contract-europe", "/guides/find-a-hockey-club-in-europe"],
    ["/blog/hockey-visa-guide-for-north-american-players-going-to-europe", "/guides/work-visa-for-hockey-player"],
    ["/blog/new-what-european-hockey-clubs-look-for-in-import-players", "/guides/why-good-hockey-stats-do-not-bring-club-offers"],
    ["/blog/success-stories--players-who-transformed-their-careers-with-european-hockey-agencies", "/cases"],
    // The one Russian post on the old blog goes to the Russian guide.
    ["/blog/nuzhen-li-hokkey-agent-v-evrope", "/ru/guides/kak-rabotaet-hokkejnyj-agent"]
  ]) {
    const response = await request(app).get(legacy).set("Host", "eha.test").expect(301);
    assert.equal(response.headers.location, current);
  }
});

test("an unmapped post from the old blog falls back to the guides hub", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/blog/a-post-that-was-never-mapped").set("Host", "eha.test").expect(301);
  assert.equal(response.headers.location, "/guides");
});

test("Poland country guides contain all twelve sections", () => {
  const publicDir = path.join(__dirname, "..", "public");
  for (const file of [
    path.join(publicDir, "ru", "guides", "hokkej-v-polshe.html"),
    path.join(publicDir, "en", "guides", "hockey-in-poland.html")
  ]) {
    const html = fs.readFileSync(file, "utf8");
    const sections = [...html.matchAll(/data-country-section="(\d+)"/g)].map((match) => Number(match[1]));
    assert.deepEqual(sections, Array.from({ length: 12 }, (_, index) => index + 1));
    assert.match(html, /"@type":"Article"/);
    assert.match(html, /"@type":"BreadcrumbList"/);
    assert.match(html, /"@type":"FAQPage"/);
  }
});

test("Poland guide language switcher points to the translated guide", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const ru = await request(app).get("/ru/guides/hokkej-v-polshe").set("Host", "eha.test").expect(200);
  assert.match(ru.text, /class="lang-switch" href="https:\/\/eha\.test\/guides\/hockey-in-poland"/);
  const en = await request(app).get("/guides/hockey-in-poland").set("Host", "eha.test").expect(200);
  assert.match(en.text, /class="lang-switch" href="https:\/\/eha\.test\/ru\/guides\/hokkej-v-polshe"/);
});

test("club pages and Poland guides appear in their language sitemaps", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const en = await request(app).get("/sitemap.xml").set("Host", "eha.test").expect(200);
  assert.match(en.text, /https:\/\/eha\.test\/for-clubs/);
  assert.match(en.text, /https:\/\/eha\.test\/guides\/hockey-in-poland/);
  const ru = await request(app).get("/ru/sitemap.xml").set("Host", "eha.test").expect(200);
  assert.match(ru.text, /https:\/\/eha\.test\/ru\/for-clubs/);
  assert.match(ru.text, /https:\/\/eha\.test\/ru\/guides\/hokkej-v-polshe/);
});

test("serves the English home at the root with English canonical and hreflang", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").set("Host", "eha.test").expect(200);
  assert.match(response.text, /<html lang="en"/);
  assert.match(response.text, /rel="canonical" href="https:\/\/eha\.test\/"/);
  assert.match(response.text, /hreflang="ru" href="https:\/\/eha\.test\/ru\/"/);
  assert.match(response.text, /hreflang="en" href="https:\/\/eha\.test\/"/);
  assert.match(response.text, /og:locale" content="en_US"/);
  // A stray /en/ prefix collapses to the clean root URL.
  const strayEn = await request(app).get("/en/").set("Host", "eha.test").expect(301);
  assert.equal(strayEn.headers.location, "https://eha.test/");
});

test("serves English pages with translated slugs at the root", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  await request(app).get("/for-players").set("Host", "eha.test").expect(200);
  await request(app).get("/level-calculator").set("Host", "eha.test").expect(200);
  const leagues = await request(app).get("/european-leagues").set("Host", "eha.test").expect(200);
  assert.match(leagues.text, /Finland/);
});

test("the RU sitemap contains only Russian slugs, the EN sitemap only English", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  // <loc> entries only: the xhtml:link alternates name the other language by design.
  const locs = (xml) => (xml.match(/<loc>[^<]+<\/loc>/g) || []).join("\n");
  const ru = locs((await request(app).get("/ru/sitemap.xml").set("Host", "eha.test").expect(200)).text);
  assert.match(ru, /https:\/\/eha\.test\/ru\/kalkulyator-urovnya/);
  assert.doesNotMatch(ru, /for-players/);
  const en = locs((await request(app).get("/sitemap.xml").set("Host", "eha.test").expect(200)).text);
  assert.match(en, /https:\/\/eha\.test\/for-players/);
  assert.doesNotMatch(en, /kalkulyator-urovnya/);
});

test("a Russian-only slug at the root 301s into the /ru/ tree", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const r1 = await request(app).get("/players").set("Host", "eha.test").expect(301);
  assert.equal(r1.headers.location, "https://eha.test/ru/players");
  const r2 = await request(app).get("/kalkulyator-urovnya").set("Host", "eha.test").expect(301);
  assert.equal(r2.headers.location, "https://eha.test/ru/kalkulyator-urovnya");
});

test("a shared slug serves English at the root and Russian under /ru/", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const en = await request(app).get("/services").set("Host", "eha.test").expect(200);
  assert.match(en.text, /<html lang="en"/);
  const ru = await request(app).get("/ru/services").set("Host", "eha.test").expect(200);
  assert.match(ru.text, /<html lang="ru"/);
});

test("does not derive canonical URLs from an untrusted Host header", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const response = await request(app).get("/").set("Host", "attacker.example").expect(200);
  assert.match(response.text, /https:\/\/eha\.test\//);
  assert.doesNotMatch(response.text, /attacker\.example/);
});

test("returns a safe 503 when application services are not configured", async () => {
  const app = createApp({ config: config({ applicationConfigured: false, missingApplicationKeys: ["SUPABASE_URL"] }) });
  const response = await request(app).post("/api/applications").expect(503);
  assert.equal(response.body.code, "service_unavailable");
});

test("accepts an application without a captcha token when Turnstile is not configured", async () => {
  const services = serviceMock();
  const app = createApp({
    config: config({ turnstileConfigured: false }),
    services,
    now: () => new Date("2026-07-18T12:00:00Z")
  });
  const response = await validRequest(request(app), { "cf-turnstile-response": "" }).expect(201);
  assert.equal(response.body.ok, true);
  assert.equal(services.rows.applications.length, 1);
});

test("skips notification channels that are not configured", async () => {
  const services = serviceMock();
  const app = createApp({
    config: config({ telegramConfigured: true, emailConfigured: false }),
    services,
    now: () => new Date("2026-07-18T12:00:00Z")
  });
  await validRequest(request(app)).expect(201);
  assert.deepEqual(services.rows.application_notifications.map((row) => row.channel), ["telegram"]);
});

test("stores the application even when no channel can notify anyone", async () => {
  const services = serviceMock();
  const app = createApp({
    config: config({ telegramConfigured: false, emailConfigured: false }),
    services,
    now: () => new Date("2026-07-18T12:00:00Z")
  });
  await validRequest(request(app)).expect(201);
  assert.equal(services.rows.applications.length, 1);
  assert.equal(services.rows.application_notifications.length, 0);
});

test("health reports notification delivery with a masked recipient", async () => {
  const app = createApp({
    config: config({ notificationEmail: "euhockeyagency@gmail.com" }),
    services: serviceMock()
  });
  const response = await request(app).get("/api/health").expect(200);
  assert.deepEqual(response.body, {
    ok: true,
    applicationsConfigured: true,
    captchaConfigured: true,
    notifications: { email: true, telegram: true, emailTo: "eu***@gmail.com" }
  });
});

test("health reports an unnotified form as such", async () => {
  const app = createApp({
    config: config({ telegramConfigured: false, emailConfigured: false, notificationEmail: "" }),
    services: serviceMock()
  });
  const response = await request(app).get("/api/health").expect(200);
  assert.deepEqual(response.body.notifications, { email: false, telegram: false, emailTo: null });
});

// --- Tier 0 crawl guards: the internal link graph must be clean ------------
//
// ~18% of the site's internal links were broken, redirected or carried an
// unsubstituted template token before these landed. A leaking crawl graph
// cannot rank, so all three failure classes are build errors. The crawler
// asserts on arrays of offending edges, not counts, so a failure names exactly
// which link on which page is wrong.

function internalTarget(href) {
  // Returns the request path for an internal link, or null to skip (external,
  // mailto/tel, pure anchor, protocol-relative). Query and hash are dropped:
  // routing ignores them and they only fragment dedup.
  if (!href || href.startsWith("#") || href.startsWith("//")) return null;
  if (/^(?:mailto:|tel:|https?:\/\/(?!eha\.test\b))/i.test(href)) return null;
  let rest = href.replace(/^https:\/\/eha\.test/i, "");
  if (!rest.startsWith("/")) return null;
  return rest.split("#")[0].split("?")[0] || "/";
}

function extractHrefs(html) {
  return [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
}

test("no rendered page ships an unsubstituted template token", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const offenders = [];
  for (const page of PAGES) {
    for (const [route] of [[page.en], [`/ru${page.ru === "/" ? "" : page.ru}` || "/ru/"]]) {
      const url = route === "/ru" ? "/ru/" : route;
      const res = await request(app).get(url).set("Host", "eha.test");
      const tokens = res.text.match(/\{\{[A-Z_]+\}\}/g);
      if (tokens) offenders.push(`${url}: ${[...new Set(tokens)].join(", ")}`);
    }
  }
  assert.deepEqual(offenders, [], `unsubstituted tokens:\n${offenders.join("\n")}`);
});

test("every internal link resolves 200 at the exact URL linked", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const seen = new Set();
  const queue = ["/", "/ru/"];
  const broken = [];      // link target 404s
  const redirecting = []; // link target 301/302s (a wasted hop = not canonical)
  const request200 = async (url) => request(app).get(url).set("Host", "eha.test");

  // Fetch each distinct URL at most once. A page links the same targets many
  // times over (nav, footer, breadcrumbs), so without this the crawl fires
  // thousands of redundant requests, exhausting sockets and surfacing spurious
  // 404s for URLs that individually serve 200. Dedup keeps the graph assertions
  // identical while making the crawl deterministic and fast.
  const edgeCache = new Map();
  const probe = async (target) => {
    const cached = edgeCache.get(target);
    if (cached) return cached;
    const res = await request200(target);
    const isHtml = (res.headers["content-type"] || "").includes("text/html");
    const info = { status: res.status, location: res.headers.location, isHtml, text: isHtml ? res.text : "" };
    edgeCache.set(target, info);
    return info;
  };

  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const page = await probe(url);
    if (!page.isHtml) continue; // asset already confirmed 200 by its own edge
    for (const href of extractHrefs(page.text)) {
      const target = internalTarget(href);
      if (target === null) continue;
      const edge = await probe(target);
      if (edge.status === 404) broken.push(`${url} -> ${target} (404)`);
      else if (edge.status >= 300 && edge.status < 400) {
        redirecting.push(`${url} -> ${target} (${edge.status} -> ${edge.location})`);
      }
      if (edge.status === 200 && edge.isHtml && !seen.has(target)) queue.push(target);
    }
  }
  assert.deepEqual(broken, [], `broken internal links:\n${broken.join("\n")}`);
  assert.deepEqual(redirecting, [], `internal links that redirect (link to the canonical URL instead):\n${redirecting.join("\n")}`);
  assert.ok(seen.size > 150, `crawler only reached ${seen.size} URLs — expected the whole site`);
});

test("a doubled /ru/ prefix 301s to the canonical URL", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const res = await request(app).get("/ru/ru/ligi/daniya-metal-ligaen").set("Host", "eha.test").expect(301);
  assert.equal(res.headers.location, "https://eha.test/ru/ligi/daniya-metal-ligaen");
  const triple = await request(app).get("/ru/ru/ru/services").set("Host", "eha.test").expect(301);
  assert.equal(triple.headers.location, "https://eha.test/ru/services");
});

test("the RU leagues hub never emits a doubled /ru/ru/ link", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const res = await request(app).get("/ru/ligi-evropy").set("Host", "eha.test").expect(200);
  assert.doesNotMatch(res.text, /href="\/ru\/ru\//);
});
test("admin queue: unprocessed count, age, oldest first and records held past retention", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2027-07-25T12:00:00Z") });
  for (const name of ["Player Newer", "Player Oldest", "Player Done"]) await validRequest(request(app), { playerName: name }).expect(201);
  const [newer, oldest, done] = services.rows.applications;
  Object.assign(newer, { created_at: "2027-07-20T09:00:00Z", retention_until: "2028-07-20T09:00:00Z" });
  Object.assign(oldest, { created_at: "2026-07-23T09:00:00Z", retention_until: "2027-07-23T09:00:00Z" });
  Object.assign(done, { created_at: "2026-07-01T09:00:00Z", retention_until: "2027-07-01T09:00:00Z", status: "rejected" });
  const { cookie } = await adminLogin(app);

  const page = (await request(app).get("/admin").set("Cookie", cookie).expect(200)).text;
  assert.match(page, /<b>2<\/b><span><a href="\/admin\?status=new">unprocessed \(new\)<\/a>/);
  assert.match(page, /<b>367 d<\/b><span>oldest unprocessed/);
  assert.match(page, /<b>1<\/b><span>past retention, held until processed/);
  assert.match(page, /1 unprocessed record\(s\) are past the 12-month retention date/);
  assert.match(page, /367 d · waiting/);
  assert.doesNotMatch(page, /5 d · waiting/);

  const queue = (await request(app).get("/admin?status=new").set("Cookie", cookie).expect(200)).text;
  const order = [...queue.matchAll(/Player (Oldest|Newer|Done)/g)].map((m) => m[1]).filter((n, i, all) => all.indexOf(n) === i);
  assert.deepEqual(order, ["Oldest", "Newer"]);
});

test("routes: one URL per page, real 404s, no invented hubs", async () => {
  const app = createApp({ config: config(), services: serviceMock() });
  const get = (url) => request(app).get(url).set("Host", "eha.test");
  for (const [from, to] of [["/index.html", "/"], ["/ru/index.html", "/ru/"], ["/ru", "/ru/"], ["/ru?utm_source=x", "/ru/?utm_source=x"], ["/services.html", "/services"], ["/ru/services.html?a=1", "/ru/services?a=1"]]) {
    const res = await get(from).expect(301);
    assert.equal(res.headers.location, to, from);
  }
  for (const url of ["/404", "/ru/404", "/404.html", "/no-such-page", "/leagues", "/ru/ligi"]) {
    const res = await get(url).expect(404);
    assert.match(res.text, /noindex/, url);
  }
  // search-engine verification files are still served as files
  await get("/google2328f263711f16e8.html").expect(200);
  await get("/ru/").expect(200);
});

test("fonts: one variable-font file per family and subset, no byte-identical duplicates", () => {
  const fontsDir = path.join(__dirname, "..", "public", "assets", "fonts");
  const files = fs.readdirSync(fontsDir).filter((f) => f.endsWith(".woff2"));
  const hashes = files.map((f) => require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(fontsDir, f))).digest("hex"));
  assert.equal(new Set(hashes).size, files.length, "duplicate font files");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "styles.css"), "utf8");
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
  assert.equal(faces.length, 6);
  for (const f of faces) {
    const file = /url\(\/assets\/fonts\/([^)]+)\)/.exec(f)[1];
    assert.ok(files.includes(file), file);
    assert.match(f, /font-weight: \d{3} \d{3};/);
  }
});

test("attribution chain: RU CTA → form → server → storage → admin, note kept, ids stored", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-11-19T12:00:00Z") });
  // what site.js submits for /ru/contact?intent=league-assessment&country=Sweden&league=Sweden%20U20&source_page=/guides/hokkej-v-shvecii&note=…
  await validRequest(request(app), {
    locale: "ru", intent: "league-assessment", country: "Sweden", league: "Sweden U20",
    sourcePage: "/guides/hokkej-v-shvecii", message: "Интересующая страна: Швеция\nИнтересующая лига: U20 Nationell (J20)\nСинтетическая заметка",
    goal: "development", fromCalculator: ""
  }).expect(201);
  const row = services.rows.applications[0];
  assert.equal(row.source.intent, "league_assessment");
  assert.equal(row.source.intent_input, "league-assessment");
  assert.equal(row.source.country, "SE");
  assert.equal(row.source.league, "sweden-j20");
  assert.equal(row.source.source_page, "/ru/guides/hokkej-v-shvecii");
  assert.equal(row.source.goal, "development");
  assert.equal(row.source.from_calculator, false);
  assert.match(row.message, /Синтетическая заметка/);
  const { cookie } = await adminLogin(app);
  const admin = await request(app).get("/admin").set("Cookie", cookie).expect(200);
  assert.match(admin.text, /target: SE · U20 Nationell \(J20\)/);
  assert.match(admin.text, /page: \/ru\/guides\/hokkej-v-shvecii/);
});

test("LCP: hero text is visible from the first paint (animation moves it, never hides it)", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "styles.css"), "utf8");
  const frames = css.match(/@keyframes hero-in\{[\s\S]*?\}\s*\}/g) || [];
  assert.ok(frames.length >= 1);
  for (const f of frames) assert.doesNotMatch(f, /opacity|clip-path/, f);
  assert.doesNotMatch(css, /\.hero \.kicker,\.hero h1 span,\.hero \.lead,\.hero \.actions,\.hero \.note\{opacity:0/);
});

test("sitemaps carry the same ru/en/x-default alternates as the page head", async (t) => {
  const tmp = fs.mkdtempSync(path.join(tmpdir(), "eha-sitemap-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const lastmodPath = path.join(tmp, "lastmod.json");
  fs.writeFileSync(lastmodPath, JSON.stringify({
    "public/en/for-players.html": "2026-12-07",
    "public/ru/players.html": "2026-12-06"
  }));
  const app = createApp({ config: config({ lastmodPath }), services: serviceMock() });
  const expected = {
    ru: "https://eha.test/ru/players",
    en: "https://eha.test/for-players",
    "x-default": "https://eha.test/for-players"
  };
  const alternates = (markup) => Object.fromEntries(
    Array.from(markup.matchAll(/(?:xhtml:link|link) rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g),
      ([, lang, href]) => [lang, href])
  );

  for (const [sitemap, pagePath, date] of [
    ["/sitemap.xml", "/for-players", "2026-12-07"],
    ["/ru/sitemap.xml", "/ru/players", "2026-12-06"]
  ]) {
    const { text: xml } = await request(app).get(sitemap).set("Host", "eha.test").expect(200);
    assert.ok(xml.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'));
    const entry = Array.from(xml.matchAll(/<url>(.*?)<\/url>/g), match => match[1])
      .find(row => row.includes(`<loc>https://eha.test${pagePath}</loc>`));
    assert.ok(entry, `sitemap entry for ${pagePath}`);
    assert.ok(entry.includes(`<lastmod>${date}</lastmod>`));
    assert.deepEqual(alternates(entry), expected);
    const { text: html } = await request(app).get(pagePath).set("Host", "eha.test").expect(200);
    assert.deepEqual(alternates(html.split("</head>")[0]), expected);
    assert.equal((xml.match(/<url>/g) || []).length,
      (xml.match(/hreflang="x-default"/g) || []).length, "every sitemap page has a pair");
  }
});

test("admin pack 1: phone layout, contact buttons, missing details with a ready message", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-11-21T12:00:00Z") });
  // Short first step: no citizenship, club, video or Elite Prospects; RU applicant.
  await validRequest(request(app), { playerName: "Пётр Короткий", citizenship: "", currentClub: "", eliteProspectsUrl: "", locale: "ru", phone: "+48 600 111 222" }).expect(201);
  await validRequest(request(app), { playerName: "Full Profile", videoUrls: "https://youtu.be/x" }).expect(201);
  const short = services.rows.applications[0];
  const { cookie } = await adminLogin(app);
  const html = (await request(app).get("/admin").set("Cookie", cookie).expect(200)).text;
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(html, /href="https:\/\/wa\.me\/48600111222"/);
  assert.match(html, /href="mailto:ivan@example\.com"/);
  assert.match(html, /data-copy="\+48 600 111 222"/);
  assert.match(html, /citizenship, club, video, Elite Prospects/);
  const ask = html.match(/https:\/\/wa\.me\/48600111222\?text=([^"]+)"/);
  assert.ok(ask, "ready WhatsApp message");
  const text = decodeURIComponent(ask[1]);
  assert.match(text, /Здравствуйте, Пётр!/);
  assert.ok(text.includes(short.reference_code));
  assert.match(text, /гражданство/);
  assert.match(html, /data-label="Missing"/);
  assert.match(html, /complete/); // the full profile has nothing missing
});

test("admin pack 1: a minor is contacted through the parent", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-11-21T12:00:00Z") });
  await validRequest(request(app), { playerName: "Junior Kid", birthYear: "2012", parentName: "Mama Kid", parentContact: "+371 2000 0000", parentConsent: "true", currentClub: "" }).expect(201);
  const { cookie } = await adminLogin(app);
  const html = (await request(app).get("/admin").set("Cookie", cookie).expect(200)).text;
  assert.match(html, /Parent contact: Mama Kid/);
  assert.match(html, /href="https:\/\/wa\.me\/37120000000\?text=/);
  assert.doesNotMatch(html, /href="https:\/\/wa\.me\/375291234567\?text=/);
});

test("admin pack 1: tabs, return to the same view and row after saving, RU interface", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-11-21T12:00:00Z") });
  for (const [name, status, next] of [["Player New", "new", null], ["Player Due", "contacted", "2026-11-20"], ["Player Active", "qualified", null], ["Player Closed", "rejected", null]]) {
    await validRequest(request(app), { playerName: name }).expect(201);
    Object.assign(services.rows.applications.at(-1), { status, next_contact_at: next });
  }
  await validClubRequest(request(app)).expect(201);
  const { cookie } = await adminLogin(app);
  const names = async (q) => [...(await request(app).get(`/admin${q}`).set("Cookie", cookie).expect(200)).text.matchAll(/Player (New|Due|Active|Closed)/g)].map((m) => m[1]).filter((n, i, a) => a.indexOf(n) === i);
  assert.deepEqual(await names("?view=new"), ["New"]);
  assert.deepEqual(await names("?view=today"), ["Due"]);
  assert.deepEqual((await names("?view=active")).sort(), ["Active", "Due"]);
  assert.deepEqual(await names("?view=closed"), ["Closed"]);
  const clubs = (await request(app).get("/admin?view=clubs").set("Cookie", cookie).expect(200)).text;
  assert.match(clubs, /HC Test/);
  assert.doesNotMatch(clubs, /Player New/);

  const page = (await request(app).get("/admin?view=new").set("Cookie", cookie)).text;
  const csrf = csrfFrom(page);
  assert.match(page, /name="return" value="\?view=new"/);
  const id = services.rows.applications[0].id;
  const saved = await request(app).post("/admin/status").set("Cookie", cookie).type("form").send({ table: "applications", id, status: "contacted", csrf, return: "?view=new" }).expect(303);
  assert.equal(saved.headers.location, `/admin?view=new#a-${id}`);
  const note = await request(app).post("/admin/followup").set("Cookie", cookie).type("form").send({ id, internal_note: "x", next_contact_at: "", csrf, return: "?view=today&q=x" }).expect(303);
  assert.equal(note.headers.location, `/admin?view=today&q=x#a-${id}`);
  // Anything that is not a plain query of known keys is dropped: no open redirect.
  for (const bad of ["//evil.example", "https://evil.example", "?next=//evil.example", "/admin/../x"]) {
    const r = await request(app).post("/admin/status").set("Cookie", cookie).type("form").send({ table: "applications", id, status: "contacted", csrf, return: bad }).expect(303);
    assert.equal(r.headers.location, `/admin#a-${id}`, bad);
  }

  const ru = await request(app).get("/admin?lang=ru").set("Cookie", cookie).expect(200);
  assert.match(ru.text, /<h1>Заявки игроков<\/h1>/);
  const langCookie = (ru.headers["set-cookie"] || []).find((c) => c.startsWith("eha_admin_lang=ru"));
  assert.ok(langCookie && /HttpOnly/.test(langCookie) && /Path=\/admin/.test(langCookie));
  const again = await request(app).get("/admin").set("Cookie", `${cookie}; eha_admin_lang=ru`).expect(200);
  assert.match(again.text, /Новые \(старые первыми\)/);
  assert.match((await request(app).get("/admin").set("Cookie", cookie)).text, /<h1>Applications<\/h1>/);
});

test("admin pack 1: source analytics by period", async () => {
  const services = serviceMock();
  const app = createApp({ config: adminConfig(), services, now: () => new Date("2026-11-21T12:00:00Z") });
  for (const [page, created, status] of [["/guides/hockey-in-germany", "2026-11-20T10:00:00Z", "qualified"], ["/guides/hockey-in-germany", "2026-11-18T10:00:00Z", "new"], ["/services", "2026-09-01T10:00:00Z", "new"]]) {
    await validRequest(request(app), { sourcePage: page, locale: "en" }).expect(201);
    Object.assign(services.rows.applications.at(-1), { created_at: created, status });
  }
  const { cookie } = await adminLogin(app);
  const week = (await request(app).get("/admin?period=7").set("Cookie", cookie).expect(200)).text;
  const section = week.slice(week.indexOf('id="analytics"'));
  assert.match(section, /Where applications come from <small>\(2\)<\/small>/);
  assert.match(section, /<td>\/guides\/hockey-in-germany<\/td><td>2<\/td><td>1<\/td><td>50%<\/td>/);
  assert.doesNotMatch(section, /<td>\/services<\/td>/);
  const all = (await request(app).get("/admin?period=all").set("Cookie", cookie).expect(200)).text;
  assert.match(all.slice(all.indexOf('id="analytics"')), /<td>\/services<\/td><td>1<\/td>/);
});
