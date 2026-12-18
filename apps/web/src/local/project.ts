import { getOriginalLayout, originalSteps } from "@annual/shared";
import type { LocalPage as Page, LocalProject as Project } from "@annual/shared";
export { localDraftProjectSchema as projectSchema, toSlide, type LocalPage as Page, type LocalProject as Project } from "@annual/shared";

export const names = {
  metric: "Ключевая цифра",
  story: "Тезисы",
  image: "Изображение",
  chart: "График",
  question: "Вопрос залу",
  "quiz-results": "Итоги квиза",
};
export function blank(kind: Page["kind"]): Page {
  const common = { id: crypto.randomUUID(), title: "Новый слайд", notes: "", comment: "" };
  switch (kind) {
    case "metric":
      return { ...common, kind, value: "0%", caption: "" };
    case "story":
      return { ...common, kind, body: "", items: [] };
    case "image":
      return { ...common, kind, caption: "", crop: false };
    case "chart":
      return {
        ...common,
        kind,
        unit: "%",
        caption: "",
        format: "bar",
        points: [
          { label: "До", value: 20 },
          { label: "После", value: 25 },
        ],
      };
    case "question":
      return { ...common, kind, choices: ["Вариант 1", "Вариант 2"], correct: null, quizGroup: "Квиз" };
    case "quiz-results":
      return { ...common, kind, title: "Итоги квиза", quizGroup: "Квиз", caption: "" };
  }
}
export const demo: Project = {
  format: "cuestage-local-1",
  title: "Регистрация в приложении · Демо",
  design:"bets",
  theme: "royal-violet",
  slides: [
    {
      id:"opening", kind:"story", designLayout:"cover",
      title:"Первый вход в приложение", body:"Как менялась регистрация за шесть недель", items:[],
      notes:"Цифры в этой презентации учебные. Сколько человек из тысячи добираются до конца регистрации?",
      comment:""
    },
    {
      id: "overview",
      kind: "metric",
      title: "Завершили регистрацию",
      value: "25%",
      caption: "На шестой неделе до конца дошли 250 из 1 000 начавших. На первой — 200 из 1 000.",
      notes: "За шесть недель доля выросла с двадцати до двадцати пяти процентов. Посмотрим, как именно это произошло.",
      comment: "",
    },
    {
      id: "data",
      kind: "chart",
      title: "Конверсия выросла за шесть недель",
      unit: "%",
      format: "line",
      caption: "Доля завершённых регистраций среди начавших",
      points: [20, 18, 21, 22, 24, 25].map((value, i) => ({ value, label: "Нед. " + (i + 1) })),
      notes: "Сравниваем пользователей по неделе начала регистрации.",
      comment: "",
    },
    {
      id: "changes",
      kind: "story",
      cards: true,
      title: "Что изменилось в форме",
      body: "Мы сократили путь до первого входа и упростили исправление ошибок.",
      items: [
        "Убрали повторный ввод телефона",
        "Перенесли заполнение профиля на потом",
        "Объяснили, как исправить ошибку в коде",
      ],
      notes: "Показать на примере, где раньше терялся пользователь.",
      comment: "",
    },
    {
      id: "discussion",
      kind: "question",
      title: "На сколько выросла конверсия за шесть недель?",
      choices: ["На 5%", "На 5 процентных пунктов", "На 25 процентных пунктов"],
      correct: 1,
      notes: "Разница между 25% и 20% равна пяти процентным пунктам. Относительный прирост составил 25%.",
      comment: "",
    },
    {
      id: "next",
      kind: "story",
      title: "От каждого пятого до каждого четвёртого",
      designLayout: "statement",
      body: "На шестой неделе регистрацию завершили на 50 человек больше на каждую тысячу начавших.",
      items: [],
      notes: "Мы меняли сразу три части формы. Выделить вклад каждой по этому сравнению нельзя.",
      comment: "",
    },
  ],
};
export function steps(s: Page) {
  if (getOriginalLayout(s.designLayout)) return originalSteps(s.designLayout);
  if (s.kind === "question" && s.correct !== null) return 1;
  return s.kind === "story" ? s.items.filter((x) => x.trim()).length : 0;
}
export function movePage(p: Project, from: number, to: number): Project {
  if (from === to || !p.slides[from] || !p.slides[to]) return p;
  const slides = [...p.slides];
  slides.splice(to, 0, ...slides.splice(from, 1));
  return { ...p, slides };
}
