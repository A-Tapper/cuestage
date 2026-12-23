import { originalFigureError } from "./originalFigures.js";
import { getOriginalLayout, ORIGINAL_BINDINGS, originalValuesError } from "./designPacks.js";
import { ALL_QUIZ_GROUPS_ID, getQuizGroupMeta, gameConfigError } from "../types/interactive.js";
import { getSlideGuardrailWarnings } from "./archetypes.js";
import type { PublicPresentationConfig } from "../types/deck.js";

export type PresentationIssue = {
  slideId?: string;
  code: string;
  message: string;
  severity: "warning" | "error";
};

const blank = (s?: string) => !s?.trim();
const normalize = (s: string) => s.trim().replace(/\s+/gu, " ").toLocaleLowerCase("ru");
const repeated = (strings: string[]) => new Set(strings.map(normalize)).size !== strings.length;

// Inspect just the header here. The browser fully decodes imported images.
function brokenImage(url?: string): boolean {
  const match = url && /^data:image\/(png|jpeg|webp);base64,/.exec(url);
  if (!url || !match) return false;
  const offset = match[0].length;
  if (url.length - offset < 28) return true;
  try {
    const header = atob(url.slice(offset, offset + 16));
    if (match[1] === "png") return !header.startsWith("\x89PNG\r\n\x1a\n");
    if (match[1] === "jpeg") return !header.startsWith("\xff\xd8\xff");
    return !header.startsWith("RIFF") || header.slice(8) !== "WEBP";
  } catch {
    return true;
  }
}

