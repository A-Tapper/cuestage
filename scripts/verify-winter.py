"""Exercise the shared holiday scenes in a clean popup and independent phone contexts."""
from pathlib import Path
import runpy
import secrets
import os
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))


def capture(locator, name):
    if os.getenv('WINTER_SHOTS'):
        locator.screenshot(path=str(Path(os.environ['WINTER_SHOTS']) / (name + '.png')))


def check(browser, base, entry):
    d = checks.create_page(browser)
    d.goto(entry.as_uri(), wait_until='commit')
    d.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    d.locator('input[name=login]').fill('owner')
    d.locator('input[name=displayName]').fill('Демо')
    d.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(d, 'Создать профиль')
    checks.onboard(d)
    quiz = dict(id='q', productId=None, question='Куда поедем?', options=['Казань', 'Иркутск'], correctIndex=1, durationSec=90)
    slide = dict(id='one', layout='interactive', productId=None, speakerNotes='',
                 data=dict(interactiveType='quiz', interactiveId='q', headline='Квиз', subtitle=''))
    config = dict(title='Core', slides=[slide], products=[], speakers=[], polls={}, quizzes={'q': quiz})
    response = d.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck = response.json()['deck']['id']
    assert d.request.post(base + '/api/studio/decks/' + deck + '/broadcast/start', data={}).ok
    d.goto(base + '/director/' + deck)
    with d.expect_popup() as popup:
        checks.click(d, 'Открыть экран')
    stage = popup.value
    stage.set_viewport_size({'width': 960, 'height': 540})
    stage.locator('.show-frame').wait_for()
    art = stage.locator('.wa-art')
    expect(art).to_have_count(0)
    checks.click(d, 'Новый год')
    checks.click(d, 'Снег')

    def join(name):
        phone = browser.new_page(viewport={'width': 360, 'height': 760})
        phone.goto(base + '/join/' + deck)
        phone.locator('#aud-name').fill(name)
        checks.click(phone, 'Войти и участвовать')
        return phone

    def scene(label, shot):
        d.locator('.winter-cue').filter(has_text=label).click()
        expect(d.locator('.winter-cue[aria-pressed=true]')).to_contain_text(label)
        expect(art).to_contain_text({'gift':'предсказание','thanks':'каждому','tree':'вместе','final':'2027'}[shot])
        expect(stage.locator('.show-toolbar')).to_be_hidden()
        capture(art, shot)

    a = join('Аня')
    scene('Предсказания', 'gift')
    checks.click(a, 'Открыть подарок')
    prediction = a.locator('.winter-phone p').inner_text()
    capture(a.locator('body'), 'phone')
    a.reload()
    checks.click(a, 'Открыть подарок')
    expect(a.locator('.winter-phone p')).to_have_text(prediction)
    scene('Спасибо команде', 'thanks')
    scene('Зажжём ёлку', 'tree')
    checks.click(a, 'Зажечь огонёк')
    expect(art).to_contain_text('1 огонёк')
    a.reload()
    expect(a.locator('.winter-phone')).to_contain_text('Твой огонёк')
    b = join('Борис')
    checks.click(b, 'Зажечь огонёк')
    expect(art).to_contain_text('2 огонька')
    capture(d.locator('body'), 'director')
    pause = d.locator('button[title^="Чёрный экран"]')
    pause.click()
    expect(art).to_have_count(0)
    pause.click()
    expect(art).to_contain_text('2 огонька')
    scene('Зажечь звезду', 'final')
    for p in (a, b):
        expect(p.locator('.winter-phone')).to_contain_text('2027 годом')
    checks.click(d, 'Сбросить огоньки')
    checks.click(d, 'Погасить')
    expect(d.locator('.winter-panel')).to_contain_text('Огоньков: 0')
    checks.click(d, 'Вернуться к слайду')
    expect(art).to_have_attribute('aria-hidden', 'true')
    checks.click(d, 'Снег')
    expect(art).to_have_count(0)
    checks.click(d, 'Запустить раунд')
    expect(d.locator('.winter-cue').first).to_be_disabled()
    a.locator('.aud-options button').first.click()
    a.get_by_text('Ответ принят.', exact=False).wait_for()
    print('PASS: winter scenes, prediction, reconnect, late join, blackout, reset, quiz')


if __name__ == '__main__':
    checks.main(check)
