// Categorised index of every published guide, rendered into both language
// hubs (/guides and /ru/guides) so all 40 guides carry an inbound link from the
// hub — not just the dozen that were hand-picked before. Slugs come from the
// PAGES table (the same source that gives them hreflang and a sitemap entry),
// and titles are each guide's own H1 shortened to its lead clause.
//
// Injected after prefixInternalLinks runs, so links are emitted already
// locale-prefixed rather than relying on the rewrite pass.

const GUIDES = [
  { en: "hockey-camp-tender-and-roster-place", ru: "lager-tender-i-mesto-v-sostave", cat: "parents", title: { en: "Camp, tender and roster: before paying", ru: "Лагерь, tender и состав: до оплаты" } },
  { en: "junior-hockey-usa", ru: "yuniorskie-ligi-ssha", cat: "parents", title: { en: "US junior hockey leagues compared", ru: "Сравнение юниорских лиг США" } },
  { en: "u18-stronger-league-or-more-ice-time", ru: "u18-silnaya-liga-ili-igrovoe-vremya", cat: "blog", title: { en: "U18: stronger league or more ice time?", ru: "U18: сильная лига или больше игрового времени?" } },
  { en: "why-good-hockey-stats-do-not-bring-club-offers", ru: "pochemu-horoshaya-statistika-ne-daet-predlozhenie-kluba", cat: "blog", title: { en: "Good statistics but no club offers", ru: "Хорошая статистика, но нет предложений клуба" } },
  { en: "hockey-in-austria", ru: "hokkej-v-avstrii", cat: "countries", title: { en: "Hockey in Austria", ru: "Хоккей в Австрии" } },
  { en: "hockey-in-belarus", ru: "hokkej-v-belarusi", cat: "countries", title: { en: "Hockey in Belarus", ru: "Хоккей в Беларуси" } },
  { en: "hockey-in-belgium", ru: "hokkej-v-belgii", cat: "countries", title: { en: "Hockey in Belgium", ru: "Хоккей в Бельгии" } },
  { en: "hockey-in-canada", ru: "hokkej-v-kanade", cat: "countries", title: { en: "Hockey in Canada", ru: "Хоккей в Канаде" } },
  { en: "hockey-in-croatia", ru: "hokkej-v-horvatii", cat: "countries", title: { en: "Hockey in Croatia", ru: "Хоккей в Хорватии" } },
  { en: "hockey-in-czechia", ru: "hokkej-v-chexii", cat: "countries", title: { en: "Hockey in Czechia", ru: "Хоккей в Чехии" } },
  { en: "hockey-in-denmark", ru: "hokkej-v-danii", cat: "countries", title: { en: "Hockey in Denmark", ru: "Хоккей в Дании" } },
  { en: "hockey-in-estonia", ru: "hokkej-v-estonii", cat: "countries", title: { en: "Hockey in Estonia", ru: "Хоккей в Эстонии" } },
  { en: "hockey-in-finland", ru: "hokkej-v-finlyandii", cat: "countries", title: { en: "Hockey in Finland", ru: "Хоккей в Финляндии" } },
  { en: "hockey-in-france", ru: "hokkej-vo-francii", cat: "countries", title: { en: "Hockey in France", ru: "Хоккей во Франции" } },
  { en: "hockey-in-germany", ru: "hokkej-v-germanii", cat: "countries", title: { en: "Hockey in Germany", ru: "Хоккей в Германии" } },
  { en: "hockey-in-hungary", ru: "hokkej-v-vengrii", cat: "countries", title: { en: "Hockey in Hungary", ru: "Хоккей в Венгрии" } },
  { en: "hockey-in-italy", ru: "hokkej-v-italii", cat: "countries", title: { en: "Hockey in Italy", ru: "Хоккей в Италии" } },
  { en: "hockey-in-japan", ru: "hokkej-v-yaponii", cat: "countries", title: { en: "Hockey in Japan", ru: "Хоккей в Японии" } },
  { en: "hockey-in-kazakhstan", ru: "hokkej-v-kazahstane", cat: "countries", title: { en: "Hockey in Kazakhstan", ru: "Хоккей в Казахстане" } },
  { en: "hockey-in-latvia", ru: "hokkej-v-latvii", cat: "countries", title: { en: "Hockey in Latvia", ru: "Хоккей в Латвии" } },
  { en: "hockey-in-lithuania", ru: "hokkej-v-litve", cat: "countries", title: { en: "Hockey in Lithuania", ru: "Хоккей в Литве" } },
  { en: "hockey-in-netherlands", ru: "hokkej-v-niderlandah", cat: "countries", title: { en: "Hockey in Netherlands", ru: "Хоккей в Нидерландах" } },
  { en: "hockey-in-norway", ru: "hokkej-v-norvegii", cat: "countries", title: { en: "Hockey in Norway", ru: "Хоккей в Норвегии" } },
  { en: "hockey-in-poland", ru: "hokkej-v-polshe", cat: "countries", title: { en: "Hockey in Poland", ru: "Хоккей в Польше" } },
  { en: "hockey-in-romania", ru: "hokkej-v-rumynii", cat: "countries", title: { en: "Hockey in Romania", ru: "Хоккей в Румынии" } },
  { en: "hockey-in-slovakia", ru: "hokkej-v-slovakii", cat: "countries", title: { en: "Hockey in Slovakia", ru: "Хоккей в Словакии" } },
  { en: "hockey-in-slovenia", ru: "hokkej-v-slovenii", cat: "countries", title: { en: "Hockey in Slovenia", ru: "Хоккей в Словении" } },
  { en: "hockey-in-serbia", ru: "hokkej-v-serbii", cat: "countries", title: { en: "Hockey in Serbia", ru: "Хоккей в Сербии" } },
  { en: "hockey-in-spain", ru: "hokkej-v-ispanii", cat: "countries", title: { en: "Hockey in Spain", ru: "Хоккей в Испании" } },
  { en: "hockey-in-sweden", ru: "hokkej-v-shvecii", cat: "countries", title: { en: "Hockey in Sweden", ru: "Хоккей в Швеции" } },
  { en: "hockey-in-switzerland", ru: "hokkej-v-shvejcarii", cat: "countries", title: { en: "Hockey in Switzerland", ru: "Хоккей в Швейцарии" } },
  { en: "hockey-in-united-kingdom", ru: "hokkej-v-velikobritanii", cat: "countries", title: { en: "Hockey in the United Kingdom", ru: "Хоккей в Великобритании" } },
  { en: "hockey-in-usa", ru: "hokkej-v-ssha", cat: "countries", title: { en: "Hockey in the United States", ru: "Хоккей в США" } },
  { en: "find-a-hockey-club-in-europe", ru: "kak-najti-hokkejnyj-klub-v-evrope", cat: "process", title: { en: "Find a hockey club in Europe", ru: "Как найти хоккейный клуб в Европе" } },
  { en: "how-to-choose-a-hockey-league", ru: "kak-vybrat-ligu", cat: "process", title: { en: "How to assess a realistic league level", ru: "Как оценить реалистичный уровень лиги" } },
  { en: "hockey-resume-for-european-clubs", ru: "hokkejnoe-rezyume", cat: "process", title: { en: "Hockey resume for a European club", ru: "Хоккейное резюме для европейского клуба" } },
  { en: "compare-two-hockey-team-offers", ru: "kak-sravnit-dva-predlozheniya-komand", cat: "process", title: { en: "Two team offers: how to choose", ru: "Два предложения команд: как выбрать" } },
  { en: "after-u20-senior-hockey-in-europe", ru: "posle-u20-vzroslyj-hokkej-v-evrope", cat: "process", title: { en: "After U20: moving into senior hockey", ru: "После U20: переход во взрослый хоккей" } },
  { en: "hockey-video-for-clubs", ru: "video-dlya-kluba", cat: "process", title: { en: "Highlights or a full game?", ru: "Хайлайты или полная игра?" } },
  { en: "how-a-hockey-agent-works", ru: "kak-rabotaet-hokkejnyj-agent", cat: "process", title: { en: "How a hockey agent works", ru: "Как работает хоккейный агент" } },
  { en: "does-a-junior-hockey-player-need-an-agent", ru: "nuzhen-li-agent-yunioru-hokkeistu", cat: "parents", title: { en: "Does a junior player need an agent?", ru: "Нужен ли агент юниору?" } },
  { en: "hockey-player-salaries-in-europe", ru: "zarplaty-hokkeistov-v-evrope", cat: "process", title: { en: "Hockey player salaries in Europe", ru: "Зарплаты хоккеистов в Европе" } },
  { en: "icehl-and-alps-hockey-league-salaries", ru: "zarplaty-icehl-i-alps-hockey-league", cat: "process", title: { en: "ICEHL and Alps Hockey League salaries", ru: "Зарплаты в ICEHL и Alps Hockey League" } },
  { en: "how-to-choose-a-hockey-academy", ru: "kak-vybrat-hokkejnuyu-akademiyu", cat: "parents", title: { en: "How to choose a hockey academy", ru: "Как выбрать хоккейную академию" } },
  { en: "hockey-academies-in-europe-cost-and-admission", ru: "hokkejnye-akademii-evropy-stoimost-i-postuplenie", cat: "parents", title: { en: "Hockey academies in Europe: cost, conditions and admission", ru: "Хоккейные академии в Европе: стоимость, условия и поступление" } },
  { en: "after-mhl-and-nmhl-to-europe-options-for-russian-and-belarusian-players", ru: "posle-mhl-i-nmhl-v-evropu-varianty-dlya-igrokov-iz-rossii-i-belarusi", cat: "process", title: { en: "After the MHL and NMHL: European options for Russian and Belarusian players", ru: "После МХЛ и НМХЛ в Европу: варианты для игроков из России и Беларуси" } },
  { en: "find-a-hockey-club-mid-season", ru: "najti-hokkejnyj-klub-v-seredine-sezona", cat: "process", title: { en: "Find a hockey club mid-season", ru: "Найти клуб в середине сезона" } },
  { en: "pro-hockey-in-europe-after-college", ru: "igrat-v-evrope-posle-ncaa-i-kolledzha", cat: "process", title: { en: "Pro hockey in Europe after college", ru: "Хоккей в Европе после колледжа" } },
  { en: "transfer-calendar-2026-27", ru: "kalendar-transfernyh-okon-2026-27", cat: "documents", title: { en: "Transfer calendar 2026/27", ru: "Календарь трансферных окон 2026/27" } },
  { en: "hockeyettan-vs-mestis", ru: "hockeyettan-ili-mestis", cat: "comparisons", title: { en: "HockeyEttan vs Mestis", ru: "HockeyEttan или Mestis" } },
  { en: "tauron-hokej-liga-vs-ligue-magnus", ru: "tauron-hokej-liga-ili-ligue-magnus", cat: "comparisons", title: { en: "TAURON Hokej Liga (PHL) vs Ligue Magnus", ru: "TAURON Hokej Liga (PHL) или Ligue Magnus" } },
  { en: "alps-hockey-league-vs-oberliga", ru: "alps-hockey-league-ili-oberliga", cat: "comparisons", title: { en: "Alps Hockey League vs Oberliga", ru: "Alps Hockey League или Oberliga" } },
  { en: "why-points-do-not-translate-between-hockey-leagues", ru: "pochemu-ochki-ne-perenosyatsya-mezhdu-ligami", cat: "process", title: { en: "Why points do not translate between leagues", ru: "Почему очки не переносятся между лигами" } },
  { en: "import-player-first-two-weeks-checklist", ru: "pervye-dve-nedeli-legionera-v-klube", cat: "clubs", title: { en: "Import player's first two weeks (clubs)", ru: "Первые две недели легионера (клубам)" } },
  { en: "import-player-on-a-budget-for-second-and-third-division-clubs", ru: "legioner-s-ogranichennym-byudzhetom-dlya-klubov-vtorogo-i-tretego-diviziona", cat: "clubs", title: { en: "Import player on a budget (clubs)", ru: "Легионер с ограниченным бюджетом (клубам)" } },
  { en: "european-u20-hockey-sweden-finland-czechia-switzerland-austria", ru: "evropejskie-u20-shvetsiya-finlyandiya-chehiya-shvejcariya-avstriya", cat: "parents", title: { en: "European U20: Sweden, Finland, Czechia, Switzerland, Austria", ru: "Европейские U20: Швеция, Финляндия, Чехия, Швейцария, Австрия" } },
  { en: "from-usphl-ehl-na3hl-to-senior-hockey-in-europe", ru: "iz-usphl-ehl-na3hl-vo-vzroslyj-hokkej-evropy", cat: "process", title: { en: "From USPHL, EHL or NA3HL to senior hockey in Europe", ru: "Из USPHL, EHL и NA3HL во взрослый хоккей Европы" } },
  { en: "hockey-player-insurance-abroad", ru: "strahovka-hokkeista-legionera", cat: "process", title: { en: "Import player insurance: club vs player", ru: "Страховка легионера: клуб и игрок" } },
  { en: "net-vs-gross-hockey-salary-germany-poland", ru: "netto-i-brutto-zarplata-hokkeista-germaniya-polsha", cat: "process", title: { en: "Net vs gross: €2,000 in Germany and Poland", ru: "Нетто и брутто: 2 000 евро в Германии и Польше" } },
  { en: "restart-hockey-career-after-bad-season-or-injury", ru: "perezapusk-kariery-posle-slabogo-sezona-ili-travmy", cat: "process", title: { en: "Restart a hockey career after a weak season or injury", ru: "Перезапуск карьеры после слабого сезона или травмы" } },
  { en: "paid-hockey-showcases-in-europe", ru: "platnye-prosmotry-i-shoukejsy-v-evrope", cat: "parents", title: { en: "Paid tryouts and showcases in Europe", ru: "Платные просмотры и шоукейсы в Европе" } },
  { en: "france-poland-or-alps-hockey-league-after-juniors", ru: "franciya-polsha-ili-alps-hockey-league-posle-yuniorov", cat: "process", title: { en: "France, Poland or AlpsHL after juniors", ru: "Франция, Польша или AlpsHL после юниоров" } },
  { en: "best-european-hockey-leagues-for-imports", ru: "luchshie-ligi-evropy-dlya-legionerov", cat: "process", title: { en: "Top 10 European leagues for imports 2026/27", ru: "Топ-10 лиг Европы для легионеров 2026/27" } },
  { en: "european-hockey-import-rules-2026-27", ru: "limity-legionerov-v-ligah-evropy-2026-27", cat: "documents", title: { en: "Import limits in European leagues 2026/27", ru: "Лимиты легионеров в лигах Европы 2026/27" } },
  { en: "hockey-agent-in-germany", ru: "hokkejnyj-agent-v-germanii", cat: "process", title: { en: "Hockey agent in Germany", ru: "Хоккейный агент в Германии" } },
  { en: "hockey-agent-in-sweden", ru: "hokkejnyj-agent-v-shvecii", cat: "process", title: { en: "Hockey agent in Sweden", ru: "Хоккейный агент в Швеции" } },
  { en: "hockey-agent-in-finland", ru: "hokkejnyj-agent-v-finlyandii", cat: "process", title: { en: "Hockey agent in Finland", ru: "Хоккейный агент в Финляндии" } },
  { en: "hockey-agent-in-czechia", ru: "hokkejnyj-agent-v-chexii", cat: "process", title: { en: "Hockey agent in Czechia", ru: "Хоккейный агент в Чехии" } },
  { en: "hockey-agent-in-switzerland", ru: "hokkejnyj-agent-v-shvejcarii", cat: "process", title: { en: "Hockey agent in Switzerland", ru: "Хоккейный агент в Швейцарии" } },
  { en: "hockey-agent-in-austria", ru: "hokkejnyj-agent-v-avstrii", cat: "process", title: { en: "Hockey agent in Austria", ru: "Хоккейный агент в Австрии" } },
  { en: "hockey-agent-in-france", ru: "hokkejnyj-agent-vo-francii", cat: "process", title: { en: "Hockey agent in France", ru: "Хоккейный агент во Франции" } },
  { en: "hockey-agent-in-norway", ru: "hokkejnyj-agent-v-norvegii", cat: "process", title: { en: "Hockey agent in Norway", ru: "Хоккейный агент в Норвегии" } },
  { en: "hockey-agent-in-denmark", ru: "hokkejnyj-agent-v-danii", cat: "process", title: { en: "Hockey agent in Denmark", ru: "Хоккейный агент в Дании" } },
  { en: "hockey-agent-in-netherlands", ru: "hokkejnyj-agent-v-niderlandah", cat: "process", title: { en: "Hockey agent in the Netherlands", ru: "Хоккейный агент в Нидерландах" } },
  { en: "hockey-agent-in-slovakia", ru: "hokkejnyj-agent-v-slovakii", cat: "process", title: { en: "Hockey agent in Slovakia", ru: "Хоккейный агент в Словакии" } },
  { en: "how-to-verify-a-hockey-club-offer", ru: "kak-proverit-predlozhenie-hokkejnogo-kluba", cat: "process", title: { en: "How to verify a hockey club offer", ru: "Как проверить предложение хоккейного клуба" } },
  { en: "hockey-market-map-2026", ru: "karta-hokkejnyh-rynkov-2026", cat: "process", title: { en: "Hockey Market Map 2026", ru: "Карта хоккейных рынков 2026" } },
  { en: "iihf-international-transfer", ru: "mezhdunarodnyj-transfer-iihf", cat: "documents", title: { en: "IIHF international transfer", ru: "Международный трансфер IIHF" } },
  { en: "hockey-transfer-windows", ru: "transfernye-okna-v-hokkee", cat: "documents", title: { en: "Hockey transfer windows", ru: "Трансферные окна в хоккее" } },
  { en: "hockey-visas-and-transfers", ru: "dokumenty-i-transfery-v-hokkee", cat: "documents", title: { en: "Hockey visas, passports and international transfers", ru: "Документы, визы и трансферы для хоккеистов" } },
  { en: "work-visa-for-hockey-player", ru: "rabochaya-viza-dlya-hokkeista", cat: "documents", title: { en: "Work visa for a hockey player", ru: "Рабочая виза для хоккеиста" } },
  { en: "documents-for-junior-and-senior-hockey-players", ru: "dokumenty-dlya-yuniora-i-vzroslogo-hokkeista", cat: "documents", title: { en: "Documents for junior and senior hockey players in Europe", ru: "Документы для юниора и взрослого хоккеиста в Европе" } },
  { en: "eu-vs-non-eu-passport-in-hockey", ru: "pasport-es-i-non-eu-v-hokkee", cat: "documents", title: { en: "EU vs non-EU passport in European hockey", ru: "Паспорт ЕС и non-EU в европейском хоккее" } },
  { en: "travelling-for-a-hockey-tryout", ru: "poezdka-na-prosmotr-v-hokkejnyj-klub", cat: "documents", title: { en: "Travelling for a hockey tryout", ru: "Поездка на просмотр в хоккейный клуб" } }
  ,{ en: "what-to-ask-a-hockey-agent-before-a-trial", ru: "chto-sprosit-u-hokkejnogo-agenta-pered-prosmotrom", cat: "clubs", title: { en: "What to ask a hockey agent before a trial", ru: "Что спросить у хоккейного агента перед просмотром" } }
  ,{ en: "running-an-efficient-trial-checklist", ru: "kak-provesti-effektivnyj-prosmotr", cat: "clubs", title: { en: "Running an efficient trial: a checklist", ru: "Эффективный просмотр: чек-лист для клуба" } }
  ,{ en: "what-game-video-tells-a-club", ru: "chto-igrovoe-video-pokazyvaet-klubu", cat: "clubs", title: { en: "What game video tells a club", ru: "Что игровое видео показывает клубу" } }
  ,{ en: "czechia-tipsport-extraliga-vs-switzerland-national-league", ru: "chehiya-tipsport-extraliga-vs-shvejcariya-national-league", cat: "comparisons", title: { en: "Tipsport Extraliga vs National League", ru: "Tipsport Extraliga vs National League" } }
  ,{ en: "czechia-maxa-liga-vs-slovakia-tipos-shl", ru: "chehiya-maxa-liga-vs-slovakiya-tipos-shl", cat: "comparisons", title: { en: "Maxa liga vs TIPOS SHL", ru: "Maxa liga vs TIPOS SHL" } }
  ,{ en: "sweden-hockeyallsvenskan-vs-finland-mestis", ru: "shvetsiya-hockeyallsvenskan-vs-finlyandiya-mestis", cat: "comparisons", title: { en: "HockeyAllsvenskan vs Mestis", ru: "HockeyAllsvenskan vs Mestis" } }
  ,{ en: "germany-del2-vs-czechia-maxa-liga", ru: "germaniya-del2-vs-chehiya-maxa-liga", cat: "comparisons", title: { en: "DEL2 vs Maxa liga", ru: "DEL2 vs Maxa liga" } }
  ,{ en: "hockey-academies-in-north-america", ru: "hokkejnye-akademii-severnoj-ameriki", cat: "parents", title: { en: "Hockey academies in North America", ru: "Хоккейные академии Северной Америки" } }
  ,{ en: "child-safety-and-host-families-in-hockey", ru: "bezopasnost-rebenka-i-prinimayushchaya-semya", cat: "parents", title: { en: "Child safety and host families", ru: "Безопасность ребёнка и принимающая семья" } }
  ,{ en: "homesickness-and-adaptation-for-young-hockey-players", ru: "adaptaciya-yunogo-hokkeista-za-rubezhom", cat: "parents", title: { en: "Homesickness and adaptation abroad", ru: "Адаптация и тоска по дому" } }
  ,{ en: "hockey-offer-scams-and-sample-offer", ru: "moshennichestvo-v-hokkee-i-obrazec-oferty", cat: "parents", title: { en: "Offer scams and a sample offer", ru: "Мошенничество и образец оферты" } }
  ,{ en: "junior-hockey-age-pathway-ncaa-chl", ru: "put-yunogo-hokkeista-po-vozrastam-ncaa-chl", cat: "parents", title: { en: "Age pathway, NCAA and CHL rules", ru: "Возрастной путь, правила NCAA и CHL" } }
  ,{ en: "junior-hockey-school-and-education-abroad", ru: "shkola-i-obrazovanie-yunogo-hokkeista-za-rubezhom", cat: "parents", title: { en: "School and education abroad", ru: "Школа и образование за рубежом" } }
  ,{ en: "junior-hockey-europe-vs-north-america", ru: "yuniorskij-hokkej-evropa-ili-severnaya-amerika", cat: "parents", title: { en: "Europe vs North America for juniors", ru: "Европа или Северная Америка для юниоров" } }
  ,{ en: "junior-hockey-calendar-by-month", ru: "kalendar-yunogo-hokkeista-po-mesyacam", cat: "parents", title: { en: "Calendar by month", ru: "Календарь по месяцам" } }
  ,{ en: "documents-and-iihf-transfer-for-a-minor-hockey-player", ru: "dokumenty-nesovershennoletnego-hokkeista-i-transfer-iihf", cat: "parents", title: { en: "Documents and IIHF transfer for a minor", ru: "Документы и трансфер IIHF для несовершеннолетнего" } }
];

