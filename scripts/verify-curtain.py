"""Check real QR paint order over images on a disposable team server after build:team."""
import base64
import os
from pathlib import Path
import secrets
import socket
from subprocess import Popen
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def check(browser, base, public, token):
    owner = browser.new_page(viewport={'width': 1600, 'height': 950}, reduced_motion='reduce')
    stage = browser.new_page(viewport={'width': 1280, 'height': 720}, reduced_motion='reduce')

    def post(path, **args):
        response = owner.request.post(base + '/api/' + path, **args)
        assert response.ok, (path, response.status, response.text()[:300])
        return response.json()

    post('auth/bootstrap', data=dict(token=token, login='owner', displayName='Автор', password=secrets.token_hex(16)))
    for step in (1, 2, 3):
        post('onboarding/progress', data={'step': step})
    image = owner.evaluate('''() => {
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
      canvas.width = 320; canvas.height = 180; ctx.fillStyle = '#ff00ff'; ctx.fillRect(0,0,320,180);
      return canvas.toDataURL().split(',')[1];
    }''')
    url = post('uploads', multipart={'file': {'name': 'cover.png', 'mimeType': 'image/png',
                                              'buffer': base64.b64decode(image)}})['url']

    def slide(key, layout, **data):
        return dict(id=key, layout=layout, productId=None, speakerNotes='', data=data)

    el = dict(id='poster', type='image', x=0, y=0, w=1280, h=720, zIndex=99, imageUrl=url, imageFit='cover')
    slides = [slide('canvas', 'canvas', fullBleed=True, elements=[el]),
              slide('background', 'canvas', fullBleed=True, elements=[], backgroundImageUrl=url),
              slide('sandbox', 'sandbox', fullBleed=True, mode='image', mediaUrl=url),
              dict(slide('picture', 'hero', headline='Photo', badge='', lead='', highlights=[]),
                   backgroundImage=dict(url=url, fit='cover', tone=0)),
              slide('media', 'media', headline='Media', imageUrl=url)]
    config = dict(title='Curtain', products=[], speakers=[], quizzes={}, polls={}, slides=slides,
                  curtain=dict(title='Зимний вечер', badge='Встреча команды', subtitle='Мы начнём через несколько минут', effect='aurora'))
    deck = post('studio/decks/import-json', data={'config': config})['deck']['id']
    post(f'studio/decks/{deck}/broadcast/start', data={})
    owner.context.add_cookies([dict(name=c['name'], value=c['value'], url=public) for c in owner.context.cookies()])
    owner.goto(public + '/director/' + deck)
    stage.goto(public + '/stage/' + deck)

    def click(label):
        owner.get_by_role('button', name=label, exact=True).click(timeout=5000)

    def check_overlay(selector):
        for area in (stage.locator('.show-frame'), owner.locator('.dc-screen')):
            overlay = area.locator(selector)
            probe = overlay
            if selector != '.show-blackout':
                expect(overlay.locator('small')).to_have_text(public.split('//')[1] + '/join/' + deck)
                probe = overlay.locator('svg')
                assert probe.locator('path').count() >= 2
            expect(probe).to_be_visible()
            # pointer-events:none is intentional. Enable hit testing for this one synchronous paint-order probe.
            assert probe.evaluate('''el => {
              const css = document.createElement('style');
              css.textContent = '.show-frame [data-stage-fullscreen] * {pointer-events:auto!important}';
              document.head.append(css);
              try {
                const rect = el.getBoundingClientRect();
                return [0.1, 0.5, 0.9].every(x => [0.1, 0.5, 0.9].every(y =>
                  el.contains(document.elementFromPoint(rect.x+x*rect.width,rect.y+y*rect.height))));
              } finally { css.remove(); }
            }'''), (selector, area)

    for i, current in enumerate(slides):
        if i:
            click('Вперёд')
            expect(owner.locator('.dc-number strong')).to_have_text(f'Слайд {i+1} из {len(slides)}')
            click('Заставка')
        stage.locator(f'.show-frame img[src="{url}"]').first.evaluate('el => el.decode()', timeout=5000)
        check_overlay('.show-welcome')
        click('Показать')
        button = owner.get_by_role('button', name='QR', exact=True)
        expect(button).to_be_visible()
        if button.get_attribute('aria-pressed') != 'true':
            button.click()
        check_overlay('.show-qr-float')
        button.click()
        expect(stage.locator('.show-qr-float')).to_have_count(0)
        blackout = owner.get_by_role('button', name='Чёрный экран', exact=True)
        blackout.click()
        expect(blackout).to_have_attribute('aria-pressed', 'true')
        check_overlay('.show-blackout')
        blackout.click()
        expect(blackout).to_have_attribute('aria-pressed', 'false')
        expect(stage.locator('.show-blackout')).to_have_count(0)
        print('PASS:', current['id'], 'welcome, floating QR and blackout on stage and director')

    click('Заставка')
    welcome = stage.locator('.show-welcome')
    expect(welcome.locator('.velvet')).to_have_count(2)
    expect(welcome.locator('h1')).to_have_text('Зимний вечер')
    expect(welcome.locator('canvas')).to_be_visible()
    if os.getenv('CURTAIN_PREVIEW'):
        stage.add_style_tag(content='.show-toolbar {display:none!important}')
        welcome.screenshot(path=os.environ['CURTAIN_PREVIEW'])
    def depth():
        return welcome.locator('canvas').evaluate('''c => {
          const a = c.getContext('2d').getImageData(0,600,1280,120).data;
          let n=0; for(let i=3;i<a.length;i+=4) if(a[i]===255)n++; return n;
        }''')
    # Reduced motion paints 120 seconds of snow. Wait for React to redraw
    # the fresh animated layer before sampling its growth on slower runners.
    still_depth = depth()
    stage.emulate_media(reduced_motion='no-preference')
    stage.wait_for_function('''still => {
      const a=document.querySelector('.show-welcome canvas').getContext('2d').getImageData(0,600,1280,120).data;
      let n=0; for(let i=3;i<a.length;i+=4) if(a[i]===255)n++;
      return n>0 && n<still/2;
    }''', arg=still_depth, timeout=5000)
    initial = depth()
    def reveal(axis):
        click('Показать')
        stage.wait_for_function('''axis => {
          const e=document.querySelector('.show-welcome .velvet');
          if(!e) return false;
          const m=new DOMMatrix(getComputedStyle(e).transform);
          return Math.abs(m[axis])>10;
        }''', arg=axis, timeout=4000)
        expect(welcome).to_have_count(0)
    stage.wait_for_function('''initial => {
      const a=document.querySelector('.show-welcome canvas').getContext('2d').getImageData(0,600,1280,120).data;
      let n=0; for(let i=3;i<a.length;i+=4) if(a[i]===255)n++;
      return n>initial+2000;
    }''', arg=initial, polling=250, timeout=15000)
    assert depth() > initial
    reveal('m41')
    click('Заставка')
    click('Настройки')
    owner.get_by_label('Открытие штор').select_option('lift')
    owner.get_by_role('switch', name='Снег и сугробы').click()
    click('Сохранить заставку')
    expect(welcome).to_have_attribute('data-lift','true')
    stage.reload()
    expect(welcome.locator('.velvet')).to_have_count(1)
    expect(welcome.locator('canvas')).to_have_count(0)
    reveal('m42')
    print('PASS: growing drifts, split, lift, snow switch, persistence')


