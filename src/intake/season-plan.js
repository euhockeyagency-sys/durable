"use strict";

// Internal, editable response starter: this is not a recommendation algorithm.
function seasonPlanDraft(a) {
  if (a.source?.intent !== "season_plan") return null;
  const plan = a.source.season_plan || {};
  const ru = a.source.locale === "ru";
  const routes = { europe: ru ? "Европа" : "Europe", ncdc: "NCDC", aaa_prep: "AAA / Prep",
    undecided: ru ? "пока не решили" : "not sure yet" };
  const schools = { required: ru ? "нужна" : "needed", not_required: ru ? "не нужна" : "not needed",
    undecided: ru ? "пока не знают" : "not decided" };
  const budget = plan.budget || a.profile?.budget;
  const fullGame = a.profile?.videoType === "full_game" && Boolean(a.video_urls?.length);
  const empty = ru ? "не указано" : "not supplied";
  const intro = ru ? [
    `План сезона EHA — ${plan.season || "[сезон]"}`,
    `Игрок: ${a.player_name}, ${a.birth_year} г.р.`,
    `Клуб / лига: ${a.current_club || empty} / ${plan.league || a.profile?.currentLeague || empty}`,
    `Запрос семьи: ${routes[plan.route] || empty}; школа: ${schools[plan.school] || empty}.`,
    `Бюджет со слов семьи: ${budget || empty}.`,
    "", "Основной маршрут: [лига/уровень и почему подходит]",
    "Запасной маршрут: [вариант и когда его выбрать]",
    "", "Расходы: укажите суммы и валюту, отдельно помечая «подтверждено клубом», «ориентир» или «неизвестно».",
    "Хоккей: [ ] · Жильё и питание: [ ] · Школа: [ ] · Страховка и поездки: [ ]",
    "Что подтвердить у клуба: [роль, место в составе, условия и полная письменная смета]",
    fullGame ? "Следующий шаг: [посмотреть полный матч и указать, что проверяем]" :
      "Следующий шаг: пришлите ссылку на недавний полный матч, номер игрока и цвет формы."
  ] : [
    `EHA Season Plan — ${plan.season || "[season]"}`,
    `Player: ${a.player_name}, born ${a.birth_year}`,
    `Club / league: ${a.current_club || empty} / ${plan.league || a.profile?.currentLeague || empty}`,
    `Family preference: ${routes[plan.route] || empty}; schooling: ${schools[plan.school] || empty}.`,
    `Family-stated budget: ${budget || empty}.`,
    "", "Primary route: [league/level and why it fits]",
    "Backup route: [option and when it makes sense]",
    "", "Costs: enter amounts and currency; mark each as club-confirmed, estimate or unknown.",
    "Hockey: [ ] · Housing and meals: [ ] · School: [ ] · Insurance and travel: [ ]",
    "Check with the club: [role, roster status, terms and a full written quote]",
    fullGame ? "Next step: [review the full game and state what to check]" :
      "Next step: please send a recent full-game link and the player's jersey number and colour."
  ];
  return { ru, text: intro.join("\n") };
}

module.exports = { seasonPlanDraft };
