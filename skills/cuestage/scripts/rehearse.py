#!/usr/bin/env python3
"""Offline rehearsal report for CoreStudio Local 1. Reads one file, writes only to stdout."""

import argparse
import base64
from functools import lru_cache
import json
import math
import re
from pathlib import Path

THEMES = set("""aurora-gold obsidian-amber graphite-electric midnight-rose deep-forest
royal-violet carbon-crimson ocean-teal daylight-emerald sand-ink ice-cobalt blush-plum""".split())
BASE = "id kind title notes comment"
REQUIRED = {
    "metric": "value caption", "story": "body items", "image": "caption crop",
    "chart": "unit caption format points", "question": "choices correct", "quiz-results": "",
}
REFERENCES = Path(__file__).resolve().parent.parent / "references"
COMMON = {"auto", "cover", "poster", "section", "statement", "tiles", "list"}
SHARES = {"B40": ("n7", "n8", "n9", "n10"), "J24": ("n6", "n9", "n12"), "donut": ("n7", "n9", "n11")}
SERIES = {"B43": (4, 7), "line": (2, 6)}
OPTIONAL = {"story": "cards image templateValues", "image": "image",
            "question": "quizGroup", "quiz-results": "quizGroup caption"}
ALL_GROUPS = "__all__"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def keys(obj, required, optional=""):
    require(isinstance(obj, dict), "ожидался объект")
    missing = set(required.split()) - obj.keys()
    extra = obj.keys() - set((required + " " + optional).split())
    require(not missing, "нет полей " + ", ".join(sorted(missing)))
    require(not extra, "лишние поля " + ", ".join(sorted(extra)))


@lru_cache(maxsize=1)
def bindings():
    return json.loads((REFERENCES / "original-bindings.json").read_text(encoding="utf-8"))


def pack(layout):
    if re.fullmatch(r"J\d{2}", layout):
        return "juicy"
    if re.fullmatch(r"B\d{2}", layout):
        return "brand"
    return "bets"


def advise(query, layout, design):
    catalog = bindings()
    guide = (REFERENCES / "original-layouts.md").read_text(encoding="utf-8")
    found = False
    for line in guide.splitlines():
        if not line.startswith("| `"):
            continue
        label, purpose, count, fields, limits = (cell.strip() for cell in line.strip("|").split("|"))
        code = label.split("`")[1]
        if layout and code != layout or design and pack(code) != design:
            continue
        if query and not all(word in line.casefold() for word in query.casefold().split()):
            continue
        info = catalog.get(code)
        require(info is not None, f"в справочнике нет полей {code}")
        found = True
        print(f"{label} · {pack(code)} · элементов {count} · раскрытий {info['steps']}")
        print(purpose, limits)
        print("Подготовь —", fields)
        if layout:
            print("Поля templateValues —", ", ".join(k for k in info["keys"] if k != "title") or "нет")
            if code in SHARES:
                print("Доли с суммой 100% —", ", ".join(SHARES[code]))
                if code == "donut":
                    print("Центр n4 повторяет n7. Можно опустить n4.")
            if code in SERIES:
                rows, size = SERIES[code]
                print(f"Передай вместе {rows} ряда по {size} чисел через пробел, десятичный разделитель — точка.")
    require(found, "нет совпадений, проверь ID, стиль или сократи запрос")


def check_image(value):
    match = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]{28,})", value)
    require(match, "проверь формат изображения")
    kind, data = match.groups()
    header = base64.b64decode(data, validate=True)[:12]
    require(header.startswith({"jpeg": b"\xff\xd8\xff", "png": b"\x89PNG\r\n\x1a\n", "webp": b"RIFF"}[kind])
            and (kind != "webp" or header[8:] == b"WEBP"), "изображение повреждено или не соответствует формату")


