#!/usr/bin/env python3
"""Offline rehearsal report for CueStage Local 1. Reads one file, writes only to stdout."""

import argparse
import base64
import json
import math
import re
from pathlib import Path

THEMES = set("""aurora-gold obsidian-amber graphite-electric midnight-rose deep-forest
royal-violet carbon-crimson ocean-teal daylight-emerald sand-ink ice-cobalt blush-plum""".split())
BASE = "id kind title notes comment"
REQUIRED = {
    "metric": "value caption", "story": "body items", "image": "caption crop",
    "chart": "unit caption format points", "question": "choices correct",
}
OPTIONAL = {"story": "cards image", "image": "image"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def keys(obj, required, optional=""):
    require(isinstance(obj, dict), "ожидался объект")
    missing = set(required.split()) - obj.keys()
    extra = obj.keys() - set((required + " " + optional).split())
    require(not missing, "нет полей " + ", ".join(sorted(missing)))
    require(not extra, "лишние поля " + ", ".join(sorted(extra)))


def check_slide(s, seen, warnings):
    require(isinstance(s, dict), "ожидался слайд")
    kind = s.get("kind")
    require(isinstance(kind, str) and kind in REQUIRED, "неизвестный kind")
    keys(s, BASE + " " + REQUIRED[kind], OPTIONAL.get(kind, "")+" designLayout")
    if "designLayout" in s:
        require(s["designLayout"] in ("auto","cover","poster","section","statement","tiles","list"), "неизвестный макет")
    for key in s.keys() - {"points", "items", "choices", "correct", "crop", "cards"}:
        require(isinstance(s[key], str), key + " должен быть строкой")
    for key in s.keys() & {"crop", "cards"}:
        require(type(s[key]) is bool, key + " должен быть логическим")
    require(re.fullmatch(r"[a-zA-Z0-9_-]+", s["id"]), "недопустимый id")
    require(s["id"] not in seen, "повтор id")
    seen.add(s["id"])
    require(s["title"].strip(), "пустой заголовок")
    if len(s["title"]) > 68:
        warnings.append("проверь перенос заголовка")
    if "image" in s:
        match = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]{28,})", s["image"])
        require(match, "проверь формат изображения")
        kind_image, data = match.groups()
        header = base64.b64decode(data[:16], validate=True)
        require(header.startswith({"jpeg": b"\xff\xd8\xff", "png": b"\x89PNG\r\n\x1a\n", "webp": b"RIFF"}[kind_image])
                and (kind_image != "webp" or header[8:] == b"WEBP"), "изображение повреждено или не соответствует формату")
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


def report(project, wpm):
    keys(project, "format title theme slides", "design")
    if "design" in project:
        require(project["design"] in ("juicy","brand","bets"), "неизвестный стиль")
    require(project["format"] == "cuestage-local-1", "нужен CueStage Local 1")
    require(isinstance(project["title"], str), "проверь название проекта")
    require(isinstance(project["theme"], str) and project["theme"] in THEMES, "неизвестная тема Local 1")
    slides = project["slides"]
    require(isinstance(slides, list) and 1 <= len(slides) <= 80, "нужно от 1 до 80 слайдов")
    seen, words, clicks = set(), 0, len(slides)-1
    for i, slide in enumerate(slides, 1):
        warnings = []
        try:
            steps = check_slide(slide, seen, warnings)
        except ValueError as exc:
            raise ValueError(f"слайд {i} — {exc}") from exc
        notes = re.sub(r"\[[^\]\n]*\]", "", slide["notes"])
        count = len(re.findall(r"\w+(?:[.,’-]\w+)*", notes))
        words += count
        clicks += steps
        print(f"{i}. {slide['title']}  ·  слов {count}  ·  раскрытий {steps}")
        for warning in warnings:
            print("   !", warning)
    print(f"Слов в заметках — {words}. Переходов и раскрытий — {clicks}.")
    if wpm and words:
        seconds = round(words * 60 / wpm)
        print(f"По заметкам при {wpm} слов/мин ≈ {seconds//60}:{seconds%60:02}. Без пауз, кликов и демо.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("--wpm", type=int, help="темп речи в словах в минуту")
    args = parser.parse_args()
    try:
        require(args.wpm is None or args.wpm > 0, "темп должен быть положительным")
        require(args.file.stat().st_size <= 100 * 1024 * 1024, "файл больше 100 МиБ")
        report(json.loads(args.file.read_text(encoding="utf-8")), args.wpm)
    except (OSError, ValueError, OverflowError, RecursionError) as error:
        parser.error(str(error))
