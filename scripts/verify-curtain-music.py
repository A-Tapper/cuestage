"""Upload a generated silent MP3 and check real stage playback and pause/resume."""
from pathlib import Path
import runpy
import secrets
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))


def check(browser, base, entry):
    page = checks.create_page(browser)
    page.goto(entry.as_uri(), wait_until='commit')
    page.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    page.locator('input[name=login]').fill('owner')
    page.locator('input[name=displayName]').fill('Демо')
    page.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(page, 'Создать профиль')
    checks.onboard(page)
    slide = dict(id='one', layout='canvas', productId=None, speakerNotes='', data=dict(elements=[]))
    config = dict(title='Music', slides=[slide], products=[], speakers=[], polls={}, quizzes={})
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config':config})
    assert response.ok, response.text()[:300]
    deck = response.json()['deck']['id']
    page.goto(base + '/studio/' + deck)

    def settings():
        page.get_by_text('Настройки презентации', exact=True).click()
        page.locator('summary').filter(has_text='Музыка заставки').click()

    settings()
    # MPEG-1 Layer III, 128 kbit/s, 44.1 kHz, empty side information and silent granules.
    track = (bytes.fromhex('fffb9000') + bytes(413)) * 100
    page.get_by_label('MP3 для заставки').set_input_files(dict(name='intro.mp3', mimeType='audio/mpeg', buffer=track))
    page.locator('.le-studio-opts input[type=range]').first.wait_for()
    volume = page.get_by_label('Громкость на экране')
    volume.focus()
    volume.press('ArrowRight')
    expect(volume).to_have_value('36')
    checks.save_studio(page)
    page.reload()
    settings()
    expect(volume).to_have_value('36')
    assert page.request.post(base + '/api/studio/decks/' + deck + '/broadcast/start', data={}).ok
    director = browser.new_page(storage_state=page.context.storage_state())
    director.set_default_timeout(12000)
    director.goto(base + '/director/' + deck)
    stage = browser.new_page()
    stage.set_default_timeout(12000)
    stage.goto(base + '/stage/' + deck)
    audio = stage.locator('.show-toolbar audio')
    audio.wait_for(state='attached')
    assert audio.evaluate('a=>a.paused && a.loop && a.volume===0.36')
    # A new broadcast starts with the curtain closed. count() does not wait, so never toggle on it.
    stage.locator('.show-welcome').wait_for()
    stage.mouse.move(400, 200)
    checks.click(stage, 'Включить музыку')

    def playing(on):
        stage.wait_for_function('on=>{const a=document.querySelector(".show-toolbar audio");return on ? !a.paused && a.currentTime>0 : a.paused}', arg=on)

    playing(True)

    def pressed(label, on):
        # Toggles send the opposite of what this director page shows, so let it catch up first.
        expect(director.get_by_role('button', name=label, exact=True)).to_have_attribute('aria-pressed', on)

    checks.click(director, 'Чёрный экран')
    playing(False)
    pressed('Чёрный экран', 'true')
    checks.click(director, 'Чёрный экран')
    playing(True)
    checks.click(director, 'Показать')
    playing(False)
    pressed('Заставка', 'false')
    checks.click(director, 'Заставка')
    playing(True)
    assert not director.locator('audio[loop]').count()
    stage.mouse.move(350, 240)
    checks.click(stage, 'Выключить музыку')
    with director.expect_popup() as opened:
        checks.click(director, 'Открыть экран')
    popup = opened.value
    expect(popup.locator('.show-frame')).to_be_visible()
    expect(popup.locator('.show-toolbar')).to_be_hidden()
    checks.click(director, 'Звуки')
    controls = director.locator('.dc-popup-audio')
    expect(controls).to_be_visible()
    # Force the first remote attempt to require a local gesture.
    popup.evaluate('''() => {
      const el = document.querySelector('.show-toolbar audio');
      el.play = () => Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
    }''')
    controls.get_by_text('Включить музыку').click()
    expect(controls.get_by_role('alert')).to_contain_text('Браузер')
    popup.evaluate("delete document.querySelector('.show-toolbar audio').play")
    popup.mouse.move(100, popup.evaluate('innerHeight - 4'))
    expect(popup.locator('.show-toolbar')).to_be_visible()
    popup.locator('.show-toolbar button[title^="Музыка"]').click()
    expect(controls.get_by_text('Выключить музыку')).to_be_visible()
    popup.keyboard.press('h')
    controls.get_by_text('Выключить музыку').click()
    popup.wait_for_function("document.querySelector('.show-toolbar audio').paused")
    controls.get_by_text('Включить музыку').click()
    popup.wait_for_function("!document.querySelector('.show-toolbar audio').paused")
    playing(False)
    controls.get_by_text('Включить звуки').click()
    expect(controls.get_by_text('Выключить звуки')).to_be_visible(timeout=12000)
    expect(director.locator('.dc-sound-status')).to_contain_text('Экран готов')
    controls.get_by_text('Выключить звуки').click()
    expect(controls.get_by_text('Включить звуки')).to_be_visible()
    expect(popup.locator('.show-toolbar')).to_be_hidden()
    popup.close()
    expect(controls).to_have_count(0)
    stage.mouse.move(375, 250)
    checks.click(stage, 'Включить музыку')
    print('PASS: popup audio, gesture fallback, panel controls and independent tab')
    checks.click(director, 'Настроить заставку')
    director.locator('.dc-settings summary').filter(has_text='Музыка заставки').click()
    director.get_by_label('Громкость на экране').press('ArrowRight')
    checks.click(director, 'Сохранить заставку')
    stage.wait_for_function('document.querySelector(".show-toolbar audio").volume===0.37')
    playing(True)
    director.locator('.dc-settings').get_by_role('button', name='Убрать', exact=True).click()
    checks.click(director, 'Сохранить заставку')
    expect(audio).to_have_count(0)
    print('PASS: MP3 upload, saved volume, playback, blackout, slides, curtain and removal')


if __name__ == '__main__':
    checks.main(check)
