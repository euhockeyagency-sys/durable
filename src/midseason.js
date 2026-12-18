"use strict";

// "Find a club mid-season" (2026/27): the last day a player can still be added,
// league by league. The table, the closed list and the short notice on the home
// page, the salary guide and the league pages are all rendered from here for the
// current time, so a league leaves the list by itself once its date has passed.
// After the last date the notices disappear; next season replace the records.
// Sources and check dates: docs/factcheck/country-pages-factcheck.md.

const { formatDay } = require("./deadlines");

const GUIDE = { en: "/guides/find-a-hockey-club-mid-season", ru: "/guides/najti-hokkejnyj-klub-v-seredine-sezona" };
const FEB15 = "2027-02-15T23:59:00+01:00";
const JAN31 = "2027-01-31T23:59:00+01:00";
const DEC31 = "2026-12-31T23:59:00+01:00";

// stages: the first one that is not over is shown. usual: the date is the usual
// one for this league, not read in a 2026/27 document.
const LEAGUES = [
  { paths: { en: "/leagues/alps-hockey-league", ru: "/ligi/alps-hockey-league" }, name: { en: "Alps Hockey League", ru: "Alps Hockey League" },
    stages: [{ until: "2026-12-30T18:00:00+01:00", en: "Until 18:00. For non-domestic players changing clubs", ru: "До 18:00. Для неместных игроков, которые меняют клуб" }] },
  { paths: { en: "/leagues/france-division-1", ru: "/ligi/franciya-division-1" }, name: { en: "Division 1, France", ru: "Division 1, Франция" },
    stages: [{ until: DEC31, en: "The new club must file the transfer by this day", ru: "К этому дню новый клуб должен подать заявку на переход" }] },
  { paths: { en: "/leagues/france-ligue-magnus", ru: "/ligi/franciya-ligue-magnus" }, name: { en: "Ligue Magnus, France", ru: "Ligue Magnus, Франция" },
    stages: [{ until: DEC31, en: "In January each club may add only two more players", ru: "В январе клуб может взять ещё только двух игроков" },
      { until: JAN31, en: "Only two new players per club in January", ru: "В январе только два новичка на клуб" }] },
  { paths: { en: "/leagues/italy-italian-hockey-league", ru: "/ligi/italiya-italian-hockey-league" }, name: { en: "Italian Hockey League", ru: "Italian Hockey League, Италия" },
    stages: [{ until: "2027-01-11T23:59:00+01:00", en: "Transfers and registration", ru: "Переходы и регистрация" }] },
  { paths: { en: "/guides/hockey-in-sweden", ru: "/guides/hokkej-v-shvecii" }, name: { en: "SHL, HockeyAllsvenskan, Hockeyettan, Sweden", ru: "SHL, HockeyAllsvenskan, Hockeyettan, Швеция" },
    also: { en: ["/leagues/sweden-hockeyallsvenskan", "/leagues/sweden-hockeyettan"], ru: ["/ligi/shvetsiya-hockeyallsvenskan", "/ligi/shvetsiya-hockeyettan"] }, short: { en: "Swedish leagues", ru: "Шведские лиги" },
    stages: [{ until: JAN31, en: "General window for a move from a foreign club. A league may close earlier", ru: "Общее окно для перехода из зарубежного клуба. Отдельная лига может закрыться раньше" }] },
  { paths: { en: "/leagues/czechia-maxa-liga", ru: "/ligi/chehiya-maxa-liga" }, name: { en: "Maxa liga, Czechia", ru: "Maxa liga, Чехия" },
    stages: [{ until: JAN31, en: "Clubs can add players to the main list", ru: "Клубы могут добавлять игроков в основной список" }] },
  { paths: { en: "/leagues/uk-planet-ice-national-league", ru: "/ligi/velikobritaniya-planet-ice-national-league" }, name: { en: "NIHL National, NIHL 1 and 2, UK", ru: "NIHL National, NIHL 1 и 2, Великобритания" }, short: { en: "NIHL", ru: "NIHL" },
    stages: [{ until: JAN31, en: "International transfers", ru: "Международные переходы" }] },
  { paths: { en: "/leagues/poland-1-liga-mhl", ru: "/ligi/polsha-1-liga-mhl" }, name: { en: "1 Liga, Poland", ru: "1 Liga, Польша" },
    usual: true, stages: [{ until: JAN31, en: "The rules print the wrong year, so confirm with the club", ru: "В регламенте опечатка в годе, уточните дату у клуба" }] },
  { paths: { en: "/leagues/latvia-optibet-hokeja-liga", ru: "/ligi/latviya-optibet-hokeja-liga" }, name: { en: "OHL, Latvia", ru: "OHL, Латвия" },
    stages: [{ until: "2027-02-01T23:59:00+01:00", en: "After this day a club cannot change its list of 30 players", ru: "После этого дня клуб не может менять список из 30 игроков" }] },
  { paths: { en: "/leagues/germany-del2", ru: "/ligi/germaniya-del2" }, name: { en: "DEL2, Germany", ru: "DEL2, Германия" },
    stages: [{ until: FEB15, en: "Last day to apply for a player licence", ru: "Последний день подачи на лицензию игрока" }] },
  { paths: { en: "/leagues/poland-tauron-hokej-liga", ru: "/ligi/polsha-tauron-hokej-liga" }, name: { en: "TAURON Hokej Liga, Poland", ru: "TAURON Hokej Liga, Польша" },
    stages: [{ until: FEB15, show: DEC31, en: "Up to 3 new players per club in December, then up to 2", ru: "В декабре до 3 новичков на клуб, потом до 2" },
      { until: FEB15, en: "Up to 2 new players per club from 1 January", ru: "С 1 января до 2 новичков на клуб" }] },
  { paths: { en: "/leagues/switzerland-national-league", ru: "/ligi/shvejcariya-national-league" }, name: { en: "National League, Switzerland", ru: "National League, Швейцария" },
    stages: [{ until: FEB15, en: "Foreign players. The IIHF must approve the transfer by the same day", ru: "Для иностранцев. К этому же дню нужно одобрение IIHF" }] },
  { paths: { en: "/leagues/uk-eihl", ru: "/ligi/velikobritaniya-eihl" }, name: { en: "EIHL, UK", ru: "EIHL, Великобритания" },
    stages: [{ until: FEB15, en: "International transfers", ru: "Международные переходы" }] },
  { paths: { en: "/guides/hockey-in-finland", ru: "/guides/hokkej-v-finlyandii" }, name: { en: "Liiga, Mestis, Suomi-sarja, Finland", ru: "Liiga, Mestis, Suomi-sarja, Финляндия" },
    also: { en: ["/leagues/finland-mestis", "/leagues/finland-suomi-sarja"], ru: ["/ligi/finlyandiya-mestis", "/ligi/finlyandiya-suomi-sarja"] }, short: { en: "Finnish leagues", ru: "Финские лиги" },
    stages: [{ until: FEB15, en: "Skaters and goaltenders", ru: "Полевые игроки и вратари" }] },
  { paths: { en: "/leagues/denmark-metal-ligaen", ru: "/ligi/daniya-metal-ligaen" }, name: { en: "Metal Ligaen, Denmark", ru: "Metal Ligaen, Дания" },
    usual: true, stages: [{ until: FEB15, show: DEC31, en: "Up to 5 new skaters per club until 31 December, then up to 2 in January", ru: "До 31 декабря до 5 новых полевых игроков на клуб, в январе до 2" },
      { until: FEB15, show: JAN31, en: "Up to 2 new skaters per club in January, then only 1", ru: "В январе до 2 новых полевых игроков на клуб, потом только 1" },
      { until: FEB15, en: "One new skater per club", ru: "Один новый полевой игрок на клуб" }] },
  { paths: { en: "/guides/hockey-in-slovakia", ru: "/guides/hokkej-v-slovakii" }, name: { en: "Tipsport liga, TIPOS SHL, Slovakia", ru: "Tipsport liga, TIPOS SHL, Словакия" },
    also: { en: ["/leagues/slovakia-tipsport-liga", "/leagues/slovakia-tipos-shl"], ru: ["/ligi/slovakiya-tipsport-liga", "/ligi/slovakiya-tipos-shl"] }, short: { en: "Slovak leagues", ru: "Словацкие лиги" },
    usual: true, stages: [{ until: FEB15, en: "Usual date. Confirm it for this season", ru: "Обычная дата. Уточните её на этот сезон" }] },
  { paths: { en: "/leagues/austria-ice-hockey-league", ru: "/ligi/avstriya-ice-hockey-league" }, name: { en: "ICE Hockey League, Austria and neighbours", ru: "ICE Hockey League, Австрия и соседи" }, short: { en: "ICE Hockey League", ru: "ICE Hockey League" },
    usual: true, stages: [{ until: FEB15, show: "2026-12-30T23:59:00+01:00", en: "Usual date for players from abroad. Imports already in the league can change clubs only until 30 December", ru: "Обычная дата для игроков из-за границы. Легионеры внутри лиги меняют клуб только до 30 декабря" },
      { until: FEB15, en: "Usual date for players from abroad", ru: "Обычная дата для игроков из-за границы" }] }
];

