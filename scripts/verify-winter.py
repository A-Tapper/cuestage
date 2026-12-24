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
        if name != 'flight':
            locator.evaluate('''async el => Promise.all(el.getAnimations({subtree:true})
                .filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{})))''')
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
    stage.emulate_media(reduced_motion='no-preference')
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
    expect(a.locator('.winter-phone p')).to_have_css('color', 'rgb(255, 255, 255)')
    capture(a.locator('body'), 'phone')
    a.reload()
    checks.click(a, 'Открыть подарок')
    expect(a.locator('.winter-phone p')).to_have_text(prediction)
    scene('Спасибо команде', 'thanks')
    expect(art.locator('.wa-names')).to_contain_text('Аня')
    b = join('Борис')
    expect(art.locator('.wa-names')).to_contain_text('Борис')
    expect(d.locator('.wa-names')).to_contain_text('Борис')
    expect(a.locator('body')).not_to_contain_text('Борис')
    capture(art, 'names')
    d.locator('.winter-cue').filter(has_text='Созвездие команды').click()
    expect(art.locator('[data-star]')).to_have_count(2)
    expect(art.locator('polygon')).to_have_count(1)
    stage.wait_for_timeout(4100)
    checks.click(b, 'Зажечь мою звезду')
    expect(art).to_contain_text('СЕЙЧАС СИЯЕТ')
    expect(art).to_contain_text('Борис')
    capture(art, 'stars')
    d.locator('.winter-cue').filter(has_text='Финальные титры').click()
    expect(art).to_contain_text('Аня')
    expect(art).to_contain_text('Борис')
    expect(a.locator('body')).not_to_contain_text('Борис')
    stage.wait_for_timeout(6200)
    capture(art, 'credits')
    expect(art).to_contain_text('каждому!', timeout=16500)
    capture(art, 'credits-end')
    d.locator('.winter-cue').filter(has_text='Финальные титры').click()
    expect(art).to_contain_text('ролях')
    scene('Зажжём ёлку', 'tree')
    if os.getenv('WINTER_DEMO'):
        stage.clock.install()
    checks.click(a, 'Зажечь огонёк')
    expect(art.locator('.wa-flight')).to_contain_text('Аня')
    expect(d.locator('.wa-flight')).to_contain_text('Аня')
    expect(art.locator('.wa-travel')).to_have_css('animation-name','wa-travel')
    expect(d.locator('.wa-travel')).to_have_css('animation-name','none')
    expect(art.locator('.wa-flash')).to_have_css('animation-name','wa-flash')
    capture(art, 'flight')
    if os.getenv('WINTER_DEMO'):
        from PIL import Image
        from io import BytesIO
        stage.clock.pause_at(stage.evaluate('Date.now()+100') / 1000)
        frames = []
        for ms in range(0,2000,80):
            if ms == 1520:
                stage.clock.fast_forward(int(1550 - elapsed))
            if not ms:
                elapsed = art.locator('.wa-travel').evaluate('el=>el.getAnimations()[0].currentTime')
            art.evaluate('''(el,t)=>el.getAnimations({subtree:true}).forEach(a=>{
                a.pause();a.currentTime=a.effect.target.closest('.wa-flight') ? t : t+2400
            })''',ms)
            frames.append(Image.open(BytesIO(art.screenshot())).convert('RGB'))
        frames[0].save(os.environ['WINTER_DEMO'],save_all=True,append_images=frames[1:],duration=[80]*24+[850],loop=0)
        stage.clock.resume()
    expect(art.locator('.wa-flight')).to_have_count(0)
    expect(art).to_contain_text('1 огонёк')
    a.reload()
    expect(a.locator('.winter-phone')).to_contain_text('Твой огонёк')
    checks.click(b, 'Зажечь огонёк')
    expect(art.locator('.wa-flight')).to_contain_text('Борис')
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
