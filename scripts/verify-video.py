"""Exercise real pointer gestures against a disposable team build, like verify-browser.py."""
import base64
from pathlib import Path
import runpy
import secrets
from types import SimpleNamespace

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))


def check_video(browser, base, entry):
    owner = checks.create_page(browser)
    owner.goto(entry.as_uri(), wait_until='commit')
    owner.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    owner.locator('input[name=login]').fill('owner')
    owner.locator('input[name=displayName]').fill('Демо')
    owner.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(owner, 'Создать профиль')
    checks.onboard(owner)
    page = browser.new_page(storage_state=owner.context.storage_state(), has_touch=True,
                            viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(10000)
    el = dict(id='clip', type='video', x=80, y=60, w=640, h=360, zIndex=1,
              mediaUrl='/test-video.webm', imageFit='contain')
    slide = dict(id='video', layout='canvas', productId=None, speakerNotes='',
                 data=dict(elements=[el], fullBleed=True))
    framed = dict(slide, id='framed', data=dict(elements=[el], fullBleed=False, showHeader=True, showFooter=True))
    config = dict(title='Video', slides=[slide, framed], products=[], speakers=[], polls={}, quizzes={})
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck_id = response.json()['deck']['id']
    video = page.evaluate('''async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 36;
        document.body.append(canvas);
        const ctx = canvas.getContext('2d');
        const recorder = new MediaRecorder(canvas.captureStream(10), {mimeType:'video/webm;codecs=vp8'});
        const chunks = [];
        recorder.ondataavailable = e => chunks.push(e.data);
        const result = new Promise(resolve => recorder.onstop = () => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(new Blob(chunks));
        });
        recorder.start();
        for (let i=0; i<5; i++) {
            ctx.fillStyle = i % 2 ? 'red' : 'blue';
            ctx.fillRect(0, 0, 64, 36);
            await new Promise(resolve => setTimeout(resolve, 150));
        }
        recorder.stop();
        return result;
    }''')
    page.route('**/test-video.webm', lambda route: route.fulfill(content_type='video/webm', body=base64.b64decode(video)))
    page.goto(base + '/studio/' + deck_id)
    clip = page.locator('.le-studio-preview [data-canvas-el="clip"]')
    clip.locator('video').first.wait_for()
    page.wait_for_function('document.querySelector(".le-studio-preview video")?.readyState >= 2')
    assert page.evaluate('Array.from(document.querySelectorAll("video")).every(v => v.paused && v.muted && v.preload === "metadata")')
    page.evaluate('document.fonts.ready')
    cdp = page.context.new_cdp_session(page)

    def drag(target, dx, dy, touch):
        box = target.bounding_box()
        x, y = box['x'] + box['width']/2, box['y'] + box['height']/2
        if touch:
            def dispatch(kind, px, py):
                cdp.send('Input.dispatchTouchEvent', dict(type=kind, touchPoints=[] if kind == 'touchEnd' else [dict(x=px, y=py)]))
            dispatch('touchStart', x, y)
            for i in range(1, 21):
                dispatch('touchMove', x + dx*i/20, y + dy*i/20)
            dispatch('touchEnd', 0, 0)
        else:
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y + dy, steps=30)
            page.mouse.up()

    for index in (0, 1):
        page.locator('.le-slide-jump').nth(index).click()
        for touch in (False, True):
            for resize in (False, True):
                before = clip.bounding_box()
                drag(clip.locator('[title="Потяните, чтобы изменить размер"]') if resize else clip, 57, 34, touch)
                after = clip.bounding_box()
                keys = ('width', 'height') if resize else ('x', 'y')
                for key, delta in zip(keys, (57, 34)):
                    assert abs(after[key] - before[key] - delta) <= 5, (index, touch, resize, key, before, after)
                checks.save_studio(page)
        page.reload()
        page.locator('.le-slide-jump').nth(index).click()
        saved = clip.bounding_box()
        assert all(abs(saved[k] - after[k]) <= 1 for k in after), (saved, after)
    print('PASS: video drag, resize and persistence')


if __name__ == '__main__':
    checks.main(check_video)
