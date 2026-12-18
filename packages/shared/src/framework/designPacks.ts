// Only public authoring metadata. No source decks, sample numbers or executable themes.
export const DESIGN_IDS = ["juicy","brand","bets"] as const;
export type DesignId = (typeof DESIGN_IDS)[number];
export const DESIGN_LAYOUTS = ["auto","cover","poster","section","statement","tiles","list"] as const;
export type DesignLayout = (typeof DESIGN_LAYOUTS)[number];

const layouts = [
  {id:"auto",name:"Автоматически",description:"Подобрать композицию по типу контента и количеству пунктов.",kinds:["story","metric","image","chart","question"]},
  {id:"cover",name:"Обложка",description:"Начало рассказа или главы. Короткая фраза и образ.",kinds:["story"]},
  {id:"poster",name:"Афиша",description:"Контрастное открытие главы.",kinds:["story"]},
  {id:"section",name:"Раздел",description:"Начало главы. Номер раздела считается автоматически. Оставьте название и короткое пояснение без иллюстрации.",kinds:["story"]},
  {id:"statement",name:"Одна мысль",description:"Главный вывод или поворот в рассказе, без списка.",kinds:["story"]},
  {id:"tiles",name:"Карточки",description:"От двух до пяти равных по весу тезисов. Короткие фразы без рисунка.",kinds:["story"]},
  {id:"list",name:"Список",description:"Шаги в заданном порядке. До пяти пунктов.",kinds:["story"]},
];
const kinds = [
  {kind:"metric",when:"Ключевая цифра с периодом и базой сравнения",fields:["title","value","caption"]},
  {kind:"story",when:"Обложка, вывод, 2–5 тезисов или ход демонстрации",fields:["title","body","items"]},
  {kind:"chart",when:"Одна серия. 2–8 значений с единицей и периодом",fields:["title","format","unit","points","caption"]},
  {kind:"image",when:"Экран продукта или иллюстрация",fields:["title","image","caption","crop"]},
  {kind:"question",when:"Обсуждение или квиз с одним верным ответом",fields:["title","choices","correct"]}
];
const spec = {
  juicy:["Сочный 3D","Выступления, обучение и демо с героями и объёмными иллюстрациями."],
  brand:["Т-Мобайл","Фирменная подача результатов, крупных чисел и сравнений."],
  bets:["Big Bets","Яркие продуктовые истории, стратегия и разбор приоритетов."]
};
const covers = {
  juicy: {
    cover:"Выступление или мастер-класс. Персонаж на жёлтом круге, подзаголовок на ленте.",
    poster:"Начало новой темы. Контрастные поля и крупный персонаж справа.",
  },
  brand: {
    cover:"Титульный лист отчёта. Заголовок внизу слева, иллюстрация справа.",
    poster:"Открытие раздела. Фирменный узор слева, белый заголовок на фиолетовом справа.",
  },
  bets: {
    cover:"Название проекта и короткая вводная. Жёлтое поле, крупный заголовок и объёмная иллюстрация.",
    poster:"Приоритет или направление. Крупный заголовок слева, панель с узором справа.",
  },
};

export const DESIGN_PACKS = DESIGN_IDS.map(id=>({
  id,name:spec[id][0],description:spec[id][1],version:"1.1.0",updatedAt:"2026-12-18",
  format:"cuestage-local-1",canvas:{width:1920,height:1080},kinds,
  layouts: layouts.map(layout => layout.id === "cover" || layout.id === "poster"
    ? {...layout, description:covers[id][layout.id]} : layout),
}));
