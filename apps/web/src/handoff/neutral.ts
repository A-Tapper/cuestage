import { originalFigureError } from "@annual/shared";
import layouts from "./neutral-layouts.json";

type Field = {key: string; type: "image" | "text" | "number"; value: string; label: string; hidden?: boolean};

// Public layout grid. Coordinates and radii are in 8 px units.
// Each record starts with kind, x, y, width, height, palette index, reveal step.
// Field references index ORIGINAL_BINDINGS[id].keys, including empty fields.
// 0 panel: radius, optional bar field + direction. 1 copy: type size (4 px),
// weight, alignment, then pairs of field and tone. 2 picture: field, radius.
// 3 ring: field indices. 4 series. 5 ribbon: field, ink. 7 marker.
const recipes: Record<string, number[][]> = layouts;
const colors = ["#fff", "#f5f6fc", "#e8e9fb", "#b5b6fa", "#6546da", "#302064", "#171633",
  "#ffdf64", "#626083", "#8bedd6", "#ff977d"];
const samples = ["illus/hunter", "illus/prep", "3d/sim-infinity", "illus/day", "illus/skill",
  "illus/portrait", "illus/inbox", "illus/guides", "pattern", "logo-yellow", "logo-violet"];
function pictureUrl(value: string, tone: number) {
  return /^(data:image\/(png|jpeg|webp);base64,|\/uploads\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$)/i.test(value)
    ? value : "/brand/" + samples[tone] + ".svg";
}

