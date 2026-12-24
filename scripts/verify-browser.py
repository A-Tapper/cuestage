"""Run the team UI against a disposable server. Requires Python Playwright and a Chromium browser."""
import base64
import os
import io
import json
import re
import zipfile
from pathlib import Path
import secrets
import socket
from subprocess import Popen, run
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
# The page timeout does not cover expect, and one save or pull retry alone takes up to 4 s.
expect.set_options(timeout=15000)


def save_studio(page):
    # A short edit may already have been acknowledged by autosave.
    page.keyboard.press("Control+s")
    page.locator(".le-studio-actions").get_by_text("Сохранено", exact=True).wait_for()


def click(page, label):
    page.get_by_role("button", name=label, exact=True).first.click()


def check_art(page, container):
    page.locator(container).first.evaluate("""async el => {
        await document.fonts.ready
        const images = [...el.querySelectorAll('img')]
        if (!images.length) throw Error('No artwork in ' + el.className)
        await Promise.all(images.map(img => img.decode()))
        for (const frame of el.querySelectorAll('.ho-frame')) {
            const box = frame.getBoundingClientRect()
            if (!box.width) continue
            for (const phrase of frame.querySelectorAll('.ho-cover-copy .ho-phrase')) {
                const words = phrase.querySelectorAll('.ho-word')
                if (words[0].getBoundingClientRect().bottom <= words[1].getBoundingClientRect().top)
                    throw Error('Dangling preposition: ' + phrase.innerText)
            }
            for (const word of frame.querySelectorAll('.ho-word, .ho-item-copy, .ho-value')) {
                const r = word.getBoundingClientRect()
                if (r.left < box.left - 1 || r.top < box.top - 1 || r.right > box.right + 1 || r.bottom > box.bottom + 1)
                    throw Error('Clipped in ' + el.className + ': ' + word.innerText)
            }
        }
    }""")


def onboard(page):
    click(page, "Посмотреть, как соберутся 6 слайдов")
    page.locator(".cw-strip button").nth(5).wait_for()
    click(page, "Дальше: стили и команда")
    for i, style in enumerate(("juicy", "brand", "bets")):
        page.locator(".cw-designs button").nth(i).click()
        page.locator(".cw-stage .ho-" + style + " .ho-cover").wait_for()
        check_art(page, ".cw-board")
        assert page.locator(".cw-strip .ho-" + style).count() == 6
        assert not page.locator(".cw-stage img[src*='shields']").count()
    page.locator(".cw-designs button[aria-pressed=true]").filter(has_text="Big Bets").wait_for()
    capture(page, "00-welcome" if page.viewport_size["width"] > 600 else "00-welcome-mobile")
    click(page, "Дальше: попробовать живой эфир")
    page.get_by_role("toolbar", name="Попробовать инструменты ведущего").wait_for()
    page.reload()
    page.locator(".cw-controls").get_by_text("Слайд 1 из 6").wait_for()
    assert page.get_by_role("button", name="Назад", exact=True).is_disabled()
    for _ in range(4):
        click(page, "Вперёд")
    click(page, "На 5 процентных пунктов")
    page.locator(".cw-quiz [role=status]").get_by_text("Верно.").wait_for()
    click(page, "Вперёд")
    assert page.get_by_role("button", name="Вперёд", exact=True).is_disabled()
    click(page, "На главную")
    page.locator(".cue-header").wait_for()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def create_page(browser, mobile=False):
    viewport = {"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900}
    page = browser.new_page(viewport=viewport, reduced_motion="reduce")
    page.set_default_timeout(10000)
    settle_new_tab(page)
    return page


def settle_new_tab(page):
    # Comet sends every new tab to about:blank a moment after it opens, aborting a goto still in flight.
    if "Comet" in os.getenv("CUESTAGE_EXPORT_BROWSER", ""):
        page.wait_for_timeout(3000)


def hold_next(page, url, held):
    # Not times=1: dropping the last route turns interception off and can strand the page's next request.
    seen = []
    page.route(url, lambda route: route.continue_() if seen else (seen.append(1), held.append(route)))


def capture(page, name):
    # Only test accounts and synthetic projects. Never capture the token or invitation dialogs.
    directory = os.getenv("CUESTAGE_QA_DIR")
    page.locator("body").wait_for()
    assert page.locator("html").evaluate("(el) => el.scrollWidth <= innerWidth"), (name, page.evaluate('''() =>
        [innerWidth, document.documentElement.scrollWidth, ...Array.from(document.querySelectorAll('body *'))
          .filter(e => e.getBoundingClientRect().right > innerWidth && !e.closest('.ws-design > div, .stage-surface-root'))
          .slice(0, 10).map(e => [e.tagName, e.getAttribute('class'), e.getBoundingClientRect().right])]'''))
    if directory:
        target = Path(directory)
        target.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=target / (name + ".png"), full_page=True)


def check_sounds(director, stage):
    # Observe the actual decoded buffers, preserving the browser's audio graph.
    for page in [director, stage]:
        page.evaluate("""() => {
            window.clipsStarted = [];
            window.clipsStopped = 0;
            const proto = AudioBufferSourceNode.prototype;
            const start = proto.start, stop = proto.stop;
            const connect = proto.connect;
            proto.connect = function(target,...args) {
                if (target instanceof GainNode) window.soundGain = target.gain;
                return connect.call(this,target,...args);
            };
            proto.start = function(...args) {
                if (this.buffer && this.context.state === "running" &&
                    this.buffer.getChannelData(0).some(v => Math.abs(v) > .05))
                    window.clipsStarted.push(this.buffer.duration);
                return start.apply(this,args);
            };
            proto.stop = function(...args) {
                window.clipsStopped++;
                return stop.apply(this,args);
            };
        }""")
    click(director, "Звуки")
    pads = director.locator(".dc-pad-main")
    expect(pads).to_have_count(10)
    expect(pads.first).to_be_disabled()
    click(director, "Прослушать · Смех зала")
    director.wait_for_function("clipsStarted.length === 1")
    assert stage.evaluate("clipsStarted.length") == 0
    click(director, "Стоп")
    assert director.evaluate("clipsStopped") == 1
    stage.mouse.move(400, 400)
    click(stage, "Включить звуки")
    expect(pads.first).to_be_enabled()
    capture(director, "05-sounds")
    original = director.viewport_size
    director.set_viewport_size({"width": 354, "height": 740})
    capture(director, "05-sounds-mobile")
    director.set_viewport_size(original)
    volume = director.get_by_role("slider", name="Громкость звуков")
    for i in range(10):
        pads.nth(i).click()
        stage.wait_for_function("(n) => clipsStarted.length === n", arg=i+1)
        if i == 0:
            expect(pads.first).to_have_attribute("aria-pressed", "true")
            stage.wait_for_function("Math.abs(soundGain.value - .7) < .01")
            volume.press("Home")
            expect(volume).to_have_value("0")
            stage.wait_for_function("soundGain.value < .01")
            volume.press("End")
            expect(volume).to_have_value("100")
            stage.wait_for_function("soundGain.value > .99")
    assert director.evaluate("clipsStarted.length") == 1
    assert stage.evaluate("new Set(clipsStarted).size") == 10
    click(director, "Стоп")
    stage.wait_for_function("clipsStopped === 10")
    stage.mouse.move(410, 410)
    click(stage, "Звуки включены")
    expect(pads.first).to_be_disabled()
    click(director, "Заметки")
    print("PASS: ten decoded sound cues, local preview, stage output, replacement and stop")


def check_starters(page, base):
    page.goto(base + "/studio", wait_until="networkidle")
    dialog = page.get_by_role("dialog")
    for design, label, layout, count in [
        ("Т-Мобайл", "Афиша", "poster", 1),
        ("Big Bets", "Пример", "cover", 6),
    ]:
        page.locator(".sd-start").get_by_role("button", name=design, exact=True).click()
        assert dialog.get_by_role("radio", name="Обложка", exact=True).is_checked()
        dialog.get_by_role("radio", name=label, exact=True).check()
        title = "Проверка · " + design
        dialog.get_by_role("textbox", name="Название").fill(title)
        check_art(page, ".sd-starters")
        capture(page, "04-new-" + layout)
        dialog.get_by_role("button", name="Создать презентацию", exact=True).click()
        page.wait_for_url("**/studio/*")
        payload = page.request.get(base + "/api/studio/decks/" + page.url.split("/")[-1]).json()
        slides = payload["deck"]["slides"]
        assert len(slides) == count and slides[0]["data"]["headline"] == title
        assert slides[0]["designLayout"] == layout and not payload["meta"]["isPublic"]
        assert all(not slide.get("speakerNotes") for slide in slides)
        if count == 6:
            assert len(payload["deck"]["quizzes"]) == 1
            assert slides[4]["layout"] == "interactive"
        page.goto(base + "/studio", wait_until="networkidle")
        page.set_viewport_size({"width": 390, "height": 844})


def check_agent(page, base):
    page.goto(base + "/", wait_until="networkidle")
    first = page.locator(".ws-start").get_by_role("link", name="Подключить агента")
    first.wait_for()
    capture(page, "01-home")
    assert first.bounding_box()["y"] < page.viewport_size["height"]
    first.click()
    page.wait_for_url(base + "/agent")
    page.get_by_role("heading", name="Подключить агента").wait_for()
    capture(page, "02-agent")
    with page.expect_download() as example:
        click(page, "Скачать пример")
    with page.expect_file_chooser() as chooser:
        click(page, "Проверить .cue.json")
    chooser.value.set_files({"name": "example.cue.json", "mimeType": "application/json",
                             "buffer": example.value.path().read_bytes()})
    click(page, "Открыть в редакторе")
    page.wait_for_url("**/local?id=*")
    page.locator(".le-name").wait_for()
    page.set_viewport_size({"width": 354, "height": 740})
    page.goto(base + "/", wait_until="networkidle")
    first.wait_for()
    capture(page, "01-home-mobile")
    first.click()
    page.wait_for_url(base + "/agent")
    page.get_by_role("heading", name="Подключить агента").wait_for()
    capture(page, "02-agent-mobile")
    click(page, "Studio через MCP")
    page.get_by_text("python3 install.py --client codex --url " + base, exact=True).wait_for()
    click(page, "Claude Code")
    page.get_by_text("python3 install.py --client claude --url " + base, exact=True).wait_for()
    link = page.get_by_role("link", name="Скачать Skill и MCP")
    assert link.get_attribute("href") == "/api/team/agent.zip"
    with page.expect_download() as download:
        link.click()
    assert download.value.suggested_filename == "cuestage-agent.zip"
    assert download.value.failure() is None
    capture(page, "02-mcp-mobile")
    page.set_viewport_size({"width": 1440, "height": 900})