const COPY = {
  en: { cap: "Leagues you can still join in 2026/27", league: "League", until: "Last day", closed: "Already closed for this season:", none: "The 2026/27 windows are closed. Clubs build their next rosters from April.",
    home: (d) => `<strong>Looking for a club this season?</strong> Leagues close one by one, the last on ${d}.`, page: (n, d, usual) => `<strong>${n}: new players can still join until ${d}.</strong>${usual ? " Confirm the date with the club." : ""}`, link: "See all open leagues →" },
  ru: { cap: "Лиги, куда ещё можно попасть в сезоне 2026/27", league: "Лига", until: "Последний день", closed: "Уже закрыты в этом сезоне:", none: "Окна сезона 2026/27 закрыты. Составы на следующий сезон клубы собирают с апреля.",
    home: (d) => `<strong>Ищете клуб в этом сезоне?</strong> Лиги закрываются одна за другой, последние — ${d}.`, page: (n, d, usual) => `<strong>${n}: новых игроков ещё берут до ${d}.</strong>${usual ? " Уточните дату у клуба." : ""}`, link: "Все открытые лиги →" }
};

const day = (iso, locale) => formatDay(iso.slice(0, 10), locale).replace(/ \d{4}$/, "");
const loc = (locale) => (locale === "ru" ? "ru" : "en");