const CATEGORIES = [
  { id: "blog", label: { en: "Agent blog", ru: "Блог агента" } },
  { id: "countries", label: { en: "By country", ru: "По странам" } },
  { id: "process", label: { en: "Getting signed", ru: "Как попасть в клуб" } },
  { id: "documents", label: { en: "Documents, visas & transfers", ru: "Документы, визы и трансферы" } }
  ,{ id: "clubs", label: { en: "For clubs", ru: "Клубам" } }
  ,{ id: "comparisons", label: { en: "League comparisons", ru: "Сравнение лиг" } }
  ,{ id: "parents", label: { en: "For parents of juniors", ru: "Родителям юниоров" } }
];

const COPY = {
  en: { kicker: "All guides", heading: "Every guide, by topic" },
  ru: { kicker: "Все материалы", heading: "Все материалы по темам" }
};

const escape = (value) =>
  String(value).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

function guideIndex(locale) {
  const loc = locale === "ru" ? "ru" : "en";
  const prefix = loc === "ru" ? "/ru" : "";
  const t = COPY[loc];
  const groups = CATEGORIES.map((cat) => {
    const items = GUIDES.filter((g) => g.cat === cat.id);
    if (!items.length) return "";
    const links = items
      .map((g) => `<li><a href="${prefix}/guides/${g[loc]}">${escape(g.title[loc])}</a></li>`)
      .join("");
    return `<div class="guide-cat"><h3>${escape(cat.label[loc])}</h3><ul>${links}</ul></div>`;
  }).join("");
  return (
    `<section class="guide-index wrap">` +
    `<span class="section-number">${escape(t.kicker)}</span>` +
    `<h2>${escape(t.heading)}</h2>` +
    `<div class="guide-cats">${groups}</div>` +
    `</section>`
  );
}