def check_import_consent(owner, base):
    """No renderer or external model needed: hold the checks and mock the preview endpoint."""
    page = owner.context.browser.new_page(storage_state=owner.context.storage_state())
    page.set_default_timeout(8000)
    page.goto(base + "/studio", wait_until="networkidle")
    pending, uploads = [], []
    caps = {"exactAvailable": False, "aiTeamDefault": {"available": True, "model": "Test AI"}}
    deck = io.BytesIO()
    with zipfile.ZipFile(deck, "w") as z:
        z.writestr("ppt/slides/slide1.xml", '<a:latin typeface="Calibri"/>')
    file = {"name": "review.pptx", "mimeType": "application/zip", "buffer": deck.getvalue()}

    def preview(route):
        uploads.append(route.request.post_data_buffer)
        slides = [{"index": i, "sourceTitle": f"Slide {i}", "canvasSlide": {"data": {"elements": []}},
                   "exactSlide": {"layout": "media"}, "transformSlide": {"layout": "hero"}} for i in range(2)]
        route.fulfill(json={"ok": True, "slides": slides, "aiApplied": len(uploads) == 2})

    page.route("**/api/studio/capabilities", lambda route: pending.append(route))
    page.route("**/api/studio/import-pptx/preview", preview)
    page.route("**/api/studio/fonts/check", lambda route: pending.append(route))
    dialog = page.get_by_role("dialog")
    picker = dialog.locator("input[type=file]").first
    with page.expect_request("**/api/studio/capabilities"):
        click(page, "PowerPoint и PDF")
    expect(picker).to_be_disabled()
    expect(dialog.get_by_role("button", name=re.compile("Оставить как есть"))).to_be_disabled()
    picker.evaluate("""el => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['test'], 'early.pptx'));
      el.parentElement.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
    }""")
    pending.pop().fulfill(json={**caps, "exactAvailable": True})
    expect(picker).to_be_enabled()
    assert not uploads
    consent = dialog.get_by_role("checkbox", name=re.compile("Подобрать макеты с ИИ"))
    consent.click()
    expect(consent).to_be_checked()
    with page.expect_request("**/api/studio/fonts/check"):
        picker.set_input_files(file)
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    pending.pop().fulfill(json={"ok": True, "missing": []})

    with page.expect_request("**/api/studio/capabilities"):
        click(page, "PowerPoint и PDF")
    expect(picker).to_be_disabled()
    pending.pop().fulfill(json=caps)
    expect(picker).to_be_enabled()
    expect(consent).not_to_be_checked()
    picker.set_input_files(file)
    retry = dialog.get_by_role("button", name="Переверстать с ИИ", exact=True)
    expect(retry).to_be_enabled()
    assert len(uploads) == 1 and b'aiUseTeamDefault' not in uploads[0]
    title = dialog.get_by_label(re.compile("Название презентации в Studio"))
    title.fill("Авторское название")
    second = dialog.get_by_role("button", name=re.compile("Slide 1"))
    second.click()
    expect(retry).to_be_disabled()
    second.click()
    mode = dialog.get_by_label("Формат слайда 2")
    mode.select_option("exact")
    expect(retry).to_be_disabled()
    mode.select_option("transform")
    retry.click()
    dialog.get_by_text("ИИ переверстал презентацию.").wait_for()
    assert len(uploads) == 2 and b'aiUseTeamDefault' in uploads[1]
    expect(title).to_have_value("Авторское название")
    page.close()
    print("PASS: delayed capabilities, cancelled font check, explicit AI choice and whole-file retry")


def check_video_cover(owner, base):
    api = base + "/api/studio/decks"
    slide = {"id": "video-cover", "productId": None, "layout": "media", "speakerNotes": "",
             "data": {"imageUrl": "/cover-preview.mp4", "headline": "Cover"}}
    result = owner.request.post(api + "/import-json", data={"config": {
        "title": "Video cover", "slides": [slide], "products": [], "speakers": [], "polls": {}, "quizzes": {}}})
    assert result.ok
    deck_id = result.json()["deck"]["id"]
    page = owner.context.browser.new_page(storage_state=owner.context.storage_state())
    try:
        page.goto(base + "/studio", wait_until="networkidle")
        card = page.locator(f'a[href="/studio/{deck_id}"][title]')
        card.scroll_into_view_if_needed()
        expect(card.locator("i").first).to_be_visible(timeout=5000)
        assert card.locator("video").count() == 0
    finally:
        page.close()
        assert owner.request.delete(api + "/" + deck_id).ok
    print("PASS: Studio deck list does not mount video players")


def check_import(page, base):
    """Use generated decks only. PDF import requires a server PDF renderer."""
    with tempfile.TemporaryDirectory() as tmp:
        run(["node", "-e", """
          const { jsPDF } = require("jspdf");
          const Pptx = require("pptxgenjs");
          const root = process.argv[1];
          const pptx = new Pptx();
          const pdf = new jsPDF({orientation:"landscape"});
          for (const [index, title] of ["Product reviews","Quarterly plans"].entries()) {
            pptx.addSlide().addText(title, {x:1,y:1,w:7,h:1});
            if(index) pdf.addPage();
            pdf.text(title, 20, 20);
          }
          pdf.save(root + "/Report.pdf");
          pptx.writeFile({fileName:root + "/Summary.pptx"}).catch(() => process.exit(1));
        """, tmp], cwd=ROOT, check=True)
        page.set_viewport_size({"width": 354, "height": 740})
        for filename in ["Summary.pptx", "Report.pdf"]:
            page.goto(base + "/", wait_until="networkidle")
            start = page.get_by_role("link", name="PowerPoint и PDF")
            before = page.request.get(base + "/api/studio/decks").json()["decks"]
            start.click()
            picker = page.locator(".le-dialog input[type=file]").first
            picker.wait_for(state="attached")
            page.keyboard.press("Escape")
            picker.wait_for(state="detached")
            assert len(page.request.get(base + "/api/studio/decks").json()["decks"]) == len(before)
            click(page, "PowerPoint и PDF")
            expect(picker).to_be_enabled()
            picker.set_input_files(Path(tmp) / filename)
            button = page.get_by_role("button", name="Импортировать (2)", exact=True)
            button.wait_for(timeout=35000)
            capture(page, "04-import-" + filename.split(".")[-1])
            button.click()
            page.wait_for_url("**/studio/*")
            page.get_by_role("button", name="Вещание", exact=True).wait_for()
            api = base + "/api/studio/decks/" + page.url.split("/")[-1]
            created = page.request.get(api).json()
            assert not created["meta"]["isPublic"]
            assert len(created["deck"]["slides"]) == 2
            assert created["deck"]["title"] == Path(filename).stem
        page.set_viewport_size({"width": 1440, "height": 900})


def check_admin(owner, member, base):
    member.goto(base + "/agent")
    click(member, "Studio через MCP")
    click(member, "Создать ключ")
    member.locator("dialog").wait_for()
    click(member, "Готово")
    owner.reload()
    owner.get_by_text("Действует", exact=True).first.wait_for()
    capture(owner, "07-admin")
    owner.set_viewport_size({"width": 354, "height": 740})
    for role, status in [("admin", 200), ("member", 403)]:
        click(owner, "Управлять")
        owner.locator("dialog select").select_option(role)
        if role == "admin":
            capture(owner, "07-role")
        click(owner, "Подтвердить смену роли")
        owner.locator("dialog").wait_for(state="hidden")
        assert member.request.get(base + "/api/admin/users").status == status

    click(owner, "Управлять")
    click(owner, "Отозвать ключ MCP")
    capture(owner, "07-revoke")
    click(owner, "Подтвердить отзыв ключа")
    owner.locator("dialog").wait_for(state="hidden")
    session = member.request.get(base + "/api/auth/session").json()["user"]
    assert session and not session["hasMcpToken"]
    owner.set_viewport_size({"width": 1440, "height": 900})
    click(owner, "Оформление")
    click(owner, "Добавить макет")
    owner.locator("textarea[name=name]").fill("Итоги квартала")
    owner.locator("textarea[name=description]").fill("Сравнение результатов продуктовых команд")
    owner.locator("select[name=layout]").select_option("tiles")
    capture(owner, "07-preview")
    click(owner, "Сохранить для команды")
    click(owner, "Изменить макет «Итоги квартала»")
    owner.locator("textarea[name=name]").fill("Рост регистраций")
    owner.locator("select[name=layout]").select_option("statement")
    click(owner, "Сохранить для команды")
    owner.locator(".ts-edit").filter(has_text="Рост регистраций").wait_for()
    capture(owner, "07-designs")
    presets = member.request.get(base + "/api/design-packs").json()["presets"]
    assert any(p["name"] == "Рост регистраций" and p["layout"] == "statement" for p in presets)
    owner.goto(base + "/admin")