// Stage shown now: `show` ends a wording earlier than the league closes.
function current(league, now) {
  return league.stages.find((s) => new Date(s.show || s.until) >= now) || null;
}

const open = (now) => LEAGUES.map((l) => ({ l, s: current(l, now) })).filter((x) => x.s)
  .sort((a, b) => new Date(a.s.until) - new Date(b.s.until));

function renderMidseason(locale, now = new Date()) {
  const c = COPY[loc(locale)], k = loc(locale), rows = open(now);
  if (!rows.length) return `<p>${c.none}</p>`;
  const body = rows.map(({ l, s }) => `<tr><td data-label="${c.league}"><a href="${l.paths[k]}">${l.name[k]}</a><small>${s[k]}</small></td><td data-label="${c.until}"><strong>${day(s.until, k)}</strong></td></tr>`).join("");
  const closed = LEAGUES.filter((l) => !current(l, now)).map((l) => l.name[k]);
  return `<div class="league-wrap" role="region" aria-label="${c.cap}" tabindex="0"><table class="league-table league-table--pair"><caption>${c.cap}</caption><thead><tr><th scope="col">${c.league}</th><th scope="col">${c.until}</th></tr></thead><tbody>${body}</tbody></table></div>` +
    (closed.length ? `<p>${c.closed} ${closed.join("; ")}.</p>` : "");
}

// One-line notice for the home page, the salary guide and league pages.
function midseasonNotice(logicalPath, locale, now = new Date()) {
  const k = loc(locale), c = COPY[k], rows = open(now);
  if (!rows.length) return "";
  let text = "";
  if (["/", "/guides/hockey-player-salaries-in-europe", "/guides/zarplaty-hokkeistov-v-evrope"].includes(logicalPath)) text = c.home(day(rows[rows.length - 1].s.until, k));
  else {
    const hit = rows.find(({ l }) => (l.paths[k] === logicalPath && !logicalPath.startsWith("/guides/")) || (l.also && l.also[k].includes(logicalPath)));
    if (!hit) return "";
    text = c.page((hit.l.short || hit.l.name)[k], day(hit.s.until, k), hit.l.usual);
  }
  return `<aside class="midseason-note wrap"><p>${text} <a href="${GUIDE[k]}">${c.link}</a></p></aside>`;
}

const MARKER = "<!-- MIDSEASON_TABLE -->";
function applyMidseason(html, logicalPath, locale, now = new Date()) {
  if (html.includes(MARKER)) html = html.replace(MARKER, renderMidseason(locale, now));
  const note = midseasonNotice(logicalPath, locale, now);
  if (note) html = html.replace(/(<main[^>]*>[\s\S]*?<section class="(?:article-hero|page-hero|hero)[^"]*">[\s\S]*?<\/section>)/, (m) => `${m}${note}`);
  return html;
}

module.exports = { LEAGUES, GUIDE, applyMidseason, renderMidseason, midseasonNotice };
