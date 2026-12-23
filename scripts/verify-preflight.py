"""Full-deck rehearsal on a disposable team server. Run after npm run build:team with Python Playwright + Chromium."""
import base64
import os
from pathlib import Path
import re
import secrets
import socket
import struct
from subprocess import Popen
import tempfile
import time
from urllib.parse import urlsplit
import zlib

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def png(size=512):
    def chunk(name, data):
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))

    header = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    pixels = b''.join(b'\0' + os.urandom(size * 3) for _ in range(size))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(pixels, 0)) + chunk(b'IEND', b'')


def webm(page):
    # Real frames and a playable WebM without native encoders or external fixtures.
    return base64.b64decode(page.evaluate('''async () => {
      const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(25), frames = [];
      const recorder = new MediaRecorder(stream, {mimeType:'video/webm;codecs=vp8'});
      recorder.ondataavailable = event => frames.push(event.data);
      const done = new Promise((resolve, reject) => { recorder.onstop = resolve; recorder.onerror = reject; });
      recorder.start();
      for (let i=0; i<10; i++) {
        ctx.fillStyle = `hsl(${i * 32},90%,50%)`; ctx.fillRect(0,0,canvas.width,canvas.height);
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      recorder.stop(); await done; stream.getTracks().forEach(track => track.stop());
      const reader = new FileReader();
      return new Promise((resolve,reject) => {
        reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject;
        reader.readAsDataURL(new Blob(frames));
      });
    }'''))


def fixture(page, base, entry):
    def post(path, **args):
        response = page.request.post(base + '/api/' + path, **args)
        assert response.ok, (path, response.status)
        return response

    token = re.search(r'#bootstrap=([\w-]+)', entry.read_text(encoding='utf-8')).group(1)
    post('auth/bootstrap', data=dict(token=token, login='owner', displayName='Автор', password=secrets.token_hex(16)))
    for step in (1, 2, 3):
        post('onboarding/progress', data={'step': step})
    media = {}
    for i in range(26):
        name, mime, data = ('end.webm', 'video/webm', webm(page)) if i == 25 else (f'{i}.png', 'image/png', png())
        upload = post('uploads', multipart={'file': {'name': name, 'mimeType': mime, 'buffer': data}}).json()
        assert upload['size'] == len(data) > 128
        media[upload['url']] = len(data)
    assert len(media) == 26 and sum(media.values()) > 18 * 1024**2
    slides = [dict(id=f'page-{i}', productId=None, speakerNotes='', layout='media',
                   data=dict(headline=f'Slide {i}', imageUrl=url)) for i, url in enumerate(media)]
    config = dict(title='Heavy rehearsal', slides=slides, products=[], speakers=[], polls={}, quizzes={})
    deck = post('studio/decks/import-json', data={'config': config}).json()['deck']['id']
    post(f'studio/decks/{deck}/broadcast/start', data={})
    return deck, media


def settled(locator, count, failed=0):
    expect(locator).to_have_attribute('data-total', re.compile(r'^[1-9]\d*$'), timeout=15000)
    total = int(locator.get_attribute('data-total'))
    assert total >= count, (total, count)
    expect(locator).to_have_attribute('data-loaded', str(total - failed), timeout=60000)
    expect(locator).to_have_attribute('data-failed', str(failed), timeout=15000)


def check_cache(page, media):
    # Probe after completion, not before: every file, including the last slide, must already be a hit.
    page.evaluate('''async media => {
      for (const [url, size] of Object.entries(media)) {
        const res = await fetch(url);
        if (res.headers.get('x-cue-media-cache') !== 'hit' || (await res.arrayBuffer()).byteLength !== size)
          throw Error('Not fully cached: ' + url);
        if (url.endsWith('.webm')) {
          const part = await fetch(url, {headers:{Range:'bytes=0-127'}});
          if (part.status !== 206 || part.headers.get('content-range') !== `bytes 0-127/${size}` ||
              part.headers.get('x-cue-media-cache') !== 'hit' || (await part.arrayBuffer()).byteLength !== 128)
            throw Error('Invalid cached video range');
        }
      }
    }''', media)