def check_live_originals(browser, owner, base):
    """Use the signed-in remote and an independent guest projector for every original."""
    catalog = owner.request.get(base + "/brand/originals/catalog.json").json()
    assert len(catalog) == 138, "Build the team app with the installed originals first"
    packs = owner.request.get(base + "/api/design-packs").json()["packs"]
    seen = set()
    for pack in packs:
        slides = []
        for item in pack["originals"]:
            key = item["id"]
            title = next((s["value"] for s in catalog[key]["slots"] if s["key"] == "title"), item["name"])
            slides.append({"id": key, "productId": None, "design": pack["id"], "designLayout": key,
                           "layout": "hero", "speakerNotes": "", "data": {
                               "headline": title, "badge": "", "lead": "", "highlights": []}})
        res = owner.request.post(base + "/api/studio/decks/import-json", data={"config": {
            "title": "QA " + pack["id"], "slides": slides, "products": [], "speakers": [],
            "polls": {}, "quizzes": {}}})
        assert res.ok, res.status
        deck_id = res.json()["deck"]["id"]
        api = base + "/api/studio/decks/" + deck_id
        assert owner.request.post(api + "/broadcast/start", data={}).ok
        console = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce")
        stage = browser.new_page(viewport={"width": 1512, "height": 982}, reduced_motion="reduce")
        failures = []
        stage.on("pageerror", lambda err: failures.append(str(err)))
        stage.on("response", lambda r: failures.append((r.status, r.url.split("?")[0][-90:])) if r.status >= 400 else None)
        console.goto(base + "/director/" + deck_id)
        stage.goto(base + "/stage/" + deck_id)
        stage.locator(".show-welcome").wait_for()
        click(console, "Показать")
        stage.locator(".show-welcome").wait_for(state="detached")
        for index, slide in enumerate(slides):
            key = slide["id"]
            assert key not in seen
            console.locator("button.dc-thumb").nth(index).click()
            frame = stage.locator('.show-slide [data-original="' + key + '"]')
            frame.wait_for(timeout=8000)
            fields = frame.evaluate("""async el => {
                await document.fonts.ready;
                await Promise.all(Array.from(el.querySelectorAll("img:not([hidden])"), img => img.decode()));
                if (!el.childElementCount || el.getBoundingClientRect().width < 1000) throw Error("Missing original");
                if (!el.querySelector(".slide")) throw Error("Neutral layout on stage: " + el.dataset.original);
                return [...el.querySelectorAll("[data-field]")].map(i => i.dataset.field);
            }""")
            assert set(fields) == {slot["key"] for slot in catalog[key]["slots"]}, key
            assert not failures, (key, failures[:3])
            seen.add(key)
        assert owner.request.post(api + "/broadcast/stop", data={}).ok
        console.close()
        stage.close()
        assert owner.request.delete(api).ok
        print("PASS: live projector", pack["id"], len(slides), flush=True)
    assert seen == set(catalog)


def check_live_background(page, container, rgb, ink):
    page.wait_for_function("""([container, rgb, ink]) => {
        const slide = document.querySelector(container + " .live-slide")
        if (!slide) return false
        const stage = slide.closest(".stage-surface-root")
        return getComputedStyle(stage).backgroundColor === rgb &&
            getComputedStyle(slide).color === ink &&
            [slide, slide.closest(".live-frame")].every(el =>
                getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)")
    }""", arg=[container, rgb, ink], timeout=5000)


def watch_quiz_entry(page):
    # Arm this before the director jumps. Checking the settled frame alone
    # misses the old palette and transparent wrapper during the first 450 ms.
    page.evaluate("""() => {
        window.quizEntry = new Promise(resolve => {
            const deadline = performance.now() + 5000
            let first
            function sample(now) {
                const quiz = document.querySelector(".show-slide .live-quiz")
                if (quiz) {
                    first ??= now
                    const stage = quiz.closest(".stage-surface-root")
                    const bg = getComputedStyle(stage).backgroundColor
                    if (bg !== "rgb(255, 244, 221)") return resolve("Unexpected background: " + bg)
                    for (let el = quiz; el !== stage; el = el.parentElement) {
                        if (getComputedStyle(el).opacity !== "1") return resolve("Transparent " + el.className)
                    }
                    const offset = quiz.closest(".live-frame").getBoundingClientRect().top -
                        stage.getBoundingClientRect().top
                    if (Math.abs(offset) > 0.5) return resolve("Frame offset: " + offset)
                    if (now - first >= 500) return resolve("ok")
                }
                if (now > deadline) return resolve("Quiz did not appear")
                requestAnimationFrame(sample)
            }
            requestAnimationFrame(sample)
        })
    }""")


def check_quiz_appearance(page, deck_api, original):
    index = next(i for i, s in enumerate(original["slides"]) if s["layout"] == "interactive")
    page.locator(".le-slide-jump").nth(index).click()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    page.get_by_title("Тема слайда", exact=True).select_option("ice-cobalt")
    field = page.get_by_label("HEX-код фона", exact=True)
    field.fill("#112233")
    check_live_background(page, ".le-studio-preview", "rgb(17, 34, 51)", "rgb(255, 255, 255)")
    click(page, "Сбросить фон")
    assert field.input_value().lower() == "#eff6ff"
    field.fill("fff4dd")
    check_live_background(page, ".le-studio-preview", "rgb(255, 244, 221)", "rgb(0, 0, 0)")
    save_studio(page)
    deck = page.request.get(deck_api).json()["deck"]
    assert deck["quizzes"] == original["quizzes"]
    for i, slide in enumerate(deck["slides"]):
        if i == index:
            assert slide["themeOverride"] == "ice-cobalt" and not slide.get("design")
            assert slide["data"] == dict(original["slides"][i]["data"], backgroundColor="#fff4dd")
        else:
            assert slide == original["slides"][i]
    page.locator(".le-slide-jump").first.click()


def check_activity_studio(browser, owner, base):
    page = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce")
    page.set_viewport_size({"width": 1366, "height": 768})
    page.set_default_timeout(10000)
    api = page.request
    poll = {"id": "p", "productId": None, "question": "Куда поедем летом?", "options": ["Казань", "Иркутск", "Пермь", "Сочи"]}
    quiz = dict(poll, id="q", question="Какой ответ верный?", correctIndex=1, durationSec=30)
    config = {"title": "Проверка интерактивов", "speakers": [], "products": [],
              "quizzes": {"q": quiz}, "polls": {"p": poll}, "slides": [
        {"id": "slide-" + kind, "productId": None, "speakerNotes": "", "layout": "interactive",
         "data": {"interactiveType": kind, "interactiveId": key, "headline": "Итоги квиза", "subtitle": ""}}
        for kind, key in [("poll", "p"), ("quiz", "q"), ("quiz-results", "__all__")]]}
    response = api.post(base + "/api/studio/decks/import-json", data={"config": config})
    assert response.ok
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    page.goto(base + "/studio/" + deck_id)
    preview = page.locator(".le-studio-preview")
    slides = page.locator(".le-slide-jump")
    click(page, "Голосование")
    counts = [int(x) for x in preview.locator(".live-answer small").all_text_contents()]
    assert len(counts) == 4 and f"Ответов {sum(counts)}" in preview.inner_text()
    questions = {0: "Куда поедем зимой?", 2: "Какой город ближе всего к Байкалу?"}
    for i, label in [(0, "Вопрос опроса"), (2, "Вопрос викторины")]:
        slides.nth(i).click()
        page.get_by_title("Дублировать слайд (Ctrl+D)").click()
        page.get_by_label(label, exact=True).fill(questions[i])
        assert questions[i] in slides.nth(i+1).inner_text()
        assert questions[i] not in slides.nth(i).inner_text()
    click(page, "Итоги")
    preview.get_by_label("Правильный ответ").wait_for()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    page.get_by_label("HEX-код фона").fill("fff4dd")
    page.get_by_title("Тема слайда", exact=True).select_option("ice-cobalt")
    check_live_background(page, ".le-studio-preview", "rgb(255, 244, 221)", "rgb(0, 0, 0)")
    click(page, "Из темы")
    assert page.get_by_label("HEX-код фона").input_value().lower() == "#eff6ff"
    page.get_by_label("Заливка", exact=False).first.select_option("gradient")
    gradient = preview.locator(".stage-surface-root > [style*='linear-gradient']")
    assert gradient.evaluate("el => getComputedStyle(el).backgroundImage.startsWith('linear-gradient')")
    page.get_by_text("Карточки и результат", exact=True).click()
    page.get_by_label("Цвет карточек", exact=True).fill("#241354")
    page.locator(".cs-properties").get_by_label("Правильный ответ", exact=True).fill("#fbe773")
    card_color = "el => getComputedStyle(el).backgroundColor"
    assert preview.locator(".live-answer[data-winner=true]").evaluate(card_color) == "rgb(251, 231, 115)"
    assert preview.locator(".live-answer[data-winner=false]").first.evaluate(
        "el => getComputedStyle(el).color") == "rgb(255, 255, 255)"
    page.get_by_text("Карточки и результат", exact=True).click()
    page.evaluate("window.scrollTo(0,0)")
    page.locator(".le-toast").wait_for(state="hidden")
    assert not page.locator(".le-studio-mini [data-winner=true]").count()
    assert page.locator(".cs-preview-head button").evaluate_all(
        "buttons => buttons.every(button => button.scrollWidth <= button.clientWidth)")
    capture(page, "04-quiz-style")
    page.set_viewport_size({"width": 354, "height": 740})
    preview.wait_for()
    capture(page, "04-quiz-style-mobile")
    page.set_viewport_size({"width": 1366, "height": 768})
    click(page, "Копировать оформление…")
    page.get_by_role("dialog").get_by_role("checkbox").first.check()
    click(page, "Применить · 1")
    page.get_by_text("Настройки презентации", exact=True).click()
    page.get_by_text("Оформление на телефоне", exact=True).click()
    page.get_by_label("Цвет мероприятия").fill("#bc1244")
    page.get_by_label("Цвет фона телефона").fill("#152637")
    pixel = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
    with page.expect_response("**/api/uploads") as upload:
        page.locator('.le-studio-opts input[type=file][accept*="image"]').set_input_files(
            {"name": "mark.png", "mimeType": "image/png", "buffer": pixel})
    assert upload.value.ok
    page.locator(".le-studio-opts img").wait_for()
    save_studio(page)
    deck = api.get(url).json()["deck"]
    data = [slide["data"] for slide in deck["slides"]]
    for i, configs in [(0, "polls"), (2, "quizzes")]:
        original, copy = (deck[configs][row["interactiveId"]] for row in data[i:i+2])
        assert original["question"] == (poll if i == 0 else quiz)["question"]
        assert copy["question"] == questions[i]
        assert original["id"] != copy["id"]
    assert data[0]["style"]["background"] == data[3]["style"]["background"] == "gradient"
    assert not data[1].get("style") and not data[2].get("style")
    assert deck["curtain"]["audienceColor"] == "#bc1244"
    assert deck["curtain"]["audienceBackgroundColor"] == "#152637"
    background = deck["curtain"]["audienceBackgroundUrl"]
    assert background.startswith("/uploads/")
    assert api.post(url + "/broadcast/start", data={}).ok
    page.goto(base + "/director/" + deck_id)
    click(page, "Показать")
    click(page, "Увеличить превью")
    page.locator(".dc-expanded .live-slide").wait_for()
    page.keyboard.press("Escape")
    click(page, "Настройки")
    page.get_by_role("switch", name="Высокая контрастность").click()
    click(page, "Горячие клавиши")
    page.get_by_label("Перейти к слайду", exact=True).select_option("J")
    click(page, "Понятно")
    page.reload()
    page.locator(".dc[data-contrast=true]").wait_for()
    page.keyboard.press("j")
    page.locator(".dc-jump input").fill("4")
    click(page, "Перейти")
    page.locator(".show-slide .live-quiz").wait_for()
    guest = create_page(browser, mobile=True)
    guest.goto(base + "/join/" + deck_id, wait_until="networkidle")
    guest.locator("#aud-name").wait_for()
    assert not guest.locator(".aud-logo, .cue-logo").count()
    assert background in guest.locator(".audience").evaluate("el => getComputedStyle(el).backgroundImage")
    guest.evaluate("url => { const img = new Image(); img.src = url; return img.decode() }", background)
    assert guest.locator(".audience").evaluate("el => getComputedStyle(el).backgroundColor") == "rgb(21, 38, 55)"
    assert guest.locator(".audience").evaluate("el=>getComputedStyle(el).getPropertyValue('--aud-brand').trim().toLowerCase()") == "#bc1244"
    guest.locator("#aud-name").fill("Лена")
    click(guest, "Войти и участвовать")
    guest.get_by_text("Ведущий скоро запустит таймер.").wait_for()
    assert background in guest.locator(".audience").evaluate("el => getComputedStyle(el).backgroundImage")
    assert not guest.locator(".aud-logo").count()
    click(page, "Запустить раунд")
    guest.locator(".aud-options button").first.click()
    guest.get_by_text("Ответ принят.", exact=False).wait_for()
    capture(guest, "06-confirmed")
    guest.close()
    assert api.post(url + "/broadcast/stop", data={}).ok
    assert api.delete(url).ok
    page.close()
    print("PASS: independent copies, preview phases, styling, director shortcuts and branded mobile quiz", flush=True)


