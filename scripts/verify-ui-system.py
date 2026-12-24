"""Measure every product screen against the UI rules in DESIGN.md.

Starts a disposable server like verify-browser.py, or uses CUESTAGE_UI_BASE with
CUESTAGE_UI_LOGIN / CUESTAGE_UI_PASSWORD. CUESTAGE_UI_VERBOSE=1 lists violations.
"""
import os
import re
from pathlib import Path
import secrets
import socket
from subprocess import Popen
import sys
import tempfile
import time
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
RULES = ("R1", "R2", "R3", "R4", "R5", "R6")
# Allowed violations per screen.
BUDGET = {"R1": 0, "R2": 0, "R3": 0, "R4": 0, "R5": 0, "R6": 0}
SIZES = ((1366, 820), (390, 800))

MEASURE = r"""() => {
  const SKIP = '.le-studio-preview,.le-studio-mini,.stage-surface-root,iframe'
  const out = {R1: [], R2: [], R3: [], R4: [], R5: [], R6: []}
  const near = (v, list) => list.some(x => Math.abs(v - x) <= 1)
  const clear = c => c === 'transparent' || /^rgba\(.*,\s*0\)$|\/\s*0\)$/.test(c)
  const bordered = s => parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && !clear(s.borderTopColor)
  const painted = s => bordered(s) || !clear(s.backgroundColor) || s.backgroundImage !== 'none'
  const rect = el => el.getBoundingClientRect()
  const shown = el => {
    const r = rect(el)
    return r.width > 1 && r.height > 1 && !el.closest(SKIP) &&
      el.checkVisibility({opacityProperty: true, visibilityProperty: true})
  }
  const name = el => {
    const text = (el.innerText || el.getAttribute('aria-label') || el.title || el.placeholder || '').trim()
    return el.tagName.toLowerCase() + (el.classList[0] ? '.' + el.classList[0] : '') +
      ' "' + text.replace(/\s+/g, ' ').slice(0, 20) + '"'
  }
  const NOT_TEXT = ['checkbox', 'radio', 'range', 'color', 'file', 'hidden']
  const isControl = el => {
    if (el.matches('input')) return ['button', 'submit', 'reset'].includes(el.type) || !NOT_TEXT.includes(el.type)
    if (!el.matches('a')) return true
    const s = getComputedStyle(el)
    return s.display !== 'inline' && painted(s)
  }
  // A bare input inside a bordered wrapper (search with an icon): the wrapper is the field the user sees.
  const box = el => el.matches('input') && !painted(getComputedStyle(el)) &&
    bordered(getComputedStyle(el.parentElement)) ? el.parentElement : el

  const controls = [...document.querySelectorAll('button,a,select,input,textarea,summary')]
    .filter(el => shown(el) && isControl(el)).map(el => {
      const b = box(el), r = rect(b), s = getComputedStyle(b), parent = el.parentElement
      const raw = s.borderTopLeftRadius
      const radius = (raw.endsWith('%') && parseFloat(raw) >= 50) || parseFloat(raw) >= 999 ? 999 : parseFloat(raw) || 0
      const free = el.hasAttribute('data-ui-free')
      // A button around a thumbnail or a card is a row or a tile, not a control.
      const card = el.matches('button,a,summary') && (r.height > 60 || !!el.querySelector(SKIP))
      // A colour swatch is a small circle.
      const swatch = radius === 999 && Math.abs(r.width - r.height) <= 1 && r.height <= 48
      const area = el.matches('textarea')
      const rowIcon = el.matches('button') && !el.innerText.trim() &&
        !!el.closest('.le-row-btn,li,ul,ol,[role=list],[role=listitem]') && Math.min(r.width, r.height) >= 27.5
      const segment = parent.matches('[role=tablist],[role=group],[role=radiogroup],[role=toolbar]') ||
        near(rect(parent).height, [40])
      const row = r.width >= rect(parent).width - 4
      return {el, parent, r, radius, free, card, area, rowIcon, segment, row, swatch}
    })

  for (const c of controls) {
    const h = Math.round(c.r.height * 10) / 10
    // 44 is --ui-h-row: a full-width row of a settings card.
    const heightOk = near(h, [32, 40, 48]) || c.free || c.card || c.rowIcon || c.swatch || (c.area && h >= 39) ||
      (c.row && near(h, [44]))
    if (!heightOk) out.R1.push(name(c.el) + ' h=' + h)
    const radiusOk = near(c.radius, [8, 10, 14]) || c.free || c.card || c.swatch || (c.radius === 0 && (c.segment || c.row || c.el.matches('summary')))
    if (!radiusOk) out.R2.push(name(c.el) + ' r=' + c.radius)
  }
  const plain = controls.filter(c => !c.free && !c.card && !c.area)
  plain.forEach((a, i) => plain.slice(i + 1).forEach(b => {
    const centre = c => c.r.top + c.r.height / 2
    if (a.parent === b.parent && Math.abs(centre(a) - centre(b)) <= 4 && Math.abs(a.r.height - b.r.height) > 1)
      out.R3.push(name(a.el) + ' ' + Math.round(a.r.height) + ' / ' + name(b.el) + ' ' + Math.round(b.r.height))
  }))

  for (const el of [...document.querySelectorAll('summary')].filter(shown)) {
    const s = getComputedStyle(el), after = getComputedStyle(el, '::after')
    const native = s.listStyleType !== 'none' && s.display === 'list-item'
    const chevron = !['none', 'normal'].includes(after.content) &&
      ((after.maskImage || after.webkitMaskImage || 'none') !== 'none' || painted(after))
    if (native || !chevron) out.R4.push(name(el) + (native ? ' native marker' : ' no chevron'))
  }

  if (innerWidth <= 760) {
    const hits = new Set()
    for (const el of document.querySelectorAll('button,a[href],select,input,textarea,summary,[role=button],[role=tab]')) {
      if (el.type === 'hidden' || !shown(el)) continue
      const inline = el.matches('a') && getComputedStyle(el).display === 'inline' &&
        el.parentElement.textContent.trim() !== el.textContent.trim()
      if (inline) continue
      // A checkbox is pressed through its label.
      const target = el.matches('input[type=checkbox],input[type=radio]') ? el.closest('label') || el : box(el)
      if (hits.has(target) || target.hasAttribute('data-ui-free')) continue
      hits.add(target)
      const r = rect(target)
      if (Math.min(r.width, r.height) < 39.5) out.R5.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
    }
  }
  const wide = document.documentElement.scrollWidth
  if (wide > innerWidth + 1) out.R6.push('scrollWidth ' + wide + ' > ' + innerWidth)

  const distinct = values => [...new Set(values.map(Math.round))].sort((a, b) => a - b)
  return {out, controls: controls.length,
    heights: distinct(controls.map(c => c.r.height)), radii: distinct(controls.map(c => c.radius))}
}"""


