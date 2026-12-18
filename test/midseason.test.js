const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { LEAGUES, GUIDE, renderMidseason, midseasonNotice, applyMidseason } = require("../src/midseason");
const { PAGES } = require("../src/locales");
const at = (d) => new Date(d);

test("mid-season: a league leaves the list right after its deadline and moves to the closed line", () => {
  const before = renderMidseason("en", at("2026-12-30T16:59:00Z"));
  const after = renderMidseason("en", at("2026-12-30T17:01:00Z"));
  assert.match(before, /<td[^>]*><a href="\/leagues\/alps-hockey-league">/);
  assert.doesNotMatch(after, /href="\/leagues\/alps-hockey-league"/);
  assert.match(after, /Already closed[^<]*Alps Hockey League/);
});

test("mid-season: wording follows the stage, notices vanish when every window is over", () => {
  assert.match(renderMidseason("en", at("2027-01-05T10:00:00Z")), /Ligue Magnus, France<\/a><small>Only two new players per club in January/);
  assert.match(midseasonNotice("/leagues/uk-eihl", "en", at("2027-01-05T10:00:00Z")), /15 February/);
  assert.equal(midseasonNotice("/", "ru", at("2027-02-16T10:00:00Z")), "");
  assert.equal(midseasonNotice("/leagues/usa-echl", "en", at("2026-12-18T10:00:00Z")), "");
  assert.doesNotMatch(renderMidseason("ru", at("2027-02-16T10:00:00Z")), /<table/);
});

test("mid-season: every linked page exists in both languages and gets the notice once", () => {
  for (const l of LEAGUES) assert.ok(PAGES.some((p) => p.en === l.paths.en && p.ru === l.paths.ru), l.paths.en);
  assert.ok(PAGES.some((p) => p.en === GUIDE.en && p.ru === GUIDE.ru));
  for (const [file, url, loc] of [["en/index.html", "/", "en"], ["ru/index.html", "/", "ru"], ["en/guides/hockey-player-salaries-in-europe.html", "/guides/hockey-player-salaries-in-europe", "en"], ["ru/ligi/germaniya-del2.html", "/ligi/germaniya-del2", "ru"]]) {
    const html = applyMidseason(fs.readFileSync(path.join(__dirname, "..", "public", file), "utf8"), url, loc, at("2026-12-18T10:00:00Z"));
    assert.equal(html.split('class="midseason-note wrap"').length, 2, file);
  }
});
