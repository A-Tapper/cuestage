"""Run after the team build. Uses a throwaway localhost server and temporary DB."""
from pathlib import Path
from types import SimpleNamespace
import re
import runpy
import secrets
import sqlite3
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).parents[1] / 'verify-browser.py')))
servers = []
start = checks.Popen


def launch(*args, **kwargs):
    # Keep the launch arguments: the restart check needs the same port and database.
    servers.append((start(*args, **kwargs), args, kwargs))
    return servers[-1][0]


checks.main.__globals__['Popen'] = launch


def stop(server):
    server.terminate()
    server.wait(timeout=10)


def next_slide(director, stage, text):
    director.get_by_role('button', name='Вперёд', exact=True).click()
    expect(stage.locator('.show-slide')).to_contain_text(text)


def check_restart(director, stage):
    director.locator('.dc-controls').get_by_role('button', name='Показать', exact=True).click()
    expect(stage.locator('.show-slide')).to_contain_text('One')
    pages = {'.show-page': stage, '.dc': director}
    for selector, page in pages.items():
        page.evaluate("""selector => {
          window.shown = document.querySelector(selector);
          window.gates = 0;
          new MutationObserver(() => {if (document.querySelector('.show-gate')) window.gates++;})
            .observe(document.body, {childList:true, subtree:true});
        }""", selector)
    server, args, kwargs = servers[-1]
    stop(server)
    # Longer than the 10 s after which useRoom replaces the socket.
    for _ in range(13):
        stage.wait_for_timeout(1000)
        expect(stage.locator('.show-alert')).to_contain_text('Связь прервалась')
        expect(stage.locator('.show-slide')).to_contain_text('One')
    server = start(*args, **kwargs)
    try:
        expect(stage.locator('.show-alert')).to_be_hidden(timeout=25000)
        expect(director.locator('.dc-work')).to_have_js_property('disabled', False, timeout=25000)
        next_slide(director, stage, 'Two')
        for selector, page in pages.items():
            assert page.evaluate('[shown.isConnected, gates]') == [True, 0], selector
    except BaseException:
        stop(server)
        raise
    print('PASS: a 13 s server restart keeps the slide and the console mounted, then the stage follows', flush=True)
    return server


def expire(entry):
    with sqlite3.connect(entry.parent / 'team.sqlite', timeout=10) as db:
        assert db.execute('DELETE FROM team_sessions').rowcount


def sign_in(page, password):
    dialog = page.get_by_role('dialog', name='Вход в CoreStudio')
    dialog.locator('input[name=login]').fill('owner')
    dialog.locator('input[name=password]').fill(password)
    dialog.get_by_role('button', name='Войти', exact=True).click()
    expect(dialog).to_have_count(0)


def check_session(browser, base, entry, studio, director, stage, deck, password):
    studio.goto(base + '/studio/' + deck)
    field = studio.locator('#ep-hero-headline')
    expect(field).to_have_value('One')
    title = studio.title()
    field.evaluate('el => {window.editor = el}')
    director.evaluate("window.shown = document.querySelector('.dc')")
    expire(entry)
    with studio.expect_response(lambda r: r.url.endswith('/save')) as rejected:
        field.fill('Typed after the session ended')
    assert rejected.value.status == 401
    for page in [studio, director]:
        page.evaluate("dispatchEvent(new Event('focus'))")
        expect(page.get_by_role('dialog', name='Вход в CoreStudio')).to_be_visible()
        page.keyboard.press('Escape')
        page.keyboard.press('Escape')
        expect(page.get_by_role('dialog', name='Вход в CoreStudio')).to_be_visible()
    checks.capture(studio, 'session-ended')
    assert studio.evaluate('editor.isConnected')
    expect(field).to_have_value('Typed after the session ended')
    assert director.evaluate('shown.isConnected')

    sign_in(studio, password)
    assert studio.title() == title
    expect(studio.locator('.le-studio-actions')).to_contain_text('Сохранено', timeout=10000)
    assert studio.evaluate('editor.isConnected')
    saved = studio.request.get(base + '/api/studio/decks/' + deck).json()['deck']['slides'][0]
    assert saved['data']['headline'] == 'Typed after the session ended', saved
    sign_in(director, password)
    expect(director.locator('.dc-work')).to_have_js_property('disabled', False, timeout=15000)
    assert director.evaluate('shown.isConnected')
    director.get_by_role('button', name='Назад', exact=True).click()
    expect(stage.locator('.show-slide')).to_contain_text('Typed after the session ended')
    print('PASS: an ended session keeps the editor and the console under the sign-in dialog', flush=True)

    # A sign-out in another tab makes the server close the sockets; the author must come back online.
    presence = studio.locator('.studio-presence')
    expect(presence).to_have_text('@owner')
    assert studio.request.post(base + '/api/auth/logout', data={}).ok
    expect(presence).to_contain_text('Подключение')
    studio.evaluate("dispatchEvent(new Event('focus'))")
    sign_in(studio, password)
    expect(presence).to_have_text('@owner')

    # Somebody else signs in on the same computer.
    invited = studio.request.post(base + '/api/admin/users', data={'login': 'guest', 'displayName': 'Гость', 'role': 'member'})
    assert invited.ok, invited.text()
    other = browser.new_context()
    accepted = other.request.post(base + '/api/auth/accept', data={'token': invited.json()['token'], 'password': password})
    assert accepted.ok, accepted.text()
    for step in (1, 2, 3):
        assert other.request.post(base + '/api/onboarding/progress', data={'step': step}).ok
    other.close()
    expire(entry)
    studio.evaluate("""() => {
      window.stale = true;
      sessionStorage.setItem('annual_studio_ai_cfg', '{"apiKey":"previous"}');
      dispatchEvent(new Event('focus'));
    }""")
    dialog = studio.get_by_role('dialog', name='Вход в CoreStudio')
    dialog.locator('input[name=login]').fill('guest')
    dialog.locator('input[name=password]').fill(password)
    dialog.get_by_role('button', name='Войти', exact=True).click()
    studio.wait_for_function('!window.stale')
    expect(studio.get_by_role('dialog', name='Вход в CoreStudio')).to_have_count(0)
    assert studio.evaluate("sessionStorage.getItem('annual_studio_ai_cfg')") is None

    studio.goto(base + '/')
    studio.evaluate("sessionStorage.setItem('annual_studio_ai_cfg', '{\"apiKey\":\"mine\"}')")
    studio.get_by_role('button', name='Меню и профиль').click()
    studio.get_by_role('button', name='Выйти', exact=True).click()
    expect(studio.get_by_role('heading', name='Вход в CoreStudio')).to_be_visible()
    expect(studio.locator('dialog')).to_have_count(0)
    assert studio.evaluate("sessionStorage.getItem('annual_studio_ai_cfg')") is None
    print('PASS: another account reloads the page, sign-out forgets the personal AI key', flush=True)