def deck_config():
    def slide(layout, **data):
        return {"id": "ui-" + layout, "layout": layout, "productId": "p", "speakerNotes": "", "data": data}
    poll = {"id": "p", "productId": None, "question": "Куда поедем летом?", "options": ["Казань", "Пермь"]}
    return {"title": "Проверка интерфейса", "speakers": [], "quizzes": {}, "polls": {"p": poll},
            "products": [{"id": "p", "name": "Связь", "code": "01", "index": 1, "speakerIds": []}],
            "slides": [
                slide("hero", headline="Планы", badge="", lead="", highlights=["Первый", "Второй"]),
                slide("bento", headline="Расчёты", subtitle="Итоги года", items=[
                    {"tag": "Доход", "title": "Входящие", "value": "100", "detail": "За месяц"},
                    {"tag": "Расход", "title": "Исходящие", "value": "200", "detail": "За месяц"}]),
                slide("kpi", headline="Результат", metrics=[{"value": "55", "label": "Звонки", "delta": "Тренд"}]),
                slide("interactive", interactiveType="poll", interactiveId="p", headline="Опрос", subtitle="")]}


def sign_in(api, base, entry):
    if entry is None:
        login, password = os.environ["CUESTAGE_UI_LOGIN"], os.environ["CUESTAGE_UI_PASSWORD"]
        response = api.post(base + "/api/auth/login", data={"login": login, "password": password})
        assert response.ok, f"Login failed: {response.status}"
        return
    token = re.search(r"#bootstrap=([\w-]+)", entry.read_text(encoding="utf-8")).group(1)
    response = api.post(base + "/api/auth/bootstrap", data={
        "token": token, "login": "owner", "displayName": "Демо", "password": secrets.token_urlsafe(24)})
    assert response.ok, f"Bootstrap failed: {response.status}"
    for step in (1, 2, 3):
        assert api.post(base + "/api/onboarding/progress", data={"step": step}).ok


