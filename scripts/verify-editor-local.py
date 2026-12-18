"""Exercise the local editor in a temporary Chromium profile without running a server."""
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1/offline.html"
PROJECT = {
    "format": "cuestage-local-1", "title": "Draft", "theme": "royal-violet",
    "slides": [{"kind": "image", "id": "project", "title": "Slide", "caption": "",
                "notes": "", "comment": "", "crop": False}],
}


def upload(project):
    return {"name": "test.cue.json", "mimeType": "application/json",
            "buffer": json.dumps(project).encode()}


def verify(context):
    first = context.new_page()
    first.goto(BASE + "?import=1")
    chooser = first.locator("input[type=file]")
    bad = dict(PROJECT["slides"][0], image="data:image/png;base64,AA==")
    chooser.set_input_files(upload(dict(PROJECT, slides=[bad])))
    expect(first.get_by_role("alert")).to_contain_text("Слайд 1")
    chooser.set_input_files(upload(PROJECT))
    expect(first.locator(".le-name")).to_have_value("Draft")
    original = first.url
    second = context.new_page()
    second.goto(original)
    expect(second.locator(".le-name")).to_have_value("Draft")

    first.get_by_text("Агент", exact=True).first.click()
    with first.expect_file_chooser() as dialog:
        first.get_by_text("Сравнить с ответом агента").click()
    incoming = dict(PROJECT, title="Changed", slides=[dict(PROJECT["slides"][0], title="Other")])
    dialog.value.set_files(upload(incoming))
    boxes = first.locator(".le-changes input")
    expect(boxes).to_have_count(2)
    boxes.last.check()
    expect(boxes.first).not_to_be_checked()
    first.get_by_text("Принять выбранные (1)").click()
    expect(first.locator(".le-name")).to_have_value("Draft")
    expect(first.locator(".le-panel textarea").first).to_have_value("Other")
    expect(first.locator(".le-status")).to_have_text("Сохранено локально")

    second.locator(".le-name").fill("Fork")
    expect(second.locator("button[role=alert]")).to_contain_text("отдельной копии")
    fork = second.url
    assert fork != original
    second.locator(".le-name").press("End")
    second.locator(".le-name").press_sequentially("++")
    expect(second.locator(".le-status")).to_have_text("Сохранено локально")
    second.reload()
    assert second.url == fork
    expect(second.locator(".le-name")).to_have_value("Fork++")
    expect(second.locator(".le-panel textarea").first).to_have_value("Slide")
    first.reload()
    expect(first.locator(".le-panel textarea").first).to_have_value("Other")

    # Hold a valid PNG until after the next edit, then try to replace it with a broken one.
    first.evaluate("""() => {
        const read = FileReader.prototype.readAsDataURL;
        FileReader.prototype.readAsDataURL = function(file) {
            window.finishRead = () => read.call(this, file);
            FileReader.prototype.readAsDataURL = read;
        };
    }""")
    image = first.locator(".le-upload input")
    png = bytes(first.evaluate("""() => Array.from(atob(document.createElement("canvas")
        .toDataURL().split(",")[1]), c => c.charCodeAt(0))"""))
    image.set_input_files({"name": "ok.png", "mimeType": "image/png", "buffer": png})
    title = first.locator(".le-panel textarea").first
    title.fill("Keep me")
    first.evaluate("finishRead()")
    expect(first.get_by_text("Заменить изображение")).to_be_visible()
    expect(title).to_have_value("Keep me")
    image.set_input_files({"name": "bad.png", "mimeType": "image/png", "buffer": b"broken"})
    expect(first.get_by_role("alert")).to_contain_text("Слайд 1")
    first.reload()
    expect(first.get_by_text("Заменить изображение")).to_be_visible()
    expect(title).to_have_value("Keep me")


def check_draft_chart(context):
    page = context.new_page()
    page.goto(BASE + "?import=1")
    choose = page.locator("input[type=file]")
    story = {"id": "one", "kind": "story", "title": "Результат", "notes": "", "comment": "",
             "items": [], "body": "", "designLayout": "B52",
             "templateValues": {"img1": "data:image/png;base64,AAAA"}}
    project = dict(PROJECT, title="График", design="brand", slides=[story])
    choose.set_input_files(upload(project))
    expect(page.get_by_role("alert")).to_contain_text("Слайд 1")
    story.update(designLayout="B43", templateValues={})
    choose.set_input_files(upload(project))
    series = page.get_by_label("Ряд 1 · 7 чисел через пробел", exact=True)
    series.fill("1 2 3 4 5 6 7")
    expect(page.locator(".le-status")).to_have_text("Сохранено локально")
    page.reload()
    expect(series).to_have_value("1 2 3 4 5 6 7")
    expect(page.locator(".op-field [role=alert]")).to_have_count(3)
    for n in range(2, 5):
        page.get_by_label(f"Ряд {n} · 7 чисел через пробел", exact=True).fill("1 2 3 4 5 6 7")
    expect(page.locator(".op-field [role=alert]")).to_have_count(0)
    expect(page.locator(".le-status")).to_have_text("Сохранено локально")
    page.reload()
    expect(series).to_have_value("1 2 3 4 5 6 7")
    expect(page.locator(".op-field [role=alert]")).to_have_count(0)
    page.close()


with TemporaryDirectory() as temp, sync_playwright() as driver:
    bundle = Path(temp) / "offline.js"
    run([ROOT / "node_modules/.bin/esbuild", "apps/web/src/offline.tsx", "--bundle", "--jsx=automatic",
         "--loader:.css=empty", "--outfile=" + str(bundle)], cwd=ROOT, check=True)
    executable = os.getenv("CUESTAGE_EXPORT_BROWSER")
    channel = None if executable or Path(driver.chromium.executable_path).exists() else "chrome"
    browser = driver.chromium.launch(executable_path=executable, channel=channel)
    ctx = browser.new_context()
    ctx.set_default_timeout(5000)

    def respond(route):
        url = route.request.url.split("?")[0]
        if url == BASE:
            route.fulfill(content_type="text/html", body='<div id="root"></div><script src="/offline.js"></script>')
        elif url == "http://127.0.0.1/offline.js":
            route.fulfill(content_type="application/javascript", path=bundle)
        else:
            route.fulfill(status=404, body="")

    ctx.route("**/*", respond)
    verify(ctx)
    check_draft_chart(ctx)
    browser.close()
    print("LOCAL_EDITOR_OK")