def check_picture_background(browser, owner, base):
    page = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce",
                            viewport={"width": 1366, "height": 768})
    page.set_default_timeout(10000)
    def slide(key, layout, data):
        return {"id": key, "layout": layout, "speakerNotes": "", "productId": None, "data": data}
    hero = slide("one", "hero", {"headline": "Развитие проекта", "badge": "", "lead": "", "highlights": []})
    quiz = {"id": "q", "productId": None, "question": "Куда поедем летом?",
            "options": ["Казань", "Иркутск", "Пермь"], "durationSec": 30, "correctIndex": 0}
    canvas = slide("three", "canvas", {"headline": "Холст", "fullBleed": True, "showHeadline": False,
        "backgroundColor": "#000033", "elements": [{"id": "title", "type": "text", "content": "Заголовок",
        "x": 42, "y": 123, "w": 510, "h": 190, "style": {"fontSize": 55, "color": "#ffffff"}}]})
    activity = slide("four", "interactive", {"interactiveType": "quiz", "interactiveId": "q",
                                            "headline": "Квиз", "subtitle": ""})
    config = {"title": "Фон слайда", "speakers": [], "products": [], "quizzes": {"q": quiz}, "polls": {},
              "slides": [hero, dict(hero, id="two", design="juicy"), canvas, activity]}
    response = page.request.post(base + "/api/studio/decks/import-json", data={"config": config})
    assert response.ok
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    page.goto(base + "/studio/" + deck_id)
    pixel = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
    picture = "[data-picture-background] > div:first-child > img"
    preview = page.locator(".le-studio-preview")
    panel = page.get_by_role("group", name="Картинка на фоне")
    for i in range(4):
        page.locator(".le-slide-jump").nth(i).click()
        if i == 3:
            page.get_by_role("tab", name="Контент", exact=True).click()
            page.get_by_label("Вопрос викторины").fill("Куда поедем\nлетом?")
            page.get_by_label("Вариант квиза 1", exact=True).fill("Казань\nТатарстан")
        page.get_by_role("tab", name="Оформление", exact=True).click()
        if i == 3:
            click(page, "Картинка")
        with page.expect_response("**/api/uploads") as upload:
            panel.locator("input[type=file]").set_input_files(
                {"name": "picture.png", "mimeType": "image/png", "buffer": pixel})
        assert upload.value.ok
        image = preview.locator(picture)
        image.evaluate("el => el.decode()")
        assert image.evaluate("el => getComputedStyle(el).objectFit") == "cover"
        if i == 1:
            assert preview.locator(".ho-slide > div").first.evaluate(
                "el => getComputedStyle(el).backgroundColor") == "rgba(0, 0, 0, 0)"
        if i == 2:
            preview.locator("[data-canvas-el=title]").wait_for()
        if i == 3:
            panel.get_by_role("button", name="Целиком").click()
            page.get_by_label("Освещение фона").fill("-30")
            capture(page, "04-picture")
            page.set_viewport_size({"width": 354, "height": 740})
            capture(page, "04-picture-mobile")
    save_studio(page)
    deck = page.request.get(url).json()["deck"]
    assert deck["slides"][2]["data"] == canvas["data"]
    assert deck["slides"][3]["data"]["style"]["backgroundImageTone"] == -30
    assert deck["slides"][3]["data"]["style"]["backgroundImageFit"] == "contain"
    assert page.request.post(url + "/broadcast/start", data={}).ok
    stage = create_page(browser)
    stage.goto(base + "/stage/" + deck_id)
    director = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce")
    director.goto(base + "/director/" + deck_id)
    click(director, "Показать")
    for i, current in enumerate(deck["slides"]):
        director.locator(".dc-thumb").nth(i).click()
        src = current["backgroundImage"]["url"] if i < 3 else current["data"]["style"]["backgroundImageUrl"]
        stage.locator(".show-slide " + picture + '[src="' + src + '"]').evaluate("el => el.decode()")
    assert stage.locator(".show-slide .live-body h2").inner_text() == "Куда поедем\nлетом?"
    assert "Казань\nТатарстан" in stage.locator(".show-slide .live-answer").first.inner_text()
    assert page.request.post(url + "/broadcast/stop", data={}).ok
    stage.close()
    director.close()
    page.set_viewport_size({"width": 1366, "height": 768})
    page.reload()
    page.locator(".le-slide-jump").nth(2).click()
    preview.locator(picture).wait_for()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    panel.get_by_role("button", name="Удалить файл").click()
    preview.locator(picture).wait_for(state="detached")
    save_studio(page)
    restored = page.request.get(url).json()["deck"]["slides"]
    assert restored[2]["data"] == canvas["data"] and not restored[2].get("backgroundImage")
    assert restored[3]["data"]["style"] == deck["slides"][3]["data"]["style"]
    page.reload()
    page.locator(".le-slide-jump").nth(2).click()
    preview.locator("[data-canvas-el=title]").wait_for()
    assert not preview.locator(picture).count()
    assert preview.locator("[data-canvas-el=title]").evaluate(
        "el => !!el.closest('[style*=\"background: rgb(0, 0, 51)\"]')")
    assert page.request.delete(url).ok
    page.close()
    print("PASS: uploaded backgrounds in Studio and playback, fitting, tone and reset", flush=True)


def check_slide_text(browser, owner, base):
    page = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce",
                            viewport={"width": 1366, "height": 820})
    page.set_default_timeout(10000)
    def slide(layout, **data):
        return {"id": layout, "layout": layout, "productId": "p", "design": "juicy",
                "speakerNotes": "", "data": data}
    title = "Межоператорские расчёты"
    cards = [{"tag": "Механика", "title": title, "detail": "Как проходят расчёты между операторами"},
             {"tag": "Доход", "title": "Входящие звонки", "value": "100 млн ₽", "detail": "Среднее за месяц"},
             {"tag": "Расход", "title": "Исходящие звонки", "value": "200 млн ₽", "detail": "Среднее за месяц"},
             {"tag": "Возможность", "title": "Рост дохода", "detail": "Оптимизация затрат"}]
    slides = [slide("chapter", milestone="Связь", statusLabel=""),
              dict(slide("bento", headline="Как устроены расчёты", subtitle="Итоги года", items=cards), designLayout="tiles"),
              slide("kpi", headline="Результат", metrics=[{"value":"55", "label":"продаж", "delta":"Тренд"},
                                                        {"value":"55", "label":"Заявки", "delta":"Рост"}]),
              slide("hero", headline="Планы", badge="", lead="", highlights=["Текст"])]
    del slides[-1]["design"]
    config = {"title":"Проверка текста","slides":slides, "polls":{}, "quizzes":{}, "speakers":[],
              "products":[{"id":"p","name":"Связь","code":"01","index":1,"speakerIds":[]}]}
    response = page.request.post(base + "/api/studio/decks/import-json", data={"config":config})
    assert response.ok, response.text()[:300]
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    page.goto(base + "/studio/" + deck_id)
    outline = page.locator(".le-slide-jump")
    preview = page.locator(".le-studio-preview")
    preview.locator(".ho-heading h2").wait_for()
    assert preview.locator(".ho-heading").text_content() == "Связь"
    page.get_by_label("Главная веха года").fill("")
    assert preview.locator(".ho-heading h2").text_content() == "Связь"
    chapter = page.get_by_role("textbox", name="Заголовок главы")
    chapter.fill("Новая")
    chapter.press("Enter")
    chapter.press_sequentially("глава")
    assert preview.locator(".ho-heading h2").text_content() == "Новая\nглава"
    # A click beside the only text of a slide edits nothing and leaves the slide intact.
    preview.locator(".ho-slide").click(position={"x": 8, "y": 8})
    assert not preview.locator("[data-le-edit=on]").count()
    assert preview.locator(".ho-heading h2").text_content() == "Новая\nглава"
    outline.nth(1).click()
    first = preview.locator(".ho-item").first
    heading = first.locator("h3")
    page.evaluate("document.fonts.ready")
    assert heading.evaluate("""el => {
        const range = document.createRange();
        range.setStart(el.firstChild,0);
        range.setEnd(el.firstChild,el.innerText.indexOf(" "));
        return range.getClientRects().length === 1 && el.scrollWidth <= el.clientWidth + 1
    }""")
    capture(page, "04-card-wrap")
    page.get_by_text("Шрифт блока 1", exact=True).click()
    font = page.get_by_role("group", name="Шрифт блока 1", exact=True)
    font.locator("select").last.select_option("Georgia")
    font.get_by_label("Размер, px").fill("18")
    click(font, "Курсив")
    click(font, "Жирный")
    page.get_by_placeholder("Метка", exact=True).first.fill("")
    assert not first.locator(".ho-tag").count()
    assert heading.evaluate("""el => {
        const s = getComputedStyle(el);
        return s.fontFamily.includes("Georgia") && s.fontStyle === "italic" &&
            s.fontWeight === "400" && Math.abs(parseFloat(s.fontSize)-18)<0.1
    }""")
    capture(page, "04-card-font")
    # No field marker: repeated text must not be assigned by DOM order.
    preview.get_by_text("Среднее за месяц", exact=True).last.click()
    assert not preview.locator("[data-le-edit=on]").count()
    outline.nth(2).click()
    page.get_by_placeholder("Дельта / тренд").first.fill("")
    assert not first.locator(".ho-tag").count()
    assert preview.locator(".ho-tag").all_text_contents() == ["Рост"]
    # Text is edited on the slide itself; a click on another text moves the caret there.
    on_slide = preview.locator(".ho-heading h2")
    on_slide.click()
    page.keyboard.press("ControlOrMeta+a")
    # The first card's combined text matches the headline, and both cards have 55.
    page.keyboard.type("55 продаж")
    first.locator("strong").click()
    first.locator("strong[data-le-edit=on]", has_text="55").wait_for()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("56")
    page.keyboard.press("Enter")
    assert on_slide.text_content() == "55 продаж"
    assert preview.locator(".ho-item-copy strong").all_text_contents() == ["56", "55"]
    on_slide.click()
    page.keyboard.type("Черновик")
    page.keyboard.press("Escape")
    assert on_slide.text_content() == "55 продаж" and not preview.locator("[data-le-edit=on]").count()
    assert page.get_by_role("textbox", name="Заголовок", exact=True).input_value() == "55 продаж"
    outline.nth(3).click()
    thesis = page.get_by_label("Тезис 1", exact=True)
    thesis.press("End")
    thesis.press("Enter")
    thesis.press_sequentially("Ещё")
    save_studio(page)
    deck = page.request.get(url).json()["deck"]
    assert deck["products"][0]["name"] == "Связь"
    assert deck["slides"][0]["data"]["headline"] == "Новая\nглава"
    assert deck["slides"][2]["data"]["headline"] == "55 продаж"
    assert deck["slides"][2]["data"]["metrics"][0]["value"] == "56"
    assert deck["slides"][2]["data"]["metrics"][1]["value"] == "55"
    assert deck["slides"][3]["data"]["highlights"] == ["Текст\nЕщё"]
    page.reload()
    outline.nth(1).click()
    assert heading.evaluate("el => getComputedStyle(el).fontStyle") == "italic"
    outline.nth(2).click()
    assert preview.locator(".ho-tag").all_text_contents() == ["Рост"]
    assert page.request.delete(url).ok
    page.close()
    print("PASS: independent chapter title, multiline editing, card fonts, intact words, cleared labels and editing on the slide", flush=True)