export function neutralPictures(id: string, keys: readonly string[], edits?: Record<string, string>) {
  const pictures: string[] = [];
  for (const row of recipes[id] ?? []) {
    if (row[0] !== 2) continue;
    const value = edits?.[keys[row[7]]];
    if (value !== "") pictures.push(pictureUrl(value ?? "", row[5]));
  }
  return pictures;
}
const px = (v: number) => v * 8 + "px";
const numberOf = (s: string) => {
  const n = Number(s.replace(/[−–]/g, "-").replace(",", ".").replace(/[^0-9.+-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function ring(el: HTMLElement, values: number[], palette: number[]) {
  let start = 0;
  const sectors = values.map((v,i) => {
    const from = start;
    start += v;
    return colors[palette[i]] + " " + from + "% " + start + "%";
  });
  el.style.background = "conic-gradient(" + sectors.join(",") + ")";
  el.classList.add("hn-ring");
}

function series(el: HTMLElement, slots: Field[]) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 1000 500");
  svg.setAttribute("preserveAspectRatio", "none");
  const rows = slots.filter(s => s.key.startsWith("series"));
  const series = rows.map(row => row.value.trim().split(/\s+/).map(Number));
  if (series.some(row => row.length !== (rows.length === 4 ? 7 : 6) || !row.every(Number.isFinite))) return;
  const high = Math.max(1,...series.flat()), low = Math.min(0,...series.flat());
  series.forEach((values,i) => {
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("points",values.map((v,x) =>
      (42 + 910*x/(values.length-1)) + "," + (452 - 416*(v-low)/(high-low))).join(" "));
    line.setAttribute("fill","none");
    line.setAttribute("stroke",colors[[4,3,6,7][i]]);
    line.setAttribute("stroke-width","5");
    svg.append(line);
  });
  el.classList.add("hn-chart");
  el.append(svg);
}

// Move each label with its bar. Recompute from edited values in a fresh grid
// so stepping and switching layouts don't carry dimensions across slides.
function plots(rows: number[][], values: number[], id: string) {
  const stacked = id === "B41";
  const bars = rows.filter(r => r[0] === 0 && r.length >= 10);
  const deviations = id === "B42" ? bars.filter(b=>b[9]===0).map(b=>values[b[8]]) : [];
  const min = Math.min(0, ...deviations);
  const max = Math.max(0, ...deviations);
  const totals = new Map<number,number>();
  const offsets = new Map<number,number>();
  for (const r of bars) totals.set(r[1], (totals.get(r[1]) || 0) + values[r[8]]);
  for (const bar of bars) {
    const [,x,y,w,h,,,,field,mode] = bar;
    if (mode === 3) continue;
    const label = rows.find(r => r[0]===1 && r[10]===field);
    if (!label) continue;
    if (min < 0 && mode === 0) {
      // Fit the signed range inside the existing plot and leave room below for labels.
      const scale = (h + 8) / (max - min);
      const zero = y + 8 + min * scale;
      const n = values[field];
      bar[4] = Math.abs(n) * scale;
      bar[2] = zero - Math.max(0, n) * scale;
      label[2] = n < 0 ? zero + bar[4] + 1 : bar[2] - label[4] - 1;
      continue;
    }
    const peak = stacked ? Math.max(...totals.values()) :
      Math.max(...bars.filter(b=>b[9]===mode).map(b=>values[b[8]]));
    const ratio = values[field] / (peak || 1);
    if (mode) {
      bar[3] = mode === 2 ? 42 + (w-42)*ratio : w*ratio;
      label[1] = x + bar[3] + (mode === 2 ? -14 : 2);
    } else {
      bar[4] = h*ratio;
      bar[2] = y - bar[4] - (offsets.get(x) || 0);
      if (stacked) {
        offsets.set(x, y-bar[2]);
        label[2] = bar[2];
        label[4] = bar[4];
      } else label[2] = bar[2] - label[4] - 1;
    }
  }
}

export function renderNeutral(root: HTMLElement, id: string, slots: Field[], step: number) {
  if (!Object.hasOwn(recipes,id)) return;
  const rows = recipes[id].map(r => [...r]);
  if (id === "donut") slots = slots.map(s=>s.key === "n4" ? {...s,value:slots[6].value} : s);
  const values = slots.map(s=>id === "B42" ? numberOf(s.value) : Math.abs(numberOf(s.value)));
  plots(rows, values, id);
  const valid = !originalFigureError(id, Object.fromEntries(slots.map(s=>[s.key,s.value])));
  let palette = [4,7,3,6];
  const circle = rows.find(r=>r[0]===3);
  if (circle && circle.slice(7).some(i=>slots[i].value !== examples[id]?.[i])) {
    palette = id === "B40" ? [7,4,3,2] : id === "J24" ? [6,4,3] : [4,7,3];
    if (id === "B40" && valid) {
      let offset = 0;
      for (const field of circle.slice(7)) {
        const label = rows.find(r=>r[0]===1 && r[10]===field);
        const angle = (offset + values[field] / 2) * Math.PI / 50;
        if (label) {
          if (values[field] < 7) {
            const legend = rows.find(r=>r[0]===1 && r[10]===field+4);
            if (legend) {
              label[1] = legend[1] + legend[3];
              label[2] = legend[2];
              label[11] = 6;
            }
          } else {
            label[1] = circle[1] + circle[3]*(.5+.39*Math.sin(angle)) - label[3]/2;
            label[2] = circle[2] + circle[4]*(.5-.39*Math.cos(angle)) - label[4]/2;
          }
        }
        offset += values[field];
      }
    }
  }
  const stage = document.createElement("div");
  stage.className = "hn-stage";
  const text: HTMLElement[] = [];
  for (const [kind,x,y,w,h,tone,reveal,...p] of rows) {
    if (reveal > step) continue;
    const el = document.createElement("div");
    Object.assign(el.style, {left:px(x), top:px(y), width:px(w), height:px(kind === 0 && p.length >= 3 ? h : h || .25)});
    stage.append(el);
    if (reveal) el.dataset.step = String(reveal);
    if (kind === 0) {
      el.style.backgroundColor = colors[tone];
      el.style.borderRadius = px(p[0]);
      if (p[2] === 3) {
        const fill = document.createElement("div");
        fill.style.cssText = "height:100%;border-radius:inherit;background:" + colors[4];
        fill.style.width = Math.min(100,values[p[1]]) + "%";
        el.append(fill);
      }
    } else if (kind === 1) {
      const [size, bold, align] = p;
      const copy = document.createElement("div");
      copy.className = "hn-type";
      copy.style.fontWeight = bold ? "750" : size >= 10 ? "600" : "450";
      copy.style.fontSize = size*4+"px";
      copy.style.textAlign = ["left","center","right"][align];
      for (let i = 3; i < p.length; i += 2) {
        const field = slots[p[i]];
        if (!field?.value) continue;
        const run = document.createElement("span");
        run.style.color = colors[p[i+1]];
        if (copy.childElementCount) copy.append(id==="J05" && field.type==="number" ? "–" : " ");
        run.dataset.field = field.key;
        run.textContent = field.value;
        copy.append(run);
      }
      el.append(copy);
      text.push(copy);
    } else if (kind === 2) {
      const field = slots[p[0]];
      if (!field || field.hidden) continue;
      const img = document.createElement("img");
      img.alt = "";
      img.dataset.field = field.key;
      img.src = pictureUrl(field.value, tone);
      img.style.borderRadius = px(p[1]);
      if (tone===8 && !field.value) img.style.objectFit="cover";
      if (!field.value && h > w*1.65 && tone<8 && ["cover-split","phone-callouts","phones-3"].includes(id)) {
        el.className = "hn-device";
      }
      el.append(img);
    } else if (kind === 3 && valid) ring(el,p.map(i=>values[i]),palette);
    else if (kind === 4) series(el,slots);
    else if (kind === 5) {
      const phrase = slots[p[0]]?.value;
      if (!phrase) continue;
      el.className = "hn-ribbon";
      el.dataset.field = slots[p[0]].key;
      el.style.background = colors[tone];
      el.style.color = colors[p[1]];
      el.textContent = (phrase + "   ✦   ").repeat(Math.ceil(110/phrase.length));
    } else if (kind === 7) {
      el.className = id === "B38" ? "hn-pyramid" : "hn-mark";
    }
  }
  root.append(stage);
  // Batch measurements so the whole grid only needs one reflow per pass.
  for (let i=0;i<10;i++) {
    const changes: [HTMLElement,number][] = [];
    for (const node of text) {
      const box = node.parentElement!;
      const ratio = Math.min(box.clientHeight / node.offsetHeight, box.clientWidth / node.scrollWidth);
      const font = parseFloat(node.style.fontSize);
      if (ratio < .99 && font > 10) changes.push([node,Math.max(10, font*Math.max(.7,ratio-.03))]);
    }
    if (!changes.length) break;
    for (const [el,font] of changes) el.style.fontSize=font+"px";
  }
}

// Illustrative, editable copy for the independent sample deck.
const topics: Record<string,string> = {
  J01:"Читаем|вместе", J02:"Книжный|клуб", J03:"Как пройдёт|встреча", J04:"Выбираем|книгу",
  J05:"Сколько страниц читаем|за вечер", J06:"Интрига", J07:"Диалог", J08:"Что такое|пролог",
  J09:"«У каждой книги|свой голос»", J10:"Четыре роли|в клубе", J11:"Как выбрать|историю",
  J12:"За что мы любим|короткие рассказы", J13:"Вопросы|для беседы", J14:"Как вступить|в клуб",
  J15:"Два варианта|приглашения", J16:"Как подготовиться|к чтению", J17:"Что важно|в обсуждении",
  J18:"Знакомство|с ведущим", J19:"Материалы для чтения", J20:"Редактируем|аннотацию",
  J21:"Как изменились|правила клуба", J22:"Клуб|в цифрах", J23:"К нам приходят|новые читатели",
  J24:"Как мы|читаем", J25:"Итоги|за сезон", J26:"От выбора книги|до встречи", J27:"Учимся|читать вслух",
  J28:"Ваша|библиотека", J29:"Соберите|свою полку", J30:"Придумайте|финал", J31:"Какой жанр|выберем?",
  J32:"Результаты|выбора", J33:"Ведущий|клуба", J34:"Наши|герои", J35:"До встречи!",
  B01:"Книжный клуб\nна выходных", B02:"Открываем книжный клуб", B03:"Библиотека в кармане",
  B04:"О чём поговорим сегодня", B05:"Первая встреча", B06:"Как устроены чтения", B07:"Правила клуба",
  B08:"Где встретимся?", B09:"Чтение вслух", B10:"Как изменились|встречи",
  B11:"«Люблю книги, о которых хочется спорить»", B12:"Читатели возвращаются", B13:"Три шага|к новой|книге",
  B14:"Почему читаем вместе", B15:"Что почитать летом", B18:"Итоги сезона", B20:"Как выбрать рассказ",
  B23:"Как привлечь новых читателей", B24:"Клуб|в цифрах", B28:"О ведущем клуба", B29:"Как нас найти",
  B30:"Команда клуба", B32:"От заявки до первого чтения", B33:"История клуба", B34:"План на сезон",
  B37:"Отбор произведений", B38:"Что обсудить в первую очередь", B39:"Посещаемость|по месяцам",
  B40:"Где читают участники", B41:"Какие жанры выбирают чаще", B42:"Что читают в клубе",
  B43:"Посещаемость по жанрам", B44:"Календарь клуба", B45:"Книги по жанрам", B46:"Итоги года",
  B47:"Моя полка", B48:"Мобильная библиотека", B49:"Как найти книгу", B50:"Запись на встречу",
  B51:"Спасибо за участие!",
  "cover-split":"Год|с книгами", "cover-3d":"Открытая|библиотека", "cover-violet":"Итоги|сезона",
  "cover-scene":"Клуб|читателей", agenda:"Программа|вечера", "bets-section":"Наши|читатели",
  "bets-statement":"Нам нужно|больше места", "tiles-2-lists":"Что удалось|и что впереди",
  "tiles-3":"Что нас|объединяет", "tiles-4-icons":"Четыре проекта|клуба", bento:"План|на лето",
  "quote-tiles":"Что ждут|участники", "quote-big":"Вместе мы замечаем в книге то, что пропустили бы в одиночку.",
  "rows-summary":"Что узнали|от читателей", "grid-6-icons":"Возможности|клуба", "text-3d":"Новый|абонемент",
  "two-col-text":"Два формата|обсуждения", "pic-text":"Чтения|на природе", "before-after":"Как вырос|клуб",
  "vs-table":"Где проведём|встречу", "pros-cons":"Переезд|в новый зал", matrix:"Что сделаем|сначала",
  "metrics-6":"Клуб|в цифрах", "metric-hero":"Число участников|растёт", "big-number":"участников клуба",
  "metrics-3":"Что изменилось|за сезон", "plan-fact":"Как идём|к цели", "kr-table":"Наши|результаты",
  table:"Итоги|за полгода",bars:"Новые читатели|по месяцам",hbars:"Любимые жанры|читателей",
  line:"План и явка|по неделям",donut:"Как читают|участники",funnel:"От заявки|до встречи",
  timeline:"История|клуба",roadmap:"Планы|на год",steps:"Как провести|чтения",gantt:"Подготовка|к фестивалю",
  "next-steps":"О чём|договорились", "video-side":"Фрагмент|чтений", "video-wide":"Как прошёл|фестиваль",
  "phones-3":"От поиска|к чтению", "phone-callouts":"На экране|читателя","demo-tabs":"Два способа|выбрать книгу",
  browser:"Страница|книги", team:"Команда|клуба", org:"Кто за что|отвечает", conclusion:"Открываем|новый зал",
  qa:"Вопросы?", thanks:"До следующей встречи!",
};
const events = ["Знакомство", "Чтение", "Обсуждение", "Выбор книги", "Итоги", "Подготовка"];
const details = ["Расскажите, что читаете сейчас", "Выберите любимый отрывок", "Сравните впечатления",
  "Предложите книгу на следующий месяц", "Сохраните список идей", "Пригласите друзей"];
const genres = ["Роман","Поэзия","Драма","Эссе","Сказка","Рассказ"];
const months = ["Янв","Фев","Мар","Апр","Май","Июн","Июл","Авг","Сен","Окт","Ноя","Дек"];
const examples: Record<string,string[]> = {
  J01:["","Встреча клуба","","Одна книга, десятки разных впечатлений"],
  J02:["","","Новый сезон","","Выбираем рассказ для первой встречи"],
  J05:["","","","15","28","По ответам читателей клуба"],
  J06:["","Всё начинается с","вопроса","Глава","Кто герой?","Что он ищет?","Кому он верит?","Что на кону?","Как закончится история?"],
  J07:["","героев","Реплика","Глава","Какой финал ты бы выбрал?","Я оставил бы его открытым."],
  J10:["","","","","Ведущий","Предлагает тему","","Чтец","Читает вслух","","Критик","Задаёт вопросы","","Редактор","Собирает заметки"],
  J23:["","","","Каждый месяц в клубе появляются новые лица","В мае пришло больше всего гостей","Новички по месяцам"],
  J24:["","","","100","ответов","44","На бумаге","Любим листать страницы","33","На экране","Читаем в дороге","23","В наушниках","Слушаем по пути домой","Чаще всего выбираем бумажные книги"],
  J31:["","","","или","","","Поэзия","А","Проза","Б","Ваш выбор","Поэзия","Стихи и поэмы","Проза","Повести и рассказы"],
  J35:["","Возьмите с собой любимую книгу","","Дома","Перед встречей"],
  B01:["","","","Городская библиотека","Команда клуба","Сезон чтений"],
  B12:["","78","из ста участников пришли снова"],
  B24:["","","","Книги","28","Обсудили за сезон","Чтения","16","раз","Встречались в клубе","Гости","87","Пришли впервые","Планы","12","Книг на лето"],
  B38:["","Сначала определите главное, затем добавьте примеры.","Тема","Идеи","Детали","","О чём эта книга?","","Какие вопросы она задаёт?","","Какие детали запомнились?"],
  B40:["","Дома","В пути","В библиотеке","100","ответов","39","26","21","14","Дома","В пути","В клубе","На улице"],
  "quote-big":["","К","Читатель клуба","Из анкеты участника"],
  "metrics-3":["","","","12","Книг прочитали","146","Читателей собрали","+8","36","Встреч провели","В следующем сезоне попробуем новый формат"],
  "metrics-6":["","","","+11","38","Новых участников","+8","17","Обсуждений","+4","12","Прочитанных книг","62","Новых отзывов","28","Книг в списке","15","Приглашённых авторов"],
  "metric-hero":["","","","Читатели","Осень","54","Весна","92","Приглашения","153","Записи","105","Посещения","92","Отзывы","68"],
  "plan-fact":["","","","Запись","82","Посещение","78","из 100","Отзывы","56","из 100","Повторная запись","42","из 100","82%","плана по записи уже выполнено"],
  "big-number":["","","156"," человек","За сезон"],
  "phone-callouts":["","","","","Закладки","Цитаты","Поиск","Глава"],
  donut:["","","","44","бумага","Бумажная книга","44","Экран","33","Аудио","23"],
  funnel:["","","","Узнали","125","Записались","96","Пришли","75","Выбрали","64","Вернулись","38","Первое посещение","Из 96 записавшихся пришли 75 человек"],
  line:["","","","Явка","План","1","2","3","4","5","6","6 9 10 13 14 18","5 7 9 11 13 15"],
  qa:["","Что ещё обсудим сегодня?"],
  team:["","","","В","Ведущий","Открывает встречу","К","Куратор","Выбирает книги","Р","Редактор","Готовит материалы","Ч","Чтец","Читает вслух","Спасибо всем, кто помогает клубу!"],
};
export function neutralValue(id: string, key: string, label: string, index: number, fallbackTitle: string) {
  const title = (topics[id] || fallbackTitle).split("|");
  const n = Number(label.match(/\d+$/)?.[0] || 1) - 1;
  const preset = examples[id]?.[index];
  if (preset) return preset;
  if (key === "title") return title[0];
  if (id === "line" && key.startsWith("series")) return key === "series1" ? "5 6 4 7 8 6" : "2 3 5 4 6 8";
  if (key.startsWith("series")) return ["5 6 4 7 8 6 9","2 3 5 4 6 8 7","1 4 6 5 7 6 8","4 2 3 1 3 5 4"][Number(key.slice(6))-1] || "";
  if (label.startsWith("Продолжение")) return title[n+1] || "в клубе";
  if (label.startsWith("Номер")) return String(n+1);
  if (label.startsWith("Рубрика")) return "Книжный клуб";
  if (label.startsWith("Бегущая")) return "Встречи   ✦   Книги   ✦   Истории";
  if (label.startsWith("Время")) return "05:00";
  if (label.startsWith("Изменение")) return "+" + (n*3+7) + "%";
  if (key.startsWith("n")) {
    if (id==="J04" || id==="bets-section") return "01";
    if (id==="B41") return String(2 + (n*7)%11);
    if (id==="B43") return n<6 ? String(10-2*n) : "17";
    if (id==="J23" || id==="B39" || id==="bars") return String([12,19,16,25,31,40][n]);
    if (id==="hbars") return String([83,68,56,39,27,16][n]);
    return String(18 + n*13%77);
  }
  if (label.startsWith("Подпись графика")) return id==="J14" ? "PDF" : months[n];
  if (label.startsWith("Подпись заглушки")) return id==="J33" || id==="B28" ? "Портрет" : "Обложка книги";
  if (label.startsWith("Подпись")) return id==="J30" ? "минут" : "Клуб";
  if (label.startsWith("Адрес")) return "books.example";
  if (label.startsWith("Подзаголовок")) return label==="Подзаголовок" ? "Открытые чтения по субботам" : events[n%events.length];
  if (label.startsWith("Описание")) return details[n%details.length];
  if (label.startsWith("Пункт")) return events[n%events.length];
  if (label.startsWith("Заголовок таблицы")) return ["Жанр",...months][n] || "Итого";
  if (label.startsWith("Ячейка")) return n%5===0 ? genres[(n/5)%genres.length] : String(9+n*7%31);
  if (label.startsWith("Текст")) {
    if (id==="agenda") return [5,15,30,10][n%4] + " мин";
    if (id==="bars" || id==="B39" || id==="J23") return months[n];
    if (id==="B41" && n>=4) return months[n-4];
    return genres[n%genres.length];
  }
  return label;
}