def check_layout(s, design, warnings):
    layout = s.get("designLayout", "auto")
    require(isinstance(layout, str), "designLayout должен быть строкой")
    if layout in COMMON:
        require("templateValues" not in s, "templateValues допустимы только для оригинала из каталога")
        return None
    spec = bindings().get(layout)
    require(spec is not None, "неизвестный макет")
    require(design == pack(layout), f"для {layout} нужен design {pack(layout)}")
    require(s["kind"] == "story", f"для {layout} нужен kind story")
    fields = s.get("templateValues", {})
    require(isinstance(fields, dict), "templateValues должен быть объектом")
    for key, value in fields.items():
        require(key != "title" and key in spec["keys"], f"{layout} — недопустимое поле {key}")
        require(isinstance(value, str), f"{key} должен быть строкой")
        if key.startswith("img"):
            require(len(value) <= 12_000_000, f"{key} — изображение слишком большое")
            if value:
                check_image(value)
        else:
            require(not value.startswith("data:") and len(value.encode("utf-16-le")) <= 8000,
                    f"{key} — нужен текст до 4000 знаков")
    if layout in SHARES:
        keys = SHARES[layout]
        if any(k in fields for k in keys) or layout == "donut" and "n4" in fields:
            def percent(key):
                value = fields.get(key, "").strip()
                match = re.fullmatch(r"\+?([0-9]+(?:[.,][0-9]+)?)\s*%?", value)
                require(match and float(match[1].replace(",", ".")) <= 100, f"{layout} — укажи {key} от 0 до 100%")
                return float(match[1].replace(",", "."))
            require(abs(sum(map(percent, keys)) - 100) <= 1e-9, f"{layout} — сумма долей должна быть 100%")
            if layout == "donut" and "n4" in fields:
                require(percent("n4") == percent("n7"), "donut — центр n4 должен совпадать с n7")
    if layout in SERIES and any(k.startswith("series") for k in fields):
        rows, size = SERIES[layout]
        for i in range(1, rows + 1):
            key = f"series{i}"
            values = fields.get(key, "").split()
            require(len(values) == size and all(re.fullmatch(r"[+-]?[0-9]+(?:\.[0-9]+)?", v) and math.isfinite(float(v))
                                                for v in values),
                    f"{layout} — для {key} нужны {size} чисел через пробел, дробная часть через точку")
    if not any(v.strip() for v in fields.values()) and any(k.startswith(("n", "t")) and k != "title" for k in spec["keys"]):
        warnings.append(f"{layout} — сверь незаполненные поля и замени демонстрационные данные до показа")
    return spec["steps"]


def check_slide(s, seen, warnings, design):
    require(isinstance(s, dict), "ожидался слайд")
    kind = s.get("kind")
    require(isinstance(kind, str) and kind in REQUIRED, "неизвестный kind")
    keys(s, BASE + " " + REQUIRED[kind], OPTIONAL.get(kind, "")+" designLayout")
    steps = check_layout(s, design, warnings)
    for key in s.keys() - {"points", "items", "choices", "templateValues", "correct", "crop", "cards"}:
        require(isinstance(s[key], str), key + " должен быть строкой")
    for key in s.keys() & {"crop", "cards"}:
        require(type(s[key]) is bool, key + " должен быть логическим")
    require(re.fullmatch(r"[a-zA-Z0-9_-]+", s["id"]), "недопустимый id")
    require(s["id"] not in seen, "повтор id")
    seen.add(s["id"])
    require(kind == "quiz-results" or s["title"].strip(), "пустой заголовок")
    if len(s["title"]) > 68:
        warnings.append("проверь перенос заголовка")
    if "image" in s:
        check_image(s["image"])
    if kind == "image":
        require("image" in s, "для показа нужно изображение")
    if kind == "metric":
        require(s["value"].strip(), "нет значения метрики")
    if kind == "story" or kind == "question":
        story = kind == "story"
        values = s["items" if story else "choices"]
        low, high = (0, 5) if story else (2, 4)
        require(isinstance(values, list) and low <= len(values) <= high and
                all(isinstance(v, str) and v.strip() for v in values), "проверь список пунктов или ответов")
        if story:
            if len(s["body"]) > 200:
                warnings.append("проверь плотность текста")
            if steps is not None:
                if values or s["body"].strip():
                    warnings.append("для оригинала сверь body и items с полями макета в предпросмотре")
                return steps
            return len(values)
        answer = s["correct"]
        require(answer is None or (type(answer) is int and 0 <= answer < len(values)), "ошибка индекса ответа")
        require(len({v.strip().casefold() for v in values}) == len(values), "повтор ответа")
        return int(answer is not None)
    if kind == "chart":
        require(s["format"] in ("bar", "line"), "неизвестный тип графика")
        require(isinstance(s["points"], list) and 2 <= len(s["points"]) <= 8, "нужно от 2 до 8 точек")
        for point in s["points"]:
            keys(point, "label value")
            require(isinstance(point["label"], str) and point["label"].strip(), "нет подписи точки")
            v = point["value"]
            require(type(v) in (int, float) and math.isfinite(v) and v >= 0, "некорректная точка графика")
    return 0