def check_transitions(browser, owner, base):
    session = owner.context.storage_state()
    page = browser.new_page(storage_state=session, reduced_motion="no-preference",
                            viewport={"width": 1366, "height": 768})
    page.set_default_timeout(10000)
    def hero(key):
        return {"id": key, "layout": "hero", "productId": None, "speakerNotes": "",
                "data": {"headline": key, "badge": "", "lead": "", "highlights": []}}
    quiz = {"id": "q", "question": "Столица Италии?", "options": ["Рим", "Милан"],
            "correctIndex": 0, "durationSec": 30, "productId": None}
    activity = dict(hero("quiz"), layout="interactive",
                    data={"interactiveType": "quiz", "interactiveId": "q", "headline": "Квиз"})
    slides = [hero("Intro"), activity, dict(hero("Cut"), design="juicy"), hero("Fast")]
    config = {"title": "Переходы", "products": [], "speakers": [], "polls": {},
              "quizzes": {"q": quiz}, "slides": slides}
    response = page.request.post(base + "/api/studio/decks/import-json", data={"config": config})
    assert response.ok
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    page.goto(base + "/studio/" + deck_id)
    page.get_by_text("Настройки презентации", exact=True).click()
    default = page.get_by_label("Переходы между слайдами")
    assert default.input_value() == "auto"
    default.select_option("fade")
    page.get_by_label("Длительность переходов").fill("1400")
    outline = page.locator(".le-slide-jump")
    outline.nth(2).click()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    individual = page.get_by_label("Переход на этот слайд")
    individual.select_option("off")
    outline.nth(3).click()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    individual.select_option("fade")
    page.get_by_label("Длительность перехода на слайд").fill("150")
    capture(page, "04-transitions")
    save_studio(page)
    page.reload()
    outline.first.click()
    deck = page.request.get(url).json()["deck"]
    assert deck["transitionMs"] == 1400
    assert [s.get("transitionMs") for s in deck["slides"]] == [None, None, 0, 150]
    click(page, "Ещё действия")
    page.get_by_role("menuitem", name=re.compile("Репетиция")).click()
    rehearsal = page.get_by_role("dialog", name="Репетиция презентации")
    forward = rehearsal.get_by_role("button", name="Вперёд →")
    def check_fade(container):
        pair = container.locator('[data-transition-ms="1400"]')
        pair.locator("> [inert]").wait_for()
        assert pair.evaluate("""el => {
            const [old, next] = el.children;
            return el.children.length === 2 && getComputedStyle(old).opacity === "1" &&
                next.getAnimations().some(a => a.effect.getTiming().duration === 1400)
        }""")
    forward.click()
    check_fade(rehearsal)
    forward.click()
    rehearsal.locator('[data-transition-ms="0"] .ho-frame[data-static]').wait_for()
    assert not rehearsal.locator("[inert]").count()
    forward.click()
    rehearsal.locator('[data-transition-ms="150"]').wait_for()
    rehearsal.locator("[inert]").wait_for(state="detached")
    page.keyboard.press("Escape")
    assert page.request.post(url + "/broadcast/start", data={}).ok
    stage = browser.new_page(reduced_motion="no-preference")
    stage.goto(base + "/stage/" + deck_id)
    reduced = create_page(browser)
    reduced.goto(base + "/stage/" + deck_id)
    director = browser.new_page(storage_state=session, reduced_motion="no-preference")
    director.goto(base + "/director/" + deck_id)
    click(director, "Показать")
    for screen in [stage, reduced]:
        screen.locator(".show-slide").get_by_text("Intro", exact=True).first.wait_for()
        screen.locator(".show-welcome").wait_for(state="detached")
    director.locator(".dc-thumb").nth(1).click()
    check_fade(stage.locator(".show-slide"))
    reduced.locator('.show-slide [data-transition-ms="0"] .act-style').wait_for()
    assert not reduced.locator(".show-slide [inert]").count()
    reduced.emulate_media(reduced_motion="no-preference")
    reduced.locator('.show-slide [data-transition-ms="1400"] .act-style').wait_for()
    assert not reduced.locator(".show-slide [inert]").count()
    stage.locator(".show-slide [inert]").wait_for(state="detached")
    stage.locator(".show-slide .act-style").wait_for()
    director.locator(".dc-thumb").nth(2).click()
    stage.locator('.show-slide [data-transition-ms="0"] .ho-frame[data-static]').wait_for()
    assert not stage.locator(".show-slide [inert]").count()
    assert page.request.post(url + "/broadcast/stop", data={}).ok
    for screen in [stage, reduced, director]:
        screen.close()
    page.reload()
    page.get_by_text("Настройки презентации", exact=True).click()
    default.select_option("off")
    outline.nth(3).click()
    page.get_by_role("tab", name="Оформление", exact=True).click()
    individual.select_option("auto")
    save_studio(page)
    reset = page.request.get(url).json()["deck"]
    assert reset["transitionMs"] == 0 and "transitionMs" not in reset["slides"][3]
    outline.nth(2).click()
    click(page, "Ещё действия")
    page.get_by_role("menuitem", name=re.compile("Репетиция")).click()
    forward.click()
    rehearsal.locator('[data-transition-ms="0"]').get_by_text("Fast", exact=True).first.wait_for()
    assert not rehearsal.locator("[inert]").count()
    assert page.request.delete(url).ok
    page.close()
    print("PASS: inherited transitions, instant cuts, custom timings, interrupted fades and reduced motion", flush=True)


def check_section_order(browser, owner, base):
    page = browser.new_page(storage_state=owner.context.storage_state(), reduced_motion="reduce",
                            viewport={"width": 1366, "height": 768})
    page.set_default_timeout(10000)
    products = [{"id": key, "name": name, "index": i, "code": f"{i:02}", "speakerIds": []}
                for i, (key, name) in enumerate([("a", "Финансы"), ("b", "Развитие")], 1)]
    def slide(key, group):
        return {"id": key, "layout": "hero", "productId": group, "speakerNotes": "",
                "data": {"headline": key, "badge": "", "lead": "", "highlights": []}}
    config = {"title": "Порядок разделов", "products": products, "speakers": [], "polls": {}, "quizzes": {},
              "slides": [slide("intro", None), slide("b1", "b"), slide("b2", "b"),
                         slide("slide-99-finale", None), slide("a1", "a")]}
    response = page.request.post(base + "/api/studio/decks/import-json", data={"config": config})
    assert response.ok
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    page.goto(base + "/studio/" + deck_id)
    outline = page.locator(".le-slide-jump")
    outline.first.wait_for()
    def verify(expected):
        titles = [item.splitlines()[0] for item in outline.all_inner_texts()]
        assert titles == [f"{i}. {name}" for i, name in enumerate(expected, 1)], titles
        assert page.locator(".le-studio-nav option").evaluate_all("items => items.map(el => el.value)") == expected
    original = ["intro", "a1", "b1", "b2", "slide-99-finale"]
    moved = ["intro", "b1", "b2", "a1", "slide-99-finale"]
    verify(original)
    page.get_by_title("Опустить раздел", exact=True).first.click()
    verify(moved)
    page.keyboard.press("Control+z")
    verify(original)
    page.keyboard.press("Control+Shift+z")
    verify(moved)
    capture(page, "04-sections")
    outline.nth(2).click()
    click(page, "Ещё действия")
    page.get_by_role("menuitem", name=re.compile("Репетиция")).click()
    rehearsal = page.get_by_role("dialog", name="Репетиция презентации")
    rehearsal.get_by_text("b2", exact=True).first.wait_for()
    rehearsal.get_by_role("button", name="Вперёд →").click()
    rehearsal.get_by_text("a1", exact=True).first.wait_for()
    page.keyboard.press("Escape")
    save_studio(page)
    page.reload()
    outline.first.wait_for()
    verify(moved)
    assert [s["id"] for s in page.request.get(url).json()["deck"]["slides"]] == moved
    assert page.request.delete(url).ok
    page.close()
    print("PASS: section order in Studio, undo, redo, rehearsal and reload", flush=True)


