const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const request = require("supertest");
const { createApp } = require("../src/app");
const { loadConfig } = require("../src/config");
const { hideSources } = require("../src/hide-sources");

const base = "http://localhost";
const app = createApp({ config: { port: 1, publicDir: path.join(__dirname, "..", "public"), siteUrl: base, primaryUrl: base, primaryHost: "127.0.0.1", enUrl: base, ruUrl: `${base}/ru`, ruPrefix: "/ru", legacyRuHost: "x.test", contactEmail: "p@eha.test", privacyPolicyVersion: "t", trustProxy: false, applicationConfigured: false, missingApplicationKeys: [], hideSources: true }, services: {} });
const ALLOWED = /^https?:\/\/([^/]*\.)?(localhost|eurohockeyagency\.(com|ru)|instagram\.com|facebook\.com|wa\.me|whatsapp\.com|t\.me|linkedin\.com|youtube\.com|youtu\.be|vimeo\.com|eliteprospects\.com)([/:?#]|$)/;

test("sources are hidden by default and SHOW_SOURCES=on brings them back", () => {
  assert.equal(loadConfig({}).hideSources, true);
  assert.equal(loadConfig({ SHOW_SOURCES: "on" }).hideSources, false);
});

test("no public page links to an information source; forms and FAQ survive", async () => {
  const get = (u) => request(app).get(u).set("Host", "127.0.0.1");
  const maps = (await get("/sitemap.xml")).text + (await get("/ru/sitemap.xml")).text;
  const urls = [...new Set([...maps.matchAll(/<loc>([^<]+)/g)].map((m) => m[1].replace(base, "") || "/"))];
  assert.ok(urls.length > 300);
  const bad = [];
  for (const url of urls) {
    if (/\/(privacy|politika|terms)/.test(url)) continue;
    const { text } = await get(url);
    const main = text.slice(text.search(/<main[\s>]/), text.lastIndexOf("</main>"));
    for (const [, href] of main.matchAll(/<a\s[^>]*href="(https?:[^"]+)"/g)) if (!ALLOWED.test(href)) bad.push(`${url}: ${href}`);
    if (/playhockeyineurope|icehockeyjobs|hockeyarena/.test(text)) bad.push(`${url}: named third-party site`);
    if (/<(h[2-4])[^>]*>\s*(Official sources|Sources|Официальные источники|Источники)\s*</.test(main)) bad.push(`${url}: sources heading`);
    if (!/<h1[\s>]/.test(main)) bad.push(`${url}: no h1`);
  }
  assert.deepEqual(bad, []);
});

test("a link inside a sentence becomes text, a source list disappears, punctuation elsewhere stays", () => {
  const out = hideSources('<main><h1>T</h1><p>Put in writing:</p><p>Use the <a href="https://x.test/a">current guidance</a> first (<a href="https://x.test/b">NCAA ↗</a>).</p><p><a href="/a">A</a> · <a href="/b">B</a></p><section class="sources-block"><h2>Official sources and FAQ</h2><ul><li><a href="https://x.test/c">C ↗</a></li></ul><details><summary>Q?</summary><p>A.</p></details></section><section class="sources-block"><h2>Sources</h2><ul><li><a href="https://x.test/d">D ↗</a></li></ul></section></main>');
  assert.equal(out, '<main><h1>T</h1><p>Put in writing:</p><p>Use the current guidance first.</p><p><a href="/a">A</a> · <a href="/b">B</a></p><section class="sources-block"><h2>FAQ</h2><details><summary>Q?</summary><p>A.</p></details></section></main>');
});
