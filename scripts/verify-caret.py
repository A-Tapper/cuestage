"""Regress typing between a Studio save response and React's asynchronous commit."""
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
    page.locator('input[name=displayName]').fill('Автор')
    page.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(page, 'Создать профиль')
    checks.onboard(page)
    slide = dict(id='one', layout='hero', productId=None, speakerNotes='',
                 data=dict(headline='Начало конец', badge='', lead='', highlights=[]))
    config = dict(title='Курсор', slides=[slide], products=[], speakers=[], polls={}, quizzes={})
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck_id = response.json()['deck']['id']
    page.goto(base + '/studio/' + deck_id)
    field = page.locator('#ep-hero-headline')
    field.focus()
    field.evaluate('el => el.setSelectionRange(7, 7)')
    # Deliver a real browser input event immediately after the app reads the
    # response, before queued rendering work. No request or response is mocked.
    page.evaluate('''() => {
      const json = Response.prototype.json;
      Response.prototype.json = function() {
        if (!this.url.endsWith('/save')) return json.call(this);
        Response.prototype.json = json;
        return new Promise((resolve, reject) => json.call(this).then(data => {
          resolve(data);
          queueMicrotask(() => { window.typed = document.execCommand('insertText', false, 'б'); });
        }, reject));
      };
    }''')
    page.keyboard.insert_text('а')
    page.wait_for_function('window.typed')
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')
    position = field.evaluate('el => [document.activeElement === el, el.selectionStart, el.selectionEnd, el.value]')
    assert position == [True, 9, 9, 'Начало абконец'], position
    page.keyboard.insert_text('в')
    expect(field).to_have_value('Начало абвконец')
    print('PASS: save racing with keyboard input preserves selection and text', flush=True)
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')

    # A previous change may finish saving while the browser owns the editable slide.
    save = base + '/api/studio/decks/' + deck_id + '/save'
    held = []
    page.route(save, lambda route: held.append(route), times=1)
    with page.expect_request(save):
        page.locator('#ep-hero-badge').fill('Бейдж')
    preview = page.locator('.le-studio-preview')
    preview.get_by_text('Начало абвконец', exact=True).first.click()
    inline = preview.locator('[data-le-edit=on]')
    inline.evaluate('el => getSelection().collapse(el.firstChild, 10)')
    page.keyboard.insert_text('г')
    with page.expect_response(save):
        held.pop().continue_()
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')
    expect(inline).to_be_focused()
    page.keyboard.insert_text('д')
    expect(inline).to_have_text('Начало абвгдконец')
    page.keyboard.press('Enter')
    expect(field).to_have_value('Начало абвгдконец')
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')
    page.reload()
    expect(field).to_have_value('Начало абвгдконец')
    expect(page.locator('#ep-hero-badge')).to_have_value('Бейдж')
    print('PASS: inline typing across a pending save, commit and reload', flush=True)

    page.set_viewport_size({'width': 1060, 'height': 850})
    title = page.get_by_label('Название презентации', exact=True).first
    title.fill('Начало строки и длинный текст в самом конце')
    expect(page.locator('.le-save-btn')).to_have_text('Сохранено')
    title.evaluate('el => el.setSelectionRange(7,7)')
    page.route(save, lambda route: held.append(route), times=1)
    with page.expect_request(save):
        page.keyboard.insert_text('а')
    saving_box = title.bounding_box()
    held.pop().continue_()
    expect(page.locator('.le-save-btn')).to_have_text('Сохранено')
    assert title.bounding_box() == saving_box, (saving_box, title.bounding_box())
    print('PASS: save status does not resize the focused title', flush=True)

    # Keep one real save in flight per field. Check every insertion, including
    # the first one after an acknowledgement and the saved value after reload.
    text = 'быстрый ввод текста во время автосохранения ' * 2
    expected = 'Начало ' + text + 'конец'
    notes = page.locator('#ep-notes')
    editors = [field, title, page.locator('#ep-hero-lead'), notes]
    for editor in editors:
        if editor is notes:
            page.get_by_role('tab', name='Суфлёр').click()
        page.route(save, lambda route: held.append(route), times=1)
        with page.expect_request(save):
            editor.fill('Начало конец')
        editor.evaluate('el => el.setSelectionRange(7, 7)')
        for i, key in enumerate(text, 1):
            if i == 16:
                with page.expect_response(save):
                    held.pop().continue_()
            page.keyboard.insert_text(key)
            pos = editor.evaluate('el => [document.activeElement === el, el.selectionStart, el.selectionEnd, el.value]')
            assert pos == [True, 7+i, 7+i, 'Начало '+text[:i]+'конец'], pos
        expect(page.locator('.le-save-btn')).to_have_text('Сохранено')
        assert editor.evaluate('el => el.selectionStart === el.selectionEnd && el.selectionStart') == 7 + len(text)
    page.reload()
    for editor in editors:
        if editor is notes:
            page.get_by_role('tab', name='Суфлёр').click()
        expect(editor).to_have_value(expected)
    print('PASS: continuous typing through delayed saves in four fields and reload', flush=True)


if __name__ == '__main__':
    checks.main(check)
