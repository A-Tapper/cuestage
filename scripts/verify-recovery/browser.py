"""Run after the team build. Uses a throwaway localhost server and temporary DB."""
from pathlib import Path
from types import SimpleNamespace
import re
import runpy
import secrets
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).parents[1] / 'verify-browser.py')))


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
    studio.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(studio, 'Создать профиль')
    checks.onboard(studio)
    config = dict(title='Recovery', products=[], speakers=[], polls={}, quizzes={}, slides=[
        dict(id=name, productId=None, layout='hero', speakerNotes='',
             data=dict(headline=name, subtitle='', highlights=[])) for name in ['One', 'Two']])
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
    print('PASS: HTTP probe, connected screen, offline lock, diagnostics, frozen blackout and resync')


if __name__ == '__main__':
    checks.main(check)
