"""Exercise the local winter library with existing non-musical MP3 effects, not songs."""
from pathlib import Path
import runpy
import secrets
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))
clips = Path(__file__).resolve().parents[1] / 'apps/web/src/interactive/modules/sounds/clips'


def check(browser, base, entry):
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    context.set_default_timeout(10000)
    d = context.new_page()
    d.goto(entry.as_uri(), wait_until='commit')
    d.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    d.locator('input[name=login]').fill('owner')
    d.locator('input[name=displayName]').fill('Демо')
    d.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(d, 'Создать профиль')
    checks.onboard(d)
    slide = dict(id='one', layout='canvas', productId=None, speakerNotes='', data=dict(elements=[]))
    config = dict(title='Winter music', slides=[slide], products=[], speakers=[], polls={}, quizzes={})
    response = d.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck = response.json()['deck']['id']
    assert d.request.post(base + '/api/studio/decks/' + deck + '/broadcast/start', data={}).ok
    d.goto(base + '/director/' + deck)
    checks.click(d, 'Новый год')
    panel = d.locator('.winter-music')
    expect(panel.get_by_role('button', name='Добавить MP3')).to_be_enabled()
    panel.get_by_label('Зимние MP3').set_input_files([clips / 'applause.mp3', clips / 'crickets.mp3'])
    expect(panel.locator('option')).to_have_count(2)
    checks.click(d, 'Заметки')
    checks.click(d, 'Новый год')
    expect(panel.locator('option')).to_have_count(2)
    panel.locator('select').select_option(label='crickets.mp3')
    with d.expect_popup() as opened:
        checks.click(d, 'Открыть экран')
    stage = opened.value
    stage.locator('.show-frame').wait_for()
    stage.set_default_timeout(10000)
    if d.locator('button[title="Заставка"]').get_attribute('aria-pressed') == 'true':
        checks.click(d, 'Показать')
    checks.click(d, 'Снег')
    play = panel.get_by_role('button', name='Запустить трек')
    stop = panel.get_by_role('button', name='Стоп')
    expect(play).to_be_enabled()
    audio = stage.locator('.winter-output')
    expect(audio).to_have_count(1)
    assert audio.evaluate('a=>a.paused && !a.src')
    audio.evaluate('a=>{a.play=()=>Promise.reject(new DOMException("Gesture", "NotAllowedError"))}')
    play.click()
    expect(panel.get_by_role('status')).to_contain_text('Браузер ждёт')
    audio.evaluate('a=>{delete a.play}')
    stage.keyboard.press('h')
    checks.click(stage, 'Разрешить музыку')
    stage.keyboard.press('h')

    def playing(name):
        expect(panel.get_by_role('status')).to_contain_text('Играет: ' + name)
        stage.wait_for_function('''() => {
          const a = document.querySelector('.winter-output');
          return a && a.loop && !a.paused && a.currentTime > 0;
        }''')
        expect(stage.locator('.show-toolbar')).to_be_hidden()

    playing('crickets.mp3')
    assert d.locator('audio[loop]').count() == 0
    panel.get_by_label('Громкость зимней музыки').press('ArrowRight')
    stage.wait_for_function("document.querySelector('.winter-output').volume === 0.26")
    second = d.context.new_page()
    second.goto(stage.url)
    second.locator('.show-frame').wait_for()
    panel.locator('select').select_option(label='applause.mp3')
    play.click()
    playing('applause.mp3')
    expect(second.locator('.winter-output')).to_have_count(0)
    second.close()
    stop.click()
    stage.wait_for_function("document.querySelector('.winter-output').paused && !document.querySelector('.winter-output').src")
    checks.click(d, 'Снег')
    expect(audio).to_have_count(0)
    d.locator('.winter-cue').first.click()
    play.click()
    playing('applause.mp3')
    checks.click(d, 'Чёрный экран')
    expect(audio).to_have_count(0)
    checks.click(d, 'Чёрный экран')
    expect(audio).to_have_count(1)
    assert audio.evaluate('a=>a.paused && !a.src')
    play.click()
    playing('applause.mp3')
    checks.click(d, 'Заставка')
    expect(audio).to_have_count(0)
    panel.get_by_label('Убрать трек из списка').click()
    expect(panel.locator('option')).to_have_count(1)
    print('PASS: local MP3 library, snow, gesture, volume, popup lock, switch, stop, scene, blackout and curtain')


if __name__ == '__main__':
    checks.main(check)
