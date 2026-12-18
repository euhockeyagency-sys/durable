"use strict";

// Owner decision 17.12.2026: pages do not show where the information comes
// from. Sources stay in the templates, in src/league-*.js and in
// docs/factcheck for internal checks; this filter removes them from the
// response. It keeps check dates, disclaimers, EHA's own channels and player
// evidence (Elite Prospects, Facebook, Instagram posts).

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const KEEP_HOSTS = /(^|\.)(localhost|eurohockeyagency\.com|eurohockeyagency\.ru|instagram\.com|facebook\.com|wa\.me|whatsapp\.com|t\.me|telegram\.me|linkedin\.com|youtube\.com|youtu\.be|vimeo\.com|eliteprospects\.com)$/i;
// Visa and transfer guides keep links to the authorities, the IIHF and national
// federations (owner decision 17.12.2026); media and other sites stay hidden.
const AUTHORITY_PAGES = new RegExp(`^/guides/(${[
  "documents-for-junior-and-senior-hockey-players", "dokumenty-dlya-yuniora-i-vzroslogo-hokkeista",
  "eu-vs-non-eu-passport-in-hockey", "pasport-es-i-non-eu-v-hokkee",
  "hockey-transfer-windows", "transfernye-okna-v-hokkee",
  "hockey-visas-and-transfers", "dokumenty-i-transfery-v-hokkee",
  "iihf-international-transfer", "mezhdunarodnyj-transfer-iihf",
  "travelling-for-a-hockey-tryout", "poezdka-na-prosmotr-v-hokkejnyj-klub",
  "work-visa-for-hockey-player", "rabochaya-viza-dlya-hokkeista",
  "after-mhl-and-nmhl-to-europe-options-for-russian-and-belarusian-players", "posle-mhl-i-nmhl-v-evropu-varianty-dlya-igrokov-iz-rossii-i-belarusi",
  "transfer-calendar-2026-27", "kalendar-transfernyh-okon-2026-27",
  "documents-and-iihf-transfer-for-a-minor-hockey-player", "dokumenty-nesovershennoletnego-hokkeista-i-transfer-iihf"
].join("|")})$`);
const AUTHORITY_HOSTS = /(^|\.)(europa\.eu|iihf\.com|swehockey\.se|migrationsverket\.se|swedenabroad\.se|ceskyhokej\.cz|czehockey\.cz|eishockey\.at|sihf\.ch|admin\.ch|um\.fi|migri\.fi|finhockey\.fi|eduskunta\.fi|bin\.yhdistysavain\.fi|pmlp\.gov\.lv|likumi\.lv|lhf\.lv|sejm\.gov\.pl|gov\.pl|mzv\.gov\.cz|gov\.cz|egov\.kz|oesterreich\.gv\.at|migration\.gv\.at|canada\.ca|bamf\.de|make-it-in-germany\.com|bund\.de|deb-online\.de|service-public\.(fr|gouv\.fr)|hockeyfrance\.com|gov\.uk|icehockeyuk\.co\.uk|englandicehockey\.com|hockeyslovakia\.sk|minv\.sk|migrelat\.lt|hockey\.lt|pzhl\.org\.pl|alps\.hockey|del-2\.org|fisg\.it|nationalleague\.ch|cdn\.sportigio\.com)$/i;
const SKIP_PAGES = /^\/(privacy|politika[^/]*|terms[^/]*|usloviya[^/]*)$/;

const SOURCE_WORD = /\bsources?\b|\bsourced\b|\breference points\b|источник|quellen?\b|lähte|zdroj|käll/i;
const DATE_LINE = /^[\s·|,.;:()]*((sources?\s+)?(checked|verified|reviewed)|проверен[оаы]?|источники проверены|geprüft|stand der prüfung)[\s:,–—-]*(on\s+)?[\d\p{L}\s.,:–-]{0,40}[\s.·)]*$/iu;

const SOURCE_REF = /sources? (below|listed|checked|and check dates)|checked against (the )?sources?|comparison: sources checked|once we see a primary source|on each league page|источник\p{L}* (ниже|проверен|и даты проверки)|сверен\p{L}* (с|по) источник|увидим первичный источник/iu;
const SOURCE_HEADING = /^\s*(\d+\.\s*)?((official|primary|verified)\s+)?(sources?|reference points)(\s+(and|,)\s+[\w\s]{0,40})?\s*$|^\s*(\d+\.\s*)?(официальные |первичные )?источники(\s+и\s+[\p{L}\s]{0,40})?\s*$/iu;