def check_collaboration(browser, owner, member, base):
    a, b = [browser.new_page(storage_state=user.context.storage_state(), reduced_motion="reduce",
                            viewport={"width": 1366, "height": 768}) for user in (owner, member)]
    for page in (a, b):
        page.set_default_timeout(10000)
        page.on("pageerror", lambda error: print("Studio error", error, flush=True))

    def slide(key):
        return {"id": key, "layout": "hero", "productId": key, "speakerNotes": "",
                "data": {"headline": key, "badge": "", "lead": "", "highlights": []}}

    products = [{"id": key, "name": key, "index": i, "code": f"{i:02}", "speakerIds": []}
                for i, key in enumerate(["first", "second", "third"], 1)]
    config = {"title": "Редакторы", "products": products, "speakers": [], "polls": {}, "quizzes": {},
              "slides": [slide(p["id"]) for p in products]}
    response = owner.request.post(base + "/api/studio/decks/import-json", data={"config": config})
    assert response.ok
    deck_id = response.json()["deck"]["id"]
    url = base + "/api/studio/decks/" + deck_id
    editor = base + "/studio/" + deck_id
    assert owner.request.put(url + "/share", data={"sharedWith": ["kate"], "isPublic": False}).ok
    a.goto(editor)
    b.goto(editor)
    for page in (a, b):
        page.locator('.studio-presence[data-peers="1"]').wait_for()

    def headline(page):
        return page.locator('label:text-is("Заголовок") + textarea').first

    left, right = headline(a), headline(b)
    expect(right).to_have_value("first")
    with a.expect_response(url + "/save") as ack:
        left.fill("Планы")
    delta = ack.value.json()
    edit = ack.value.request.post_data_json
    assert "deck" not in edit and edit["patch"] == [
        {"op": "set", "path": ["slides", "first", "data", "headline"], "value": "Планы"}]
    assert delta["deltaFrom"] == delta["version"] - 1
    assert [s["id"] for s in delta["deck"]["slides"]] == ["first"]
    expect(right).to_have_value("Планы")
    right.focus()
    right.evaluate("el => el.setSelectionRange(2, 2)")
    left.fill("Наши Планы")
    expect(right).to_have_value("Наши Планы")
    assert right.evaluate("el => el === document.activeElement && el.selectionStart === 7")
    # Force two POSTs based on the same revision, with edits at different offsets.
    held = []
    hold_next(b, url + "/save", held)
    with b.expect_request(url + "/save"):
        right.fill("Наши Планы!")
    # "Сохранено" may still be the label from before the edit, so wait for this save itself.
    with a.expect_response(url + "/save"):
        left.fill("Все Наши Планы")
    held.pop().continue_()
    for field in (left, right):
        expect(field).to_have_value("Все Наши Планы!")
    # Keeping focus and typing after submit must survive the acknowledgement.
    hold_next(a, url + "/save", held)
    with a.expect_request(url + "/save"):
        left.fill("Промежуточный текст")
    left.press("End")
    left.press("!")
    held.pop().continue_()
    expect(right).to_have_value("Промежуточный текст!")
    expect(left).to_have_value("Промежуточный текст!")
    # Commit the next POST, then drop just its response after another keystroke.
    hold_next(a, url + "/save", held)
    with a.expect_request(url + "/save"):
        left.fill("Промежуточный текст! 12")
    left.press("End")
    left.press("3")
    lost = held.pop()
    assert lost.fetch().ok
    lost.abort()
    expect(right).to_have_value("Промежуточный текст! 123", timeout=10000)
    expect(left).to_have_value("Промежуточный текст! 123")
    # Overlapping replacements must not silently overwrite the first writer.
    hold_next(b, url + "/save", held)
    with b.expect_request(url + "/save"):
        right.fill("Вариант Б")
    with a.expect_response(url + "/save"):
        left.fill("Вариант А")
    held.pop().continue_()
    expect(b.locator(".studio-conflict")).to_contain_text("Вариант А")
    b.locator(".studio-conflict button").last.click()
    expect(right).to_have_value("Вариант А")
    # Use a second tab's edit in the same slide, then undo only the local badge.
    badge = a.locator('label:text-is("Бейдж") + textarea').first
    badge.fill("Тест отмены")
    expect(b.locator('label:text-is("Бейдж") + textarea').first).to_have_value("Тест отмены")
    right.fill("Внешнее изменение")
    expect(left).to_have_value("Внешнее изменение")
    a.get_by_role("button", name="Отменить (Ctrl+Z)", exact=True).click()
    expect(badge).to_have_value("")
    expect(left).to_have_value("Внешнее изменение")
    expect(a.locator(".le-studio-actions")).to_contain_text("Сохранено")
    b.locator(".le-slide-jump").nth(1).click()
    right.fill("Второй слайд")
    left.fill("Первый слайд")
    expect(a.locator(".le-slide-jump").nth(1)).to_contain_text("Второй слайд")
    expect(b.locator(".le-slide-jump").first).to_contain_text("Первый слайд")
    expect(left).to_have_value("Первый слайд")
    expect(right).to_have_value("Второй слайд")
    b.locator(".cs-section-head > button").first.click()
    expect(b.locator(".le-slide-jump")).to_have_count(2)
    a.get_by_title("Опустить раздел", exact=True).first.click()
    expect(b.locator(".cs-section-head").first).to_contain_text("second")
    b.reload()
    expect(right).to_have_value("Второй слайд")
    expect(b.locator(".le-slide-jump")).to_have_count(2)
    expect(a.locator(".le-slide-jump")).to_have_count(3)
    a.reload()
    expect(left).to_have_value("Первый слайд")
    expect(a.locator(".le-slide-jump")).to_have_count(3)
    b.context.set_offline(True)
    right.fill("Сохранится после подключения")
    expect(b.locator(".le-studio-name")).to_contain_text("Нет связи")
    left.fill("Правка в сети")
    expect(a.locator(".le-studio-actions")).to_contain_text("Сохранено")
    b.context.set_offline(False)
    expect(b.locator(".studio-presence")).to_have_attribute("data-peers", "1", timeout=15000)
    expect(a.locator(".le-slide-jump").first).to_contain_text("Сохранится после подключения")
    expect(right).to_have_value("Сохранится после подключения")
    expect(left).to_have_value("Правка в сети")
    stored = owner.request.get(url).json()["deck"]["slides"]
    assert [s["data"]["headline"] for s in stored[:2]] == ["Сохранится после подключения", "Правка в сети"]
    # Keep B's edit in flight while A deletes that very slide. An unrelated
    # edit on B must survive, even after undo/redo and a fresh load on both tabs.
    b.locator(".le-slide-jump").last.click()
    expect(right).to_have_value("third")
    hold_next(b, url + "/save", held)
    with b.expect_request(url + "/save"):
        right.fill("Старая вкладка")
    b.get_by_label("Название презентации", exact=True).fill("Название от второго редактора")
    a.locator(".le-slide-jump").last.click()
    expect(left).to_have_value("third")
    a.once("dialog", lambda dialog: dialog.accept())
    with a.expect_response(url + "/save") as removed:
        a.locator('.le-studio-grid aside button[title="Удалить слайд"]').last.click()
    assert removed.value.ok
    deletion = removed.value.request.post_data_json
    assert "deck" not in deletion and deletion["patch"] == [{"op": "remove", "list": "slides", "id": "third"}]
    held.pop().continue_()
    expect(a.get_by_label("Название презентации", exact=True)).to_have_value("Название от второго редактора")
    expect(b.locator(".studio-conflict")).to_have_count(0)
    expect(b.locator(".le-studio-nav option")).to_have_count(2)
    b.get_by_role("button", name="Отменить (Ctrl+Z)", exact=True).click()
    expect(b.locator(".le-studio-nav option")).to_have_count(2)
    b.get_by_role("button", name="Повторить (Ctrl+Shift+Z)", exact=True).click()
    expect(b.locator(".le-studio-actions")).to_contain_text("Сохранено")
    for page in (a, b):
        page.reload()
        expect(page.locator(".le-studio-nav option")).to_have_count(2)
        expect(page.get_by_label("Название презентации", exact=True)).to_have_value("Название от второго редактора")
    final = owner.request.get(url).json()["deck"]
    assert [s["id"] for s in final["slides"]] == ["second", "first"]
    assert final["slides"] == stored[:2]
    print("PASS: field-only edits, explicit removal, stale save, undo and reload without resurrection", flush=True)
    assert owner.request.put(url + "/share", data={"sharedWith": [], "isPublic": False}).ok
    a.locator('.studio-presence[data-peers="0"]').wait_for()
    assert member.request.get(url).status == 403
    a.close()
    b.close()
    assert owner.request.delete(url).ok
    print("PASS: live editing, concurrent text, caret, in-flight typing, independent slides, reload and ACL", flush=True)