def main():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base, public = f'http://127.0.0.1:{port}', f'http://cue.test:{port}'
    with tempfile.TemporaryDirectory(prefix='cuestage-curtain-') as folder:
        token = secrets.token_urlsafe(32)
        env = dict(os.environ, PUBLIC_URL=public, PORT=str(port), HOST='127.0.0.1', CUESTAGE_TEAM='1',
                   DB_PATH=str(Path(folder, 'test.sqlite')), UPLOADS_DIR=str(Path(folder, 'uploads')),
                   CUESTAGE_BOOTSTRAP_TOKEN=token, DIRECTOR_PIN=secrets.token_hex(16),
                   CUESTAGE_WEB_DIR=os.getenv('CUESTAGE_WEB_DIR', str(ROOT / 'apps/web/team-dist')))
        server = Popen(['node', 'apps/server/dist/index.js'], cwd=ROOT, env=env)
        try:
            for _ in range(80):
                try:
                    with urlopen(base + '/api/health', timeout=1):
                        break
                except OSError:
                    assert server.poll() is None
                    time.sleep(.1)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CUESTAGE_EXPORT_BROWSER'),
                                             args=['--host-resolver-rules=MAP cue.test 127.0.0.1', '--no-proxy-server'])
                try:
                    check(browser, base, public, token)
                finally:
                    browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == '__main__':
    main()