def interrupt(page):
    # Browser offline emulation alone doesn't always close an established WS.
    page.context.set_offline(True)
    page.evaluate('window.roomSocket.close()')


def check(browser, base, entry):
    studio = checks.create_page(browser)
    studio.goto(entry.as_uri(), wait_until='commit')
    studio.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    studio.locator('input[name=login]').fill('owner')
    studio.locator('input[name=displayName]').fill('Демо')
    password = secrets.token_urlsafe(24)
    studio.locator('input[name=password]').fill(password)
    checks.click(studio, 'Создать профиль')
    checks.onboard(studio)
    config = dict(title='Recovery', products=[], speakers=[], polls={}, quizzes={}, slides=[
        dict(id=name, productId=None, layout='hero', speakerNotes='',
             data=dict(headline=name, badge='', lead='', highlights=[])) for name in ['One', 'Two']])
    result = studio.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert result.ok
    deck = result.json()['deck']['id']
    assert studio.request.post(base + '/api/studio/decks/' + deck + '/broadcast/start', data={}).ok

    director = browser.new_page(storage_state=studio.context.storage_state())
    stage = browser.new_page()
    for page in [director, stage]:
        page.add_init_script('''window.WebSocket = class extends WebSocket {
          constructor(...args) {super(...args); if (this.url.includes('/socket.io/')) window.roomSocket = this;}
        };''')
        page.set_default_timeout(12000)
    director.goto(base + '/director/' + deck)
    stage.goto(base + '/stage/' + deck)
    stage.locator('.show-welcome').wait_for()
    status = director.locator('button.dc-status')
    expect(status).to_have_attribute('data-live', 'true')
    expect(director.locator('.dc-report')).to_have_attribute('href', '/results/' + deck)
    status.click()
    panel = director.get_by_role('dialog', name='Диагностика эфира')
    expect(panel).to_contain_text(re.compile(r'Ответ сервера \(HTTP\)\s*\d+ мс'))
    expect(panel).to_contain_text(re.compile(r'Экраны показа\s*1'))
    interrupt(director)
    expect(panel).to_contain_text('Восстанавливаем связь')
    expect(director.locator('.dc-work')).to_have_js_property('disabled', True)
    director.context.set_offline(False)
    expect(panel).to_contain_text('Связь восстановлена', timeout=15000)
    expect(director.locator('.dc-work')).to_have_js_property('disabled', False)
    panel.get_by_role('button', name='Закрыть').click()

    pause = director.locator('button[title^="Чёрный экран"]')
    pause.click()
    screen = stage.locator('.show-blackout')
    expect(screen).to_be_visible()
    interrupt(stage)
    expect(stage.locator('.show-alert')).to_contain_text('Связь прервалась')
    pause.click()
    # The old retry mechanism removed the last frame on every fresh socket.
    stage.evaluate('window.failedSocket = window.roomSocket')
    stage.get_by_role('button', name='Повторить', exact=True).click()
    stage.wait_for_function('window.failedSocket !== window.roomSocket && window.roomSocket.readyState === WebSocket.CLOSED')
    expect(screen).to_be_visible()
    stage.context.set_offline(False)
    expect(stage.locator('.show-alert')).to_be_hidden(timeout=15000)
    expect(screen).to_be_hidden()
    expect(stage.locator('.show-welcome')).to_be_visible()
    print('PASS: HTTP probe, connected screen, offline lock, diagnostics, frozen blackout and resync', flush=True)
    server = check_restart(director, stage)
    try:
        check_session(browser, base, entry, studio, director, stage, deck, password)
    finally:
        stop(server)


if __name__ == '__main__':
    checks.main(check)