def check_team(browser, base, entry):
    owner = create_page(browser)
    owner.goto(entry.as_uri(), wait_until="commit")
    owner.wait_for_url(base + "/#bootstrap=*", wait_until="domcontentloaded")
    owner.locator("input[name=login]").wait_for(timeout=20000)
    owner.wait_for_load_state("networkidle")
    owner.locator("input[name=login]").fill("owner")
    owner.locator("input[name=displayName]").fill("Демо")
    owner.locator("input[name=password]").fill(secrets.token_urlsafe(24))
    click(owner, "Создать профиль")
    owner.get_by_role("button", name="Посмотреть, как соберутся 6 слайдов").wait_for()
    owner.goto(base + "/studio")
    onboard(owner)
    only_collaboration = os.getenv("CUESTAGE_TEST_COLLAB") == "1"
    if not only_collaboration:
        check_agent(owner, base)
        check_import_consent(owner, base)
        check_video_cover(owner, base)
        check_slide_text(browser, owner, base)
        check_transitions(browser, owner, base)
        check_picture_background(browser, owner, base)
        check_section_order(browser, owner, base)
        check_activity_studio(browser, owner, base)
    if os.getenv("CUESTAGE_TEST_ORIGINALS") == "1":
        check_live_originals(browser, owner, base)
    if os.getenv("CUESTAGE_TEST_IMPORT") == "1":
        check_import(owner, base)

    owner.goto(base + "/admin")
    click(owner, "Пригласить")
    owner.locator("input[name=displayName]").fill("Катя")
    owner.locator("input[name=login]").fill("kate")
    click(owner, "Создать ссылку")
    invite = owner.locator("#ts-output").input_value()
    assert invite.startswith(base + "/#invite=")
    click(owner, "Закрыть")
    member = create_page(browser, mobile=True)
    member.goto(invite, wait_until="networkidle")
    member.locator("input[name=password]").fill(secrets.token_urlsafe(24))
    click(member, "Принять приглашение")
    onboard(member)
    member.goto(base + "/admin")
    member.wait_for_url(base + "/")
    assert member.get_by_role("button", name="Пригласить").count() == 0
    check_collaboration(browser, owner, member, base)
    if only_collaboration:
        return

    check_admin(owner, member, base)

    # Use an ordinary member account to present and a fresh context to join.
    product = create_page(browser)
    product.context.add_cookies(member.context.cookies())
    product.goto(base + "/local?design=juicy", wait_until="networkidle")
    product.locator(".le-name").fill("Итоги регистрации")
    product.set_viewport_size({"width": 354, "height": 740})
    click(product, "Изменить текст слайда")
    title = product.locator(".le-field textarea").first
    original = title.input_value()
    product.keyboard.type("Growth")
    assert title.input_value() == "Growth"
    product.get_by_title("Отменить", exact=True).click()
    assert title.input_value() == original
    product.get_by_title("Повторить", exact=True).click()
    assert title.input_value() == "Growth"
    product.get_by_title("Отменить", exact=True).click()
    click(product, "Стиль")
    assert product.locator(".le-layouts .le-sample").count() == 4
    check_art(product, ".le-layouts")
    product.locator(".le-layouts button").filter(has_text="Раздел").click()
    product.locator(".le-stage .ho-section").wait_for(state="attached")
    product.locator(".le-layouts button").filter(has_text="Афиша").click()
    product.locator(".le-stage .ho-poster").wait_for(state="attached")
    capture(product, "03-layouts-mobile")
    product.set_viewport_size({"width": 1440, "height": 900})
    capture(product, "03-editor")
    product.locator(".le-thumbs button").nth(1).click()
    click(product, "Показ")
    if product.get_by_role("button", name="Со слайда 2").count():
        click(product, "Со слайда 2")
    product.locator(".le-show").wait_for()
    assert "2 / 6" in product.locator(".le-controls").inner_text()
    click(product, "Выйти из показа")
    product.locator(".le-thumbs button").first.click()
    click(product, "Стиль")
    product.locator(".le-panel button").filter(has_text="Big Bets").first.click()
    product.locator(".le-stage .ho-bets .ho-poster").wait_for()
    check_art(product, ".le-stage")
    # Keep the poster and exercise the full authoring path on the closing slide.
    product.locator(".le-thumbs button").nth(5).click()
    if not product.locator(".op-entry button").count():
        click(product, "Стиль")
    product.locator(".op-entry button").click()
    assert product.locator(".op-grid button").count() == 51
    product.get_by_label("Поиск макетов").fill("thanks")
    product.locator('.op-grid button[data-original="thanks"]').click()
    click(product, "Выбрать макет")
    product.locator(".op-fields").get_by_label("Подзаголовок", exact=True).fill("Обсудим результаты")
    product.locator('.le-stage [data-original="thanks"]').get_by_text("Обсудим результаты", exact=False).first.wait_for()
    product.locator('.le-stage [data-original="thanks"]').evaluate("""async slide => {
      await document.fonts.ready
      const title = slide.querySelector('[data-field="title"]').getBoundingClientRect()
      const label = slide.querySelector('[data-field="t3"]').getBoundingClientRect()
      if (title.bottom > label.top + 1) throw Error("Title overlaps caption")
    }""")
    capture(product, "03-original")
    product.locator(".le-thumbs button").first.click()
    product.locator(".le-send").click()
    click(product, "Отправить в Studio")
    product.wait_for_url("**/studio/*")
    product.get_by_role("button", name="Вещание").wait_for()
    deck_id = product.url.split("/")[-1]
    deck_api = base + "/api/studio/decks/" + deck_id
    result = product.request.get(deck_api).json()
    assert not result["meta"]["isPublic"]
    assert len(result["deck"]["quizzes"]) == 1
    assert result["deck"]["slides"][0]["designLayout"] == "poster"
    assert result["deck"]["slides"][5]["data"]["templateValues"]["t3"] == "Обсудим результаты"
    product.locator(".le-studio-mini .ho-poster").first.wait_for(state="attached")
    product.locator(".le-studio-mini .live-quiz").first.wait_for(state="attached")
    for slide in result["deck"]["slides"]:
        assert slide["design"] == "bets" and not slide.get("speakerNotes") and "comment" not in slide

    assert owner.request.get(deck_api).status == 403
    capture(product, "04-project")
    check_quiz_appearance(product, deck_api, result["deck"])
    click(product, "Вещание")
    product.get_by_role("button", name="Начать вещание").wait_for()
    # A QR pointing a phone to its own 127.0.0.1 is unusable.
    assert product.locator(".le-audience-invite svg").count() == 0
    assert product.get_by_role("link", name="Открыть как зритель").count() == 0
    click(product, "Начать вещание")
    audience_link = product.get_by_role("link", name="Открыть как зритель", exact=True)
    audience_link.wait_for()
    assert audience_link.get_attribute("href") == base + "/join/" + deck_id
    assert product.locator(".le-audience-invite svg").count() == 0
    console_link = product.get_by_role("link", name="Открыть пульт", exact=True)
    with product.expect_popup() as popup:
        console_link.click()
    product = popup.value
    product.get_by_role("button", name="Остановить вещание").wait_for()
    product.get_by_role("button", name="Пригласить зрителей").click()
    viewer_link = product.locator("dialog").get_by_role("link", name="Открыть как зритель")
    viewer_link.wait_for()
    assert viewer_link.get_attribute("href") == base + "/join/" + deck_id
    product.keyboard.press("Escape")
    guest = create_page(browser, mobile=True)
    stage = browser.new_page(viewport={"width":1512, "height":982}, device_scale_factor=2, reduced_motion="reduce")
    stage.set_default_timeout(10000)
    stage.goto(base + "/stage/" + deck_id)
    stage.locator(".show-toolbar").wait_for()
    check_sounds(product, stage)
    # A dropped first GET should recover without waiting for the 10 s offline timer.
    preview = base + "/api/decks/" + deck_id + "/public"
    dropped = []
    guest.route(preview, lambda route: route.continue_() if dropped else (dropped.append(1), route.abort("connectionreset")))
    with guest.expect_response(preview, timeout=5000) as preview_response:
        guest.goto(base + "/join/" + deck_id, wait_until="networkidle")
    assert preview_response.value.ok
    guest.set_viewport_size({"width": 354, "height": 740})
    guest.locator("#aud-name").fill("А")
    assert guest.get_by_role("button", name="Войти и участвовать").is_disabled()
    guest.locator("#aud-name").fill("Алексей")
    capture(guest, "06-join")
    click(guest, "Войти и участвовать")
    guest.get_by_text("Вы в зале").wait_for()
    guest.locator(".aud-reactions button").first.click()
    stage.locator(".reaction-float").first.wait_for()
    guest.locator(".aud-reactions button").first.evaluate("button => { for(let i=0;i<30;i++) button.click() }")
    expect(stage.locator(".reaction-float")).to_have_count(15)
    assert stage.locator(".stage-reactions").evaluate("""container => {
        const bounds=container.closest('.show-frame').getBoundingClientRect();
        const nodes=[...container.children], boxes=nodes.map(n=>n.getBoundingClientRect()).sort((a,b)=>a.left-b.left);
        return nodes.every(n=>getComputedStyle(n).filter==='none' && getComputedStyle(n).textShadow==='none')
          && boxes.every((box,i)=>box.left>bounds.left+bounds.width*.53 && box.right<=bounds.right &&
            box.bottom<=bounds.bottom && (!i || box.left>=boxes[i-1].right-1));
    }""")
    first_wave = stage.locator('.reaction-float').element_handles()
    stage.wait_for_function('nodes=>nodes.every(n=>!n.isConnected) && document.querySelectorAll(".reaction-float").length===15', arg=first_wave, timeout=4000)
    capture(guest, "06-ready")
    # The stage preloads slides behind a welcome overlay until the presenter opens the curtain.
    stage.locator(".show-welcome").wait_for()
    click(product, "Показать")
    stage.locator(".show-welcome").wait_for(state="detached")
    product.locator("button[data-layout=hero]").last.click()
    stage.locator('[data-original="thanks"]').get_by_text("Обсудим результаты", exact=False).first.wait_for()
    capture(stage, "05-original")
    # Non-scaling SVG strokes only broke during real playback (normal motion).
    stage.emulate_media(reduced_motion="no-preference")
    product.locator("button[data-layout=chart]").first.click()
    line = stage.locator(".ho-plot .ho-stroke").first
    line.wait_for()
    line.evaluate("""async path => {
      const svg = path.ownerSVGElement
      const effects = svg.getAnimations({subtree:true})
      if (!effects.some(effect => effect.animationName === "ho-draw")) throw Error("Missing chart animation")
      await Promise.all(effects.map(a => a.finished))
      if (getComputedStyle(path).strokeDasharray !== "none") throw Error("Broken line in broadcast")
      if (getComputedStyle(svg).clipPath !== "none") throw Error("Chart remains clipped")
      if (path.closest('.ho-plot').querySelectorAll('.ho-point').length !== 6) throw Error("Lost data")
    }""")
    capture(stage, "05-chart")
    for screen in (stage, product):
        screen.emulate_media(reduced_motion="no-preference")
        watch_quiz_entry(screen)
    product.locator("button[data-layout=interactive]").first.click()
    for screen in (stage, product):
        result = screen.evaluate("window.quizEntry")
        assert result == "ok", result
        check_live_background(screen, ".show-slide", "rgb(255, 244, 221)", "rgb(0, 0, 0)")
        screen.emulate_media(reduced_motion="reduce")
    capture(product, "05-console")
    click(product, "Запустить раунд")
    guest.get_by_text("Ответить можно один раз.").wait_for()
    capture(guest, "06-quiz")
    guest.locator(".aud-options button").nth(1).click()
    guest.get_by_text("Ответ принят.", exact=False).wait_for()
    guest.reload()
    guest.get_by_text("Ответ принят.", exact=False).wait_for()
    assert guest.locator(".aud-options button").nth(1).is_disabled()
    product.get_by_text("Ответов: 1", exact=True).first.wait_for()
    product.keyboard.press("ArrowRight")
    product.get_by_role("button", name="Вернуться к голосованию").wait_for()
    capture(product, "05-ongoing")
    click(product, "Вернуться к голосованию")
    click(product, "Закрыть приём")
    click(product, "Показать итоги")
    guest.get_by_text("Ваш ответ верный").wait_for()
    guest.get_by_text("Вы на 1-м месте").wait_for()
    guest.get_by_text("Всего баллов", exact=False).wait_for()
    guest.set_viewport_size({"width": 390, "height": 844})
    capture(guest, "06-rating")
    assert guest.evaluate("document.documentElement.scrollWidth <= innerWidth")
    stage.get_by_text("100%", exact=True).first.wait_for()
    guest.locator("nav button").nth(1).click()
    guest.locator("textarea").fill("Ч?")
    assert guest.get_by_role("button", name="Отправить вопрос").is_disabled()
    draft = "Как менялось число регистраций\nза неделю?"
    guest.locator("textarea").fill(draft)
    click(guest, "Посмотреть итоги")
    guest.locator("nav button").nth(1).click()
    assert guest.locator("textarea").input_value() == draft
    stage.emulate_media(reduced_motion="no-preference")
    click(guest, "Отправить вопрос")
    guest.get_by_text("Вопрос отправлен").wait_for()
    ticker = stage.locator(".qa-ticker")
    expect(ticker).to_contain_text(draft.replace("\n", " "))
    assert "Алексей" not in ticker.inner_text()
    position = ticker.locator("span").first.bounding_box()["x"]
    stage.wait_for_timeout(240)
    assert ticker.locator("span").first.bounding_box()["x"] < position
    capture(guest, "06-questions")
    product.locator(".dc-aside nav button").nth(1).click()
    click(product, "Показать экран вопросов")
    for page in [stage, product]:
        expect(page.locator(".qa-board")).to_contain_text(draft.replace("\n", " "))
        assert "Алексей" not in page.locator(".qa-board").inner_text()
    capture(stage, "05-qa-board")
    switch = product.get_by_role("switch", name="Бегущая строка")
    switch.click()
    ticker.wait_for(state="hidden")
    click(product, "Вернуться к слайду")
    stage.locator(".qa-board").wait_for(state="detached")
    stage.get_by_text("100%", exact=True).first.wait_for()
    switch.click()
    stage.emulate_media(reduced_motion="reduce")
    click(product, "На экран")
    stage.set_viewport_size({"width": 1280, "height": 720})
    # Both the 16:9 projection and the presenter preview must keep all answers visible.
    for page, root in [(stage, ".show-page"), (product, ".dc-screen")]:
        page.locator(root + " .show-question").wait_for()
        assert page.locator(root + " .show-question p").inner_text() == draft
        page.wait_for_function("""selector => {
          const host = document.querySelector(selector);
          const bounds = host.getBoundingClientRect();
          const question = host.querySelector('.show-question')?.getBoundingClientRect();
          const answers = Array.from(host.querySelectorAll('.live-answer'));
          const inside = r => r.width > 0 && r.height > 0 && r.top >= bounds.top - 1 &&
            r.bottom <= bounds.bottom + 1 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1;
          return question && inside(question) && answers.length === 3 && answers.every(answer => {
            const r = answer.getBoundingClientRect();
            return inside(r) && (r.bottom <= question.top || r.top >= question.bottom ||
              r.right <= question.left || r.left >= question.right);
          });
        }""", arg=root, timeout=5000)
    capture(stage, "05-stage")
    capture(product, "05-preview")
    click(product, "Убрать вопрос")
    stage.locator(".show-question").wait_for(state="hidden")
    product.set_viewport_size({"width": 1024, "height": 680})
    product.get_by_title("Отметить отвеченным").click()
    click(product, "Отвечено 1")
    capture(product, "05-moderation")
    product.get_by_title("Скрыть вопрос").click()
    click(product, "Скрыто 1")
    guest.locator("article").first.wait_for(state="hidden")
    product.set_viewport_size({"width": 1440, "height": 900})
    click(product, "Остановить вещание")
    product.locator("dialog").get_by_role("button", name="Остановить вещание").click()
    product.get_by_role("button", name="Начать вещание").wait_for()
    guest.locator(".aud-gate").wait_for()
    guest.get_by_text("Эфир завершён", exact=True).wait_for()
    capture(guest, "06-end")
    report_link = product.get_by_role("link", name="Посмотреть результаты")
    report_link.wait_for()
    assert report_link.get_attribute("href") == "/results/" + deck_id
    capture(product, "05-finished")

    product.goto(base + "/studio", wait_until="networkidle")
    more = product.get_by_role("button", name="Ещё · Итоги регистрации")
    more.wait_for()
    capture(product, "04-studio")
    more.click()
    click(product, "Результаты")
    product.wait_for_url(base + "/results/" + deck_id)
    product.get_by_text("1. Алексей", exact=True).first.wait_for()
    capture(product, "04-results")
    assert owner.request.get(base + "/api/decks/" + deck_id + "/export/json").status == 403
    for fmt in ["CSV", "JSON"]:
        with product.expect_download() as download:
            product.get_by_role("link", name=fmt, exact=True).click()
        assert "Алексей" in download.value.path().read_text(encoding="utf-8-sig")

    check_starters(product, base)
    owner.reload()
    owner.once("dialog", lambda d: d.accept())
    click(owner, "Закрыть доступ")
    owner.get_by_role("button", name="Вернуть доступ").wait_for()
    member.reload()
    member.get_by_role("button", name="Войти", exact=True).wait_for()
    assert product.request.get(deck_api).status == 401


