"""Check the standalone skill with temporary client homes. Use --packed after package:team."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "skills/cuestage"


def check(ok, issue):
    if not ok:
        raise AssertionError(issue)


def prepare(directory, packed):
    if not packed:
        shutil.copytree(SOURCE, directory / "cuestage")
        shutil.copyfile(ROOT / "scripts/install-skill.py", directory / "install.py")
        return
    for name in ("skill", "agent"):
        with zipfile.ZipFile(ROOT / "data" / f"cuestage-{name}.zip") as archive:
            for file in SOURCE.rglob("*"):
                if file.is_file() and "__pycache__" not in file.parts and not file.name.startswith("."):
                    check(archive.read("cuestage/" + file.relative_to(SOURCE).as_posix()) == file.read_bytes(),
                          f"{name} archive has stale {file.name}")
            if name == "skill":
                archive.extractall(directory)


def test(directory):
    home = directory / "home"

    def run(script, *args, error=None):
        result = subprocess.run([sys.executable, "-B", str(script), *args], cwd=directory,
                                env=dict(os.environ, HOME=str(home), USERPROFILE=str(home)),
                                capture_output=True, text=True, timeout=20)
        if error is None:
            check(result.returncode == 0, result.stderr)
        else:
            check(result.returncode != 0 and error in result.stderr and "Traceback" not in result.stderr, result.stderr)
        return result.stdout

    for client, folder in (("claude", ".claude"), ("codex", ".agents")):
        run("install.py", "--client", client)
        installed = home / folder / "skills/cuestage"
        script = installed / "scripts/rehearse.py"
        check("series4" in run(script, "--layout", "B43"), "missing fields")
        check("B43" in run(script, "--find", "траектории", "--pack", "brand"), "missing advice")
        run(script, "--layout", "J01", "--pack", "bets", error="нет совпадений")
        run("install.py", "--client", client, error="уже существует")

    refs = installed / "references"
    catalog = json.loads((refs / "original-bindings.json").read_text(encoding="utf-8"))
    guide = (refs / "original-layouts.md").read_text(encoding="utf-8")
    ids = re.findall(r"^\| `([^`]+)` · ", guide, re.M)
    check(len(catalog) == len(ids) == 138 and set(ids) == set(catalog), "layout coverage")
    project = directory / "sample.cue.json"

    def verify(pack, slides, error=None):
        doc = {"title": "Проверка", "theme": "aurora-gold", "format": "cuestage-local-1", "slides": slides}
        if pack:
            doc["design"] = pack
        data = json.dumps(doc)
        project.write_text(data, encoding="utf-8")
        out = run(script, str(project), "--wpm", "120", error=error)
        check(project.read_text(encoding="utf-8") == data, "rehearsal modified input")
        return out

    base = dict(id="demo", title="Пример", notes="Тест", comment="")
    story = dict(base, kind="story", body="", items=[])
    grouped = {"juicy": [], "brand": [], "bets": []}
    for code, spec in catalog.items():
        pack = {"B": "brand", "J": "juicy"}.get(code[0], "bets")
        fields = {key: "" for key in spec["keys"] if key != "title"}
        if code == "B40":
            fields.update(n7="40%", n8="30%", n9="20%", n10="10%")
        elif code == "J24":
            fields.update(n6="40%", n9="30%", n12="30%")
        elif code == "donut":
            fields.update(n4="40%", n7="40%", n9="30%", n11="30%")
        if code in ("B43", "line"):
            rows, size = (4, 7) if code == "B43" else (2, 6)
            for i in range(1, rows + 1):
                fields[f"series{i}"] = " ".join(["2.5"] * size)
        grouped[pack].append(dict(story, id=code, designLayout=code, templateValues=fields))
    for pack, slides in grouped.items():
        output = verify(pack, slides)
        total = sum(catalog[s["id"]]["steps"] for s in slides) + len(slides) - 1
        check(f"раскрытий — {total}." in output, "wrong count for " + pack)

    verify(None, [dict(story, items=["Первое"]),
                  dict(base, id="q", kind="question", choices=["Да", "Нет"], correct=0, designLayout="auto"),
                  dict(base, id="c", kind="chart", unit="%", caption="", format="line",
                       points=[{"label": "А", "value": 5}, {"label": "Б", "value": 6}])])
    question = dict(base, id="quiz", kind="question", choices=["Да", "Нет"], correct=0)
    results = dict(base, id="results", kind="quiz-results", title="")
    total = dict(results, id="total", quizGroup="__all__", caption="Общий рейтинг")
    named = dict(question, quizGroup=" Разминка ")
    verify(None, [named, dict(results, quizGroup="Разминка"), total])
    verify(None, [results, question])
    verify(None, [dict(question, quizGroup=" ВИКТОРИНА "), dict(results, quizGroup="квиз")])
    verify(None, [dict(question, quizGroup=""), results])
    verify(None, [named, dict(results, quizGroup="разминка")], "нет вопросов")
    verify(None, [dict(question, correct=None), total], "нет вопросов")
    verify(None, [dict(question, quizGroup="__all__")], "общий рейтинг")
    verify(None, [question, dict(results, caption=None)], "caption должен быть строкой")
    verify(None, [dict(question, quizGroup=1)], "quizGroup должен быть строкой")
    verify(None, [dict(story, quizGroup="A")], "лишние поля")
    verify("brand", [dict(story, designLayout="B40", templateValues={
        "n7":"40%", "n8":"30%", "n9":"20%", "n10":"20%"})], "сумма долей")
    first = grouped["juicy"][0]
    verify("bets", [first], "нужен design")
    verify("juicy", [dict(base, kind="metric", value="1", caption="", designLayout="J01")], "kind story")
    verify("juicy", [dict(story, designLayout="auto", templateValues={})], "только для оригинала")
    verify("juicy", [dict(story, designLayout="J99")], "неизвестный макет")
    for key, value, error in [("title", "X", "недопустимое поле"), ("extra", "X", "недопустимое поле"),
                              ("t1", 2, "строкой"), ("img5", "file.jpg", "формат изображения"),
                              ("t1", "a" * 4001, "до 4000")]:
        verify("juicy", [dict(first, templateValues={key: value})], error)
    for pack, code in [("brand", "B43"), ("bets", "line")]:
        slide = next(s for s in grouped[pack] if s["id"] == code)
        for data in ("1 2", "2,5 2 3 4 5 6", "1 2 3 4 5 inf", "1 2 3 4 5 6 7 8"):
            verify(pack, [dict(slide, templateValues={**slide["templateValues"], "series1": data})], "series1")
        verify(pack, [dict(slide, templateValues={})])
        verify(pack, [dict(slide, templateValues={"t2": ""})] if "t2" in slide["templateValues"] else
               [dict(slide, templateValues={"t1": ""})])
        verify(pack, [dict(slide, templateValues={"series1": ""})], "series1")
        signed = {k: v.replace("2.5", "+2.5") for k, v in slide["templateValues"].items() if k.startswith("series")}
        verify(pack, [dict(slide, templateValues=signed)])
        del signed["series2"]
        verify(pack, [dict(slide, templateValues=signed)], "series2")
    print("CoreStudio offline skill OK · 138 layouts · 2 client homes · rehearsal and validation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--packed", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as work:
        prepare(Path(work), args.packed)
        test(Path(work))
