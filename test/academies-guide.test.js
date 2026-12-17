const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const PAGES = { en: "en/guides/hockey-academies-in-north-america.html", ru: "ru/guides/hokkejnye-akademii-severnoj-ameriki.html" };
const read = (p) => fs.readFileSync(path.join(__dirname, "..", "public", p), "utf8");
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test("North American academies guide: one price table, one explanation per academy", () => {
  for (const [locale, file] of Object.entries(PAGES)) {
    const html = read(file);
    const tables = html.match(/<table class="league-table league-table--pair">[\s\S]*?<\/table>/g) || [];
    assert.equal(tables.length, 1, `${locale}: one price table`);
    const names = [...tables[0].matchAll(/<tr><td[^>]*><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    assert.ok(names.length >= 17, `${locale}: ${names.length} academies`);
    const block = html.slice(html.indexOf('id="academy-prices-explained"'));
    for (const name of names) assert.ok(block.includes(`<h3>${name}</h3>`), `${locale}: ${name} explained`);
  }
});

test("NTDP: text, visible FAQ and FAQPage JSON-LD say the same and never call it free", () => {
  for (const [locale, file] of Object.entries(PAGES)) {
    const html = read(file);
    const faq = jsonLd(html).flatMap((d) => (d["@type"] === "FAQPage" ? d.mainEntity : []));
    const q = faq.find((x) => /NTDP/.test(x.name));
    assert.ok(q, `${locale}: NTDP question in JSON-LD`);
    const answer = q.acceptedAnswer.text;
    assert.ok(html.includes(`<p>${answer}</p>`), `${locale}: visible FAQ equals JSON-LD`);
    assert.ok(!/\bfree\b|бесплатн/i.test(answer), `${locale}: JSON-LD does not call it free`);
    assert.ok(/19 (November|ноября) 2026/.test(answer));
    assert.ok(/does not call the NTDP free|не называет NTDP бесплатной/.test(html), `${locale}: section text consistent`);
  }
});

test("Shattuck-St Mary's: international and domestic rate plus the hockey fee, confirmed on the school page", () => {
  assert.match(read(PAGES.en), /USD \$73,000 international boarding tuition \+ \$11,000 hockey programme fee = \$84,000[^<]*domestic boarding: \$65,000 \+ \$11,000[^<]*19 November 2026/);
  assert.match(read(PAGES.ru), /\$73 000[^<]*\+ \$11 000 за хоккейную программу = \$84 000[^<]*\$65 000 \+ \$11 000[^<]*19 ноября 2026/);
});