def open_screen(page, base, path, ready=None):
    page.goto(base + path)
    page.wait_for_load_state("networkidle")
    page.locator(ready or "button:visible, a:visible").first.wait_for()
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(500)
    actual = urlsplit(page.url).path
    assert actual == path, "redirected to " + actual
    assert not page.locator("main.cw").count(), "sign-in or onboarding shown instead"


def editor_states(page):
    """Yield (name, action) pairs; each action starts from a freshly loaded editor."""
    def sidebar(target):
        # On narrow screens the slide list and its bottom rows sit behind the structure button.
        toggle = page.get_by_role("button", name="Структура презентации", exact=True)
        if toggle.is_visible():
            toggle.click()
        target.click()

    yield "editor", lambda: None
    yield "editor: presentation", lambda: sidebar(page.get_by_text("Настройки презентации", exact=True))
    yield "editor: section", lambda: sidebar(page.locator('summary[title="Настройки раздела"]'))
    for tab in ("Оформление", "Суфлёр"):
        yield "editor: " + tab, lambda tab=tab: page.get_by_role("tab", name=tab, exact=True).click()


def measure_all(browser, state, base, deck_id):
    rows = []
    for width, height in SIZES:
        page = browser.new_page(storage_state=state, reduced_motion="reduce",
                                viewport={"width": width, "height": height})
        page.set_default_timeout(10000)

        def visit(name, path, ready=None, action=None):
            try:
                open_screen(page, base, path, ready)
                if action:
                    action()
                    page.wait_for_timeout(400)
                rows.append((name, width, page.evaluate(MEASURE), None))
            except Exception as error:
                rows.append((name, width, None, str(error).split("\n")[0][:160]))

        visit("home", "/")
        visit("studio", "/studio")
        for name, action in editor_states(page):
            visit(name, "/studio/" + deck_id, ".le-studio-preview", action)
        visit("agent", "/agent")
        visit("admin", "/admin")
        page.close()
    return rows


def report(rows):
    line = "{:<22} {:>5} {:>8} {:>7} {:>5}" + " {:>4}" * len(RULES)
    print(line.format("screen", "width", "controls", "heights", "radii", *RULES))
    failures = []
    for name, width, data, error in rows:
        if error:
            print(f"{name:<22} {width:>5} NOT LOADED: {error}")
            if os.getenv('GITHUB_ACTIONS'):
                print(f'::error::{name}@{width} not loaded: {error}')
            failures.append(f"{name}@{width} not loaded")
            continue
        counts = [len(data["out"][rule]) for rule in RULES]
        if os.getenv('GITHUB_ACTIONS'):
            for rule, count in zip(RULES, counts):
                if count > BUDGET[rule]:
                    print(f"::error::{name}@{width} {rule}: {data['out'][rule][:3]}")
        print(line.format(name, width, data["controls"], len(data["heights"]), len(data["radii"]), *counts))
        failures += [f"{name}@{width} {rule}={count}" for rule, count in zip(RULES, counts) if count > BUDGET[rule]]
    if os.getenv("CUESTAGE_UI_VERBOSE") == "1":
        for name, width, data, error in rows:
            if error:
                continue
            print(f"\n== {name} @ {width}: heights {data['heights']}, radii {data['radii']}")
            for rule in RULES:
                for item in data["out"][rule][:12]:
                    print(f"  {rule} {item}")
    totals = ", ".join(f"{rule}={sum(len(d['out'][rule]) for _, _, d, e in rows if not e)}" for rule in RULES)
    if failures:
        print(f"FAIL: {len(failures)} over budget ({totals}): " + "; ".join(failures[:8]))
        return 1
    print(f"PASS: {len(rows)} screens within budget ({totals})")
    return 0


def run_checks(base, entry):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CUESTAGE_EXPORT_BROWSER"))
        try:
            context = browser.new_context()
            api = context.request
            sign_in(api, base, entry)
            response = api.post(base + "/api/studio/decks/import-json", data={"config": deck_config()})
            assert response.ok, response.text()[:300]
            deck_id = response.json()["deck"]["id"]
            try:
                return report(measure_all(browser, context.storage_state(), base, deck_id))
            finally:
                if not api.delete(base + "/api/studio/decks/" + deck_id).ok:
                    print("Could not delete the test deck " + deck_id)
        finally:
            browser.close()


def main():
    external = os.getenv("CUESTAGE_UI_BASE")
    if external:
        return run_checks(external.rstrip("/"), None)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="cuestage-ui-") as folder:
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
            return run_checks(f"http://127.0.0.1:{port}", entry)
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    sys.exit(main())