function parse(html) {
  const root = { tag: "#root", open: "", close: "", kids: [], parent: null };
  let node = root;
  const re = /<!--[\s\S]*?-->|<(script|style|svg|textarea|select)\b[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</g;
  for (const m of html.matchAll(re)) {
    const s = m[0];
    const tag = m[2] && m[2].toLowerCase();
    if (!tag) { node.kids.push({ text: s, raw: s.startsWith("<"), parent: node }); continue; }
    if (s.startsWith("</")) {
      let up = node;
      while (up !== root && up.tag !== tag) up = up.parent;
      if (up === root || up !== node) return null; // unbalanced markup: leave the page as it is
      up.close = s;
      node = up.parent;
    } else {
      const el = { tag, open: s, close: "", kids: [], parent: node };
      node.kids.push(el);
      if (!VOID.has(tag) && !s.endsWith("/>")) node = el;
    }
  }
  return node === root ? root : null;
}

const render = (n) => {
  if (!n.tag) return n.text;
  const inner = n.kids.map(render).join("");
  return n.open + (n.touched ? tidy(`${inner}</p>`).slice(0, -4) : inner) + n.close;
};
const textOf = (n) => n.tag ? n.kids.map(textOf).join(n.tag === "br" ? " " : "") : n.raw ? "" : n.text;
const attr = (n, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(n.open || "")?.[1] || "";
const remove = (n) => { const i = n.parent.kids.indexOf(n); if (i >= 0) n.parent.kids.splice(i, 1); };
const elements = (n, tag, out = []) => { for (const k of n.kids || []) { if (!k.tag) continue; if (!tag || k.tag === tag) out.push(k); elements(k, tag, out); } return out; };
const hasMedia = (n) => [n, ...elements(n)].some((e) => ["img", "input", "button", "form", "table", "iframe", "video", "details"].includes(e.tag));
const letters = (s) => s.replace(/&[a-z#\d]+;/gi, " ").replace(/[^\p{L}\p{N}]+/gu, "");

function isSourceLink(a, keepAuthorities = false) {
  const href = attr(a, "href");
  const m = /^https?:\/\/([^/:?#]+)/i.exec(href);
  return Boolean(m) && !KEEP_HOSTS.test(m[1]) && !(keepAuthorities && AUTHORITY_HOSTS.test(m[1]));
}

// "(", "· ", "; " and "Source:" left behind once the links are gone.
function tidy(html) {
  return html
    .replace(/\s*\((?:\s|[·,;|]|&nbsp;|и|and|см\.|see)*\)/gi, "")
    .replace(/(?:Sources?|Источники?|Quellen?)\s*:\s*(?=<\/|$)/g, "")
    .replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/(>)\s*·\s+/g, "$1").replace(/\s*·\s*(<\/(?:p|li|td|small|span|div)>)/g, "$1")
    .replace(/\s+([,.;])(?=[\s<])/g, "$1").replace(/,(\s*,)+/g, ",").replace(/([.:;])\s*[,;](?=[\s<])/g, "$1")
    .replace(/[:—–-]\s*(<\/(?:p|li|td)>)/g, "$1");
}

function cleanHeading(text) {
  return text
    .replace(/^(?:Verified |Official )?sources(?: and comparison limits)?(?:,)? and (?=FAQ)/i, "")
    .replace(/^Официальные источники и (?=FAQ|вопрос)/i, "")
    .replace(/,\s*(?:official\s+)?sources and FAQ/i, " and FAQ").replace(/,\s*источники и FAQ/i, " и FAQ")
    .replace(/\s+und offizielle Quellen/i, "").replace(/\s+ja viralliset lähteet/i, "")
    .replace(/^вопрос/, "Вопрос");
}

function hideSources(html, logicalPath = "") {
  if (SKIP_PAGES.test(logicalPath)) return html;
  const a = html.search(/<main[\s>]/);
  const b = html.lastIndexOf("</main>");
  if (a < 0 || b < a) return html;
  const root = parse(html.slice(a, b + 7));
  if (!root) return html;
  const keep = AUTHORITY_PAGES.test(logicalPath);
  // Lists that are empty in the template are filled by scripts (the calculator
  // tips, for example), so they must stay.
  const scripted = new Set(elements(root).filter((e) => (e.tag === "ul" || e.tag === "ol") && !elements(e, "li").length));

  // 1. Table columns that hold only the source.
  for (const table of elements(root, "table")) {
    const rows = elements(table, "tr");
    const cells = (tr) => tr.kids.filter((k) => k.tag === "td" || k.tag === "th");
    const head = rows.find((tr) => cells(tr).every((c) => c.tag === "th"));
    if (!head) continue;
    const drop = cells(head).map((c, i) => [c, i]).filter(([c]) => /^\s*(official |primary |официальный |первичный )?(sources?|источники?)(\s+(and|и)\s+(check(ed)? date|date|дата.*|проверка))?\s*$|^\s*(basis|основание)\s*$/i.test(textOf(c))).map(([, i]) => i);
    if (!drop.length || rows.some((tr) => cells(tr).some((c) => /colspan|rowspan/.test(c.open)))) continue;
    if (keep && elements(table, "a").some((e) => isSourceLink(e) && !isSourceLink(e, true))) {
      for (const tr of rows) for (const i of drop) {
        const c = cells(tr)[i];
        if (!c) continue;
        const name = /[а-яё]/i.test(textOf(cells(head)[0])) ? "Официальная ссылка" : "Official link";
        if (tr === head) c.kids = [{ text: name, raw: false, parent: c }];
        else {
          // Official links only, without leftovers of the hidden ones.
          const links = elements(c, "a").filter((e) => !isSourceLink(e, true));
          c.kids = links.flatMap((l, n) => [...(n ? [{ text: ", ", parent: c }] : []), Object.assign(l, { parent: c })]);
          if (!links.length) c.kids = [{ text: "—", parent: c }];
          c.open = c.open.replace(/data-label="[^"]*"/, `data-label="${name}"`);
        }
      }
      continue;
    }
    for (const tr of rows) { const cs = cells(tr); for (const i of drop) if (cs[i]) remove(cs[i]); }
  }

  // 2. Links. Link-only items and lines go completely; a link inside a
  // sentence becomes plain text.
  const touched = new Set();
  for (const link of elements(root, "a").filter((e) => isSourceLink(e, keep))) {
    const label = textOf(link);
    const at = link.parent.kids.indexOf(link);
    const before = link.parent.kids.slice(0, at).map(textOf).join("");
    const after = link.parent.kids.slice(at + 1).map(textOf).join("");
    const bracketed = /\([^()]*$/.test(before) && /^[^()]*\)/.test(after);
    const tail = /(^|[.!?;:—–·)]|\b(see|см\.))\s*$/i.test(before) && /^\s*($|[·,.;]|\()/.test(after);
    const reference = /↗/.test(label) || SOURCE_WORD.test(label) || bracketed || tail;
    touched.add(link.parent);
    link.parent.touched = true;
    if (reference) remove(link);
    else link.parent.kids.splice(at, 1, ...link.kids.map((k) => ({ ...k, parent: link.parent })));
  }
  for (const n of touched) {
    for (const li of [n]) for (let up = li; up && up.parent; up = up.parent) {
      if (!["li", "p", "small", "span", "strong", "em", "dd"].includes(up.tag) || hasMedia(up)) break;
      const rest = textOf(up);
      const linksLeft = elements(up, "a").length;
      const label = /^[\s\p{P}]*(official |primary |официальный |официальные |первичные )?(sources?|источники?|quellen?)[\s\p{P}]*$/iu.test(rest);
      if (!linksLeft && (letters(rest).length < 4 || label || DATE_LINE.test(rest) && up.tag !== "p")) { const par = up.parent; remove(up); up = { parent: par, tag: "" }; if (!["li", "p", "small", "span", "strong", "em", "dd"].includes(par.tag)) break; up = { parent: par, tag: "span", kids: [], open: "" }; } else break;
    }
  }

  // 3. Lines that only describe the sources.
  for (const p of elements(root).filter((e) => ["p", "small", "span"].includes(e.tag) && /source-(note|line|verification)/.test(attr(e, "class")))) if (p.parent) remove(p);

  // Sentences that point to the removed list ("checked against the sources below").
  for (const p of elements(root).filter((e) => ["p", "small", "li"].includes(e.tag) && SOURCE_WORD.test(textOf(e)))) {
    for (const k of p.kids) if (!k.tag && !k.raw && SOURCE_WORD.test(k.text)) {
      k.text = k.text.split(/(?<=[.!?])\s+/).filter((x) => !SOURCE_REF.test(x)).join(" ");
    }
    if (p.parent && letters(textOf(p)).length < 4 && !hasMedia(p)) remove(p);
  }

  // 4. Empty lists, then blocks and disclosures left without content.
  for (const list of elements(root).filter((e) => e.tag === "ul" || e.tag === "ol").reverse()) if (!scripted.has(list) && !elements(list, "li").length) remove(list);
  for (const box of elements(root).filter((e) => ["details", "section", "div", "aside"].includes(e.tag)).reverse()) {
    const heads = box.kids.filter((k) => /^(h[2-4]|summary)$/.test(k.tag || ""));
    if (heads.length !== 1 || !SOURCE_WORD.test(textOf(heads[0]))) continue;
    const body = box.kids.filter((k) => k !== heads[0] && !/section-number/.test(attr(k, "class")));
    const left = body.map(textOf).join(" ").trim();
    if (!body.some((k) => k.tag && hasMedia(k)) && !elements(box, "a").length && (letters(left).length < 4 || DATE_LINE.test(left))) remove(box);
  }

  // 5. Headings that announced the sources.
  for (const h of elements(root).filter((e) => /^(h[2-4]|summary)$/.test(e.tag))) {
    if (h.kids.length !== 1 || h.kids[0].tag) continue;
    const was = h.kids[0].text;
    let now = cleanHeading(was);
    if (now === was && SOURCE_HEADING.test(was)) {
      const ru = /[а-яё]/i.test(was);
      const faq = elements(h.parent, "details").length > 0;
      const official = keep && elements(h.parent, "a").some((e) => isSourceLink(e));
      now = official ? (ru ? "Официальные ссылки" : "Official links") : faq ? (ru ? "Вопросы и ответы" : "Questions and answers") : (ru ? "Важно знать" : "Good to know");
    }
    h.kids[0].text = now;
  }
  return html.slice(0, a) + render(root) + html.slice(b + 7);
}

module.exports = { hideSources, AUTHORITY_PAGES, AUTHORITY_HOSTS };