// Sideways links between guides. Injected before </main> on each individual
// guide page, so every guide both offers and receives contextual links. The
// picks are the next few guides in the same category, chosen cyclically, so
// inbound links spread evenly and no guide is left with too few (the thin
// country guides in particular). Titled distinctly so it coexists with any
// hand-written "Related guides" block a page may already carry.
const RELATED_COUNT = 5;
const RELATED_COPY = {
  en: { heading: "More guides on this topic", transfer: "Hockey transfer windows" },
  ru: { heading: "Ещё материалы по теме", transfer: "Трансферные окна в хоккее" }
};

function relatedGuides(logicalPath, locale) {
  const loc = locale === "ru" ? "ru" : "en";
  const prefix = loc === "ru" ? "/ru" : "";
  const match = logicalPath.match(/^\/guides\/(.+)$/);
  if (!match) return "";
  const self = GUIDES.find((g) => g.en === match[1] || g.ru === match[1]);
  if (!self) return "";
  // Keep the small club track connected to the existing club-facing video
  // guide as well, so every new club guide receives three automatic inbound
  // related links without misclassifying that player-preparation article in
  // the hub.
  // The two-article blog track is read by the same families as the parent
  // guides, so it shares one related-links pool with them.
  const siblings = (self.cat === "clubs" || self.en === "hockey-video-for-clubs")
    ? GUIDES.filter((g) => g.cat === "clubs" || g.en === "hockey-video-for-clubs")
    : (self.cat === "blog" || self.cat === "parents")
      ? GUIDES.filter((g) => g.cat === "blog" || g.cat === "parents")
      : GUIDES.filter((g) => g.cat === self.cat);
  const index = siblings.indexOf(self);
  const picks = [];
  for (let step = 1; step <= RELATED_COUNT && picks.length < siblings.length - 1; step += 1) {
    picks.push(siblings[(index + step) % siblings.length]);
  }
  if (!picks.length) return "";
  const links = picks
    .map((g) => `<li><a href="${prefix}/guides/${g[loc]}">${escape(g.title[loc])}</a></li>`)
    .join("");
  const transferLink = self.cat === "countries"
    ? `<li><a href="${prefix}/guides/${loc === "ru" ? "transfernye-okna-v-hokkee" : "hockey-transfer-windows"}">${escape(RELATED_COPY[loc].transfer)}</a></li>`
    : "";
  return (
    `<section class="related-guides wrap">` +
    `<h2>${escape(RELATED_COPY[loc].heading)}</h2>` +
    `<ul class="related-list">${links}${transferLink}</ul>` +
    `</section>`
  );
}

module.exports = { guideIndex, relatedGuides, GUIDES };