def check_versions(browser, base, entry):
    page = create_page(browser)
    page.set_default_timeout(10000)
    token = re.search(r"#bootstrap=([\w-]+)", entry.read_text(encoding="utf-8")).group(1)
    api = page.request
    assert api.post(base + "/api/auth/bootstrap", data={
        "token": token, "login": "owner", "displayName": "Автор", "password": secrets.token_hex(16)
    }).ok
    for step in (1, 2, 3):
        assert api.post(base + "/api/onboarding/progress", data={"step": step}).ok
    url = base + "/api/studio/decks"
    deck_id = api.post(url, data={"title": "План запуска"}).json()["deck"]["id"]
    url += "/" + deck_id
    original = api.get(url).json()
    buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(api.get(url + "/package").body())) as source, zipfile.ZipFile(buf, "w") as out:
        deck = json.loads(source.read("deck.json"))
        deck["slides"][0]["data"]["headline"] = "Новый заголовок"
        deck["slides"][1]["speakerNotes"] = "Пропустить эту правку"
        out.writestr("deck.json", json.dumps(deck, ensure_ascii=False))
        out.writestr("manifest.json", source.read("manifest.json"))
    package = {"name": "agent.cuestage.zip", "mimeType": "application/zip", "buffer": buf.getvalue()}
    page.goto(base + "/studio/" + deck_id)
    dialog = page.get_by_role("dialog")

    def open_package():
        click(page, "Импорт")
        with page.expect_file_chooser() as picker:
            page.get_by_role("menuitem", name=re.compile("Обновить из")).click()
        picker.value.set_files(package)

    def open_history():
        click(page, "Ещё действия")
        page.get_by_role("menuitem", name=re.compile("История версий")).click()

    def click_and_reload(label):
        # The dialog closes before the editor is replaced by the loading screen and rebuilt.
        with page.expect_response(url):
            click(page, label)
        dialog.wait_for(state="hidden")
        expect(page.locator(".le-loading")).to_have_count(0)

    open_package()
    dialog.get_by_role("checkbox").nth(1).uncheck()
    click_and_reload("Применить изменения")
    result = api.get(url).json()
    assert result["deck"]["slides"][0]["data"]["headline"] == "Новый заголовок"
    assert result["deck"]["slides"][1] == original["deck"]["slides"][1]
    open_package()
    dialog.get_by_role("alert").wait_for()
    assert dialog.get_by_role("button", name="Применить изменения").is_disabled()
    dialog.get_by_role("button", name="Закрыть").click()
    open_history()
    dialog.get_by_role("radio").first.check()
    click_and_reload("Восстановить версию 1")
    restored = api.get(url).json()
    assert restored["version"] == 3 and restored["deck"] == original["deck"]
    # Hold autosave so the draft stays unsaved however long the menu takes.
    held = []
    page.route(url + "/save", lambda route: held.append(route))
    page.get_by_label("Название презентации", exact=True).fill("Локальная правка")
    open_history()
    assert dialog.get_by_role("button", name="Восстановить").is_disabled()
    assert api.get(url).json()["version"] == 3


def main(run_check=None):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    with tempfile.TemporaryDirectory(prefix="cuestage-browser-") as folder:
        entry = Path(folder, "Open CueStage.html")
        env = dict(os.environ, PORT=str(port), CUESTAGE_DEMO_DIR=folder)
        server = Popen(["node", "scripts/start-team.mjs"], cwd=ROOT, env=env)
        try:
            for _ in range(120):
                if entry.exists() and entry.stat().st_size:
                    break
                if server.poll() is not None:
                    raise RuntimeError("Demo server failed to start")
                time.sleep(0.1)
            assert entry.exists(), "Demo entry is missing"
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv("CUESTAGE_EXPORT_BROWSER"))
                try:
                    if run_check is not None:
                        run_check(browser, base, entry)
                        return
                    if os.getenv("CUESTAGE_TEST_VERSIONS") == "1":
                        check_versions(browser, base, entry)
                        print("PASS: selective package import, stale package, history and unsaved draft guard")
                        return
                    check_team(browser, base, entry)
                finally:
                    # Close the guest, projector and editor sessions before stopping Chrome.
                    for context in list(browser.contexts):
                        context.close()
                    browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)
    print("PASS: roles, MCP keys, layouts, mandatory demo, agent, editor, Studio, quiz, audience, stage, results, revocation")


if __name__ == "__main__":
    main()