def check(browser, base, entry):
    studio = browser.new_page(reduced_motion='reduce')
    deck, media = fixture(studio, base, entry)
    count = len(media)
    session = studio.context.storage_state()
    stage_url = base + '/stage/' + deck
    audience = browser.new_page(viewport={'width': 390, 'height': 844})
    seen = []
    audience.context.on('request', lambda r: seen.append(urlsplit(r.url).path))
    audience.goto(base + '/join/' + deck)
    audience.locator('#aud-name').fill('Зритель')
    audience.get_by_role('button', name='Войти и участвовать').click()
    audience.locator('.audience:not(.aud-gate)').wait_for()

    studio.goto(base + '/studio/' + deck)
    studio.get_by_role('button', name='Ещё действия', exact=True).click()
    studio.get_by_role('menuitem', name=re.compile('Подготовить к эфиру')).click()
    settled(studio.get_by_role('dialog').locator('[data-preflight=studio]'), count)
    studio.close()
    print('PASS: Studio preflight, 25 distinct PNGs + WebM, >18 MiB', flush=True)

    director = browser.new_page(storage_state=session, reduced_motion='reduce')
    director.goto(base + '/director/' + deck)
    button = director.locator('[data-preflight=director]')
    settled(button, count)
    check_cache(director, media)
    first = browser.new_page(reduced_motion='reduce')
    first.goto(stage_url)
    settled(first.locator('[data-preflight=stage]'), count)
    check_cache(first, media)
    print('PASS: director and projector cached every asset without advancing; cached Range 206', flush=True)

    # The SW may revalidate authorization with HEAD, but must not re-download distant media.
    distant = set(list(media)[-5:])
    downloads = []
    def observe(response):
        if (response.request.method == 'GET' and urlsplit(response.url).path in distant
                and response.headers.get('x-cue-media-cache') != 'hit' and response.status in (200, 206)):
            downloads.append(response.url)
    first.context.on('response', observe)
    first.reload()
    settled(first.locator('[data-preflight=stage]'), count)
    check_cache(first, media)
    assert not downloads, downloads
    print('PASS: reload reused distant media', flush=True)

    # Exercise an actual HTTP 404 in another isolated browser; page.route can miss SW traffic.
    missing = entry.parent / 'uploads' / Path(list(media)[-2]).name
    hidden = missing.with_suffix('.offline')
    assert missing.is_file() and not hidden.exists()
    second = browser.new_page(reduced_motion='reduce')
    button.click()
    dialog = director.get_by_role('dialog')
    screens = dialog.locator('[data-screen]')
    expect(screens).to_have_count(1, timeout=15000)
    missing.rename(hidden)
    try:
        second.goto(stage_url)
        settled(second.locator('[data-preflight=stage]'), count, failed=1)
        expect(screens).to_have_count(2, timeout=15000)
        settled(dialog.locator('[data-screen][data-failed="1"]'), count, failed=1)
        settled(dialog.locator('[data-screen][data-failed="0"]'), count)
    finally:
        hidden.rename(missing)
    dialog.locator('[data-preflight-retry]').click()
    settled(second.locator('[data-preflight=stage]'), count)
    check_cache(second, media)
    expect(screens).to_have_count(2)
    for i in (0, 1):
        settled(screens.nth(i), count)
    second.close()
    expect(screens).to_have_count(1, timeout=15000)
    assert not set(seen).intersection(list(media)[1:]), seen
    expect(audience.locator('[data-preflight]')).to_have_count(0)
    print('PASS: two screen reports, missing image, remote retry, disconnect and audience isolation')


def main():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix='cuestage-preflight-') as folder:
        entry = Path(folder, 'Open CueStage.html')
        env = dict(os.environ, PORT=str(port), CUESTAGE_DEMO_DIR=folder)
        server = Popen(['node', 'scripts/start-team.mjs'], cwd=ROOT, env=env)
        try:
            for _ in range(120):
                if entry.exists() and entry.stat().st_size:
                    break
                if server.poll() is not None:
                    raise RuntimeError('Demo server failed to start')
                time.sleep(0.1)
            assert entry.exists(), 'No demo entry'
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CUESTAGE_EXPORT_BROWSER'))
                try:
                    check(browser, f'http://127.0.0.1:{port}', entry)
                finally:
                    browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == '__main__':
    main()