def quiz_group(slide):
    title = slide.get("quizGroup", "").strip()
    # Named series are case sensitive. Only the default group has aliases.
    return "" if title.lower() in ("квиз", "викторина") else title


def check_quiz_groups(slides):
    groups = {quiz_group(s) for s in slides if s["kind"] == "question" and s["correct"] is not None}
    for i, slide in enumerate(slides, 1):
        group = quiz_group(slide)
        if slide["kind"] == "question" and slide["correct"] is not None:
            require(group != ALL_GROUPS, f"слайд {i} — общий рейтинг __all__ доступен только на слайде итогов")
        if slide["kind"] == "quiz-results":
            require(groups if group == ALL_GROUPS else group in groups,
                    f"слайд {i} — нет вопросов выбранного квиза")


def report(project, wpm):
    keys(project, "format title theme slides", "design")
    if "design" in project:
        require(project["design"] in ("juicy","brand","bets"), "неизвестный стиль")
    require(project["format"] == "cuestage-local-1", "нужен CoreStudio Local 1")
    require(isinstance(project["title"], str), "проверь название проекта")
    require(isinstance(project["theme"], str) and project["theme"] in THEMES, "неизвестная тема Local 1")
    slides = project["slides"]
    require(isinstance(slides, list) and 1 <= len(slides) <= 80, "нужно от 1 до 80 слайдов")
    seen, words, clicks = set(), 0, len(slides)-1
    for i, slide in enumerate(slides, 1):
        warnings = []
        try:
            steps = check_slide(slide, seen, warnings, project.get("design"))
        except ValueError as exc:
            raise ValueError(f"слайд {i} — {exc}") from exc
        notes = re.sub(r"\[[^\]\n]*\]", "", slide["notes"])
        count = len(re.findall(r"\w+(?:[.,’-]\w+)*", notes))
        words += count
        clicks += steps
        title = slide["title"] or "Итоги квиза"
        print(f"{i}. {title}  ·  слов {count}  ·  раскрытий {steps}")
        for warning in warnings:
            print("   !", warning)
    check_quiz_groups(slides)
    print(f"Слов в заметках — {words}. Переходов и раскрытий — {clicks}.")
    if wpm and words:
        seconds = round(words * 60 / wpm)
        print(f"По заметкам при {wpm} слов/мин ≈ {seconds//60}:{seconds%60:02}. Без пауз, кликов и демо.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("file", type=Path, nargs="?")
    mode.add_argument("--layout", help="точный ID оригинала и его поля")
    mode.add_argument("--find", help="поиск в локальном указателе по словам")
    parser.add_argument("--pack", choices=["juicy", "brand", "bets"], help="стиль при поиске")
    parser.add_argument("--wpm", type=int, help="темп речи в словах в минуту")
    args = parser.parse_args()
    try:
        if args.file is None:
            require(args.wpm is None, "--wpm нужен только для репетиции файла")
            require((args.layout or args.find or "").strip(), "пустой запрос макета")
            advise(args.find, args.layout, args.pack)
            raise SystemExit(0)
        require(args.pack is None, "--pack нужен только для поиска")
        require(args.wpm is None or args.wpm > 0, "темп должен быть положительным")
        require(args.file.stat().st_size <= 100 * 1024 * 1024, "файл больше 100 МиБ")
        report(json.loads(args.file.read_text(encoding="utf-8")), args.wpm)
    except (OSError, ValueError, OverflowError, RecursionError) as error:
        parser.error(str(error))