// Checks the structured deck only. Verifying factual claims and pixel overflow are separate tasks.
export function checkPresentation(deck: PublicPresentationConfig): PresentationIssue[] {
  const issues: PresentationIssue[] = [];
  if (blank(deck.title)) issues.push({ code: "untitled", severity: "warning", message: "Дайте презентации название, чтобы её было проще найти." });
  if (!deck.slides.length) issues.push({ code: "empty", severity: "error", message: "Добавьте хотя бы один слайд." });
  const ids = new Set<string>();
  const questions = new Set<string>();
  for (const slide of deck.slides) {
    const issue = (code: string, message: string, severity: PresentationIssue["severity"] = "warning") => {
      issues.push({ slideId: slide.id, severity, code, message });
    };
    const error = (code: string, message: string) => issue(code, message, "error");
    if (!slide.id || ids.has(slide.id)) error("id", "У слайда отсутствует или повторяется идентификатор. Создайте отдельную копию.");
    ids.add(slide.id);
    try {
      const data = slide.data;
      const original = getOriginalLayout(slide.designLayout);
      if (original && slide.layout === "hero") {
        const edits = slide.data.templateValues ?? {};
        const problem = originalValuesError(slide.design, original.id, slide.data.quizCorrectIndex === undefined, edits);
        if (problem) error("original-layout", problem);
        const figure = !problem && originalFigureError(original.id, edits);
        if (figure) error("original-figure", figure);
        const missing = ORIGINAL_BINDINGS[original.id].keys.filter(key => key !== "title" &&
          !key.startsWith("img") && !Object.hasOwn(edits, key) &&
          !(original.id === "donut" && key === "n4" && edits.n7) &&
          !(original.id === "B43" && edits.series1 && /^n(?:[6-9]|1[01])$/.test(key)));
        if (missing.length) issue("original-example", "В макете " + original.id + " остались примеры. Проверьте поля " +
          missing.slice(0, 6).join(", ") + (missing.length > 6 ? "…" : "."));
        if (Object.entries(edits).some(([k,v]) => k.startsWith("img") && brokenImage(v)))
          error("image-format", "Замените повреждённую иллюстрацию в макете.");
      }
      if ((slide.layout === "hero" || slide.layout === "media") && brokenImage(slide.data.imageUrl)) {
        error("image-format", "Изображение повреждено или не соответствует формату. Замените его.");
      }
      if ("headline" in data && !["canvas", "sandbox", "media"].includes(slide.layout)) {
        if (blank(data.headline)) issue("title", "Добавьте заголовок с основной мыслью.");
        else if (data.headline?.trim() === "Новый слайд") issue("placeholder", "Замените «Новый слайд» своим заголовком.");
      }
      for (const warning of getSlideGuardrailWarnings(slide)) issue("density", warning);
      const checkQuestion = (text: string, options: string[], correct?: number | null) => {
        if (blank(text)) error("question", "Сформулируйте вопрос для зала.");
        if (options.length < 2 || options.some(blank)) error("options", "Заполните минимум два варианта ответа и уберите пустые.");
        else if (repeated(options)) error("duplicate-answer", "Два варианта ответа совпадают. Оставьте разные варианты.");
        if (correct !== null && (!Number.isInteger(correct) || correct! < 0 || correct! >= options.length)) error("correct", "Выберите верный ответ из списка.");
        if (options.some(s=>s.length>72)) issue("option-length", "Сократите длинные ответы, чтобы их можно было прочитать на телефоне.");
      };
      switch(slide.layout) {
        case "interactive": {
          const {interactiveType,interactiveId} = slide.data;
          const style = slide.data.style;
          if ((style?.background === "image" && !style.backgroundImageUrl) ||
              (style?.background === "video" && !style.backgroundVideoUrl)) {
            issue("missing-background", "Файл фона не выбран. В эфире появится цвет слайда.");
          }
          const questionKey = interactiveType + ":" + interactiveId;
          if (interactiveType !== "quiz-results" && questions.has(questionKey)) {
            issue("linked-question", "На нескольких слайдах один вопрос с общими ответами. Проверьте привязку.");
          }
          questions.add(questionKey);
          if (interactiveType === "quiz") {
            const q = deck.quizzes[interactiveId];
            if (!q) error("missing-quiz", "Привяжите квиз к слайду заново.");
            else {
              checkQuestion(q.question,q.options,q.correctIndex);
              if (!(q.durationSec>0 && Number.isFinite(q.durationSec))) error("timer","Задайте длительность раунда в секундах.");
            }
          } else if (interactiveType === "quiz-results") {
            const quizzes = Object.values(deck.quizzes);
            const hasTarget =
              interactiveId === ALL_QUIZ_GROUPS_ID
                ? quizzes.length > 0
                : quizzes.some((q) => getQuizGroupMeta(q).groupId === interactiveId);
            if (!hasTarget) {
              issue("missing-quiz-results", "Для слайда итогов пока нет вопросов выбранного квиза.");
            }
          } else {
            const q = deck.polls[interactiveId];
            if(!q) error("missing-poll", "Привяжите опрос к слайду заново.");
            else if (q.pollMode === "guess" || q.pollMode === "wheel" || q.pollMode === "scale") {
              const message = gameConfigError(q);
              if (message) error("invalid-game", message);
            } else if (q.pollMode === "wordcloud") {
              if (blank(q.question)) error("question", "Сформулируйте вопрос для зала.");
            } else checkQuestion(q.question,q.options,null);
          }
          break;
        }
        case "hero": {
          const h=slide.data;
          if(h.quizCorrectIndex!==undefined) checkQuestion(h.headline,h.highlights.map((v,i)=>v.replace(new RegExp("^"+(i+1)+"[.] +"),"")),h.quizCorrectIndex);
          else if (h.highlights.some(blank)) issue("empty-item","Уберите пустой тезис или добавьте текст.");
          if(slide.designLayout==="tiles" && h.imageUrl) issue("tiles-art","Для слайда с изображением выберите список или перенесите изображение на отдельный слайд.");
          break;
        }
        case "media":
          if(blank(slide.data.imageUrl)) error("image", "Добавьте изображение или выберите другой тип слайда.");
          break;
        case "anchor":
          if(blank(slide.data.bigValue)) error("value","Укажите ключевое значение.");
          else if (blank(slide.data.subtext) && /\d/.test(slide.data.bigValue)) issue("context", "Проверьте, понятны ли период и база сравнения для этой цифры.");
          break;
        case "bento":
          if(!slide.data.items.length || slide.data.items.some(i=>blank(i.title)&&blank(i.value)&&blank(i.detail))) error("empty-card","Заполните пустые карточки.");
          if(slide.data.items.some(i=>i.title.length>80)) issue("card-length","Сократите заголовок карточки или перенесите детали в заметки.");
          break;
        case "chart": {
          const {points,unit,chartType} = slide.data;
          if(points.length<2) issue("points","Для сравнения нужны хотя бы две точки. Для одной лучше подойдёт ключевая цифра.");
          if(points.some(p=>blank(p.label))) error("labels","Подпишите каждую точку графика.");
          else if(repeated(points.map(p=>p.label))) issue("duplicates","Проверьте одинаковые подписи на графике.");
          if(points.some(p=>!Number.isFinite(p.value) || (p.secondaryValue!==undefined && !Number.isFinite(p.secondaryValue)))) error("number","Проверьте числовые значения на графике.");
          if(chartType==="donut" && (points.some(p=>p.value<0)||points.every(p=>p.value===0))) error("fractions","Для кольцевой диаграммы нужны неотрицательные значения с суммой больше нуля.");
          if(chartType==="donut" && unit?.trim()==="%" && Math.abs(points.reduce((sum,p)=>sum+p.value,0)-100)>1e-9) error("total","Сумма долей отличается от 100%. Проверьте, все ли категории учтены.");
          break;
        }
        case "gallery":
          if(!slide.data.items.length || slide.data.items.some(i=>blank(i.url))) error("gallery","Добавьте недостающие изображения в галерею.");
          break;
        case "sandbox": {
          const d=slide.data;
          if(blank(d.mode==="html"?d.htmlCode:d.mode==="embed"?d.embedUrl:d.mediaUrl)) error("embed","Добавьте содержимое для демонстрации.");
          else if(d.mode!=="image") issue("offline","Проверьте статичный кадр при экспорте. Интерактивность и видео требуют отдельной проверки.");
          break;
        }
      }
    } catch {
      error("structure","Данные слайда неполные. Проверьте поля и тип слайда перед показом.");
    }
  }
  return issues;
}

// Authors may save incomplete drafts. Exporting or going live must never turn
// inconsistent figures into a plausible-looking chart.
export function blockingFigureIssue(deck: PublicPresentationConfig): string | undefined {
  const problem = checkPresentation(deck).find(i => i.severity === "error" &&
    ["original-figure", "original-layout", "fractions", "total", "number"].includes(i.code));
  if (!problem) return;
  const index = deck.slides.findIndex(slide => slide.id === problem.slideId);
  return "Слайд " + (index + 1) + ". " + problem.message;
}
