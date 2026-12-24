"""Exercise live video commands using a silent browser-native WebM fixture."""
import base64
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
    clip = page.evaluate('''async () => {
      const c = document.createElement('canvas'), ctx = c.getContext('2d');
      const rec = new MediaRecorder(c.captureStream(24), {mimeType:'video/webm'});
      const data = new Promise(resolve => rec.ondataavailable = e => resolve(e.data));
      rec.start();
      for(let i=0; i<36; i++) {
        ctx.fillRect(i,0,1,16);
        await new Promise(resolve => setTimeout(resolve, 45));
      }
      rec.stop();
      return btoa(String.fromCharCode(...new Uint8Array(await (await data).arrayBuffer())));
    }''')
    page.context.route('**/test-video.webm', lambda route: route.fulfill(content_type='video/webm', body=base64.b64decode(clip)))
    slides = [dict(id=key, layout='sandbox', productId=None, speakerNotes='', transitionMs=500,
                   data=dict(mode='video', mediaUrl='/test-video.webm', headline=key, fullBleed=True,
                             videoOptions=dict(autoplay=False, muted=False, loop=True, controls=True)))
              for key in ['one', 'two', 'three']]
    config = dict(title='Video', slides=slides, products=[], speakers=[], polls={}, quizzes={})
    result = page.request.post(base + '/api/studio/decks/import-json', data={'config':config})
    assert result.ok, result.text()[:300]
    deck = result.json()['deck']['id']
    assert page.request.post(base + '/api/studio/decks/' + deck + '/broadcast/start', data={}).ok
    page.goto(base + '/director/' + deck)
    with page.expect_popup() as popup:
        checks.click(page, 'Открыть экран')
    stage = popup.value
    selector = '.show-frame [data-transition-ms] > div:not([inert]) video:not([aria-hidden])'
    stage.locator(selector).wait_for(state='attached')
    stage.mouse.click(100, 100)
    if stage.locator('.show-welcome').count():
        checks.click(page, 'Показать')
    stage.wait_for_function('s=>!document.querySelector(s).muted', arg=selector)
    with page.expect_popup() as tab:
        page.get_by_role('link', name='Открыть в обычной вкладке').click()
    other = tab.value
    other.locator(selector).wait_for(state='attached')
    other.mouse.click(100, 100)
    def playing(window, on, muted):
        window.wait_for_function('''([s,on,m])=>{
          const v=document.querySelector(s);
          return v && v.muted===m && v.paused!==on && (!on || v.currentTime>0) &&
            ![...document.querySelectorAll('video')].some(x=>x!==v && !x.paused);
        }''', arg=[selector, on, muted], timeout=6000)
    checks.click(page, 'Пуск видео')
    for w in [page, stage, other]:
        playing(w, True, w != stage)
    with page.expect_popup() as studio_tab:
        page.evaluate('() => {window.open("about:blank", "_blank")}')
    studio = studio_tab.value
    studio.goto(base + '/studio/' + deck)
    studio.locator('.le-studio-preview video').first.wait_for(state='attached')
    assert studio.evaluate('Array.from(document.querySelectorAll("video")).every(v => v.paused && v.muted)')
    frames = stage.locator(selector).evaluate('v => v.getVideoPlaybackQuality().totalVideoFrames')
    stage.wait_for_function('([s,n])=>document.querySelector(s).getVideoPlaybackQuality().totalVideoFrames >= n+12', arg=[selector, frames], timeout=4000)
    playing(stage, True, False)
    checks.click(page, 'Пауза видео')
    playing(stage, False, False)
    checks.click(page, 'Видео с начала')
    playing(stage, True, False)
    for button, index in [('Вперёд', 2), ('Назад', 1), ('Вперёд', 2), ('Назад', 1)]:
        prev = stage.locator(selector).element_handle()
        checks.click(page, button)
        expect(page.locator('.dc-number')).to_contain_text(f'Слайд {index} из')
        stage.wait_for_function('v=>!v.isConnected || !!v.closest("[inert]")', arg=prev)
        assert prev.evaluate('v=>v.paused')
        playing(stage, False, False)
        if index == 2:
            checks.click(page, 'Пуск видео')
            playing(stage, True, False)
    checks.click(page, 'Пуск видео')
    playing(stage, True, False)
    checks.click(page, 'Чёрный экран')
    playing(stage, False, True)
    checks.click(page, 'Чёрный экран')
    playing(stage, True, False)
    stage.close()
    studio.close()
    playing(other, True, False)
    playing(page, True, True)
    print('PASS: silent director, single stage audio, handoff, navigation, restart and blackout')


if __name__ == '__main__':
    checks.main(check)
