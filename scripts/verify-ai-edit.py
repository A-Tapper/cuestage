"""Studio AI preview and selective save with no upstream AI requests."""
from pathlib import Path
import runpy
import secrets
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))


def check(browser, base, entry):
    page = checks.create_page(browser)
    calls = []

    def assist(route):
        data = route.request.post_data_json
        calls.append(data)
        slide = data['currentSlide']
        slide = {**slide, 'speakerNotes': 'Новые заметки',
                 'data': {**slide['data'], 'headline': 'Кратко: ' + slide['data']['headline']}}
        route.fulfill(json={'ok': True, 'slide': slide})

    page.route('**/api/studio/ai/assist', assist)
    page.route('**/api/studio/capabilities', lambda route: route.fulfill(json={
        'aiTeamDefault': {'available': True, 'model': 'mock'}, 'exactAvailable': True, 'pdfAvailable': True}))
    page.goto(entry.as_uri(), wait_until='commit')
    page.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    page.locator('input[name=login]').fill('owner')
    page.locator('input[name=displayName]').fill('Автор')
    page.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(page, 'Создать профиль')
    checks.onboard(page)
    slides = [dict(id=str(i), layout='hero', productId=None, speakerNotes='Было',
                   data=dict(headline=title, badge='', lead='', highlights=[]))
              for i, title in enumerate(['План', 'Итоги', 'Вывод'])]
    config = dict(title='ИИ', slides=slides, products=[], speakers=[], polls={}, quizzes={})
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck_id = response.json()['deck']['id']
    url = base + '/api/studio/decks/' + deck_id
    page.goto(base + '/studio/' + deck_id)
    editor = page.locator('.ai-edit')
    page.get_by_role('button', name='ИИ-помощник').click()
    editor.locator('summary').click()
    editor.locator('.ai-targets input').nth(1).check()
    editor.locator('textarea').fill('Сократи заголовки и напиши заметки')
    editor.get_by_text('Предложить правки').click()
    expect(editor.locator('article')).to_have_count(2)
    assert len(calls) == 2 and all(r['useTeamDefault'] and r['action'] == 'improve-slide' and
                                   r['prompt'] == 'Сократи заголовки и напиши заметки' for r in calls)
    expect(editor.locator('.ai-diff').first).to_contain_text('Кратко: План')
    before = page.request.get(url).json()['deck']['slides']
    assert before[0]['data']['headline'] == 'План' and before[1]['speakerNotes'] == 'Было'
    editor.get_by_text('Снять все').click()
    apply = editor.get_by_role('button', name='Применить выбранное')
    expect(apply).to_be_disabled()
    editor.locator('article').first.get_by_label('Заголовок').check()
    editor.locator('article').last.get_by_label('Заметки ведущего').check()
    checks.capture(page, 'ai-preview')
    with page.expect_response(url + '/save'):
        apply.click()
    expect(editor).to_have_count(0)
    saved = page.request.get(url).json()['deck']['slides']
    assert saved[0]['data']['headline'] == 'Кратко: План' and saved[0]['speakerNotes'] == 'Было'
    assert saved[1]['data']['headline'] == 'Итоги' and saved[1]['speakerNotes'] == 'Новые заметки'
    assert saved[2] == before[2]
    print('PASS: AI preview, explicit batch selection, no implicit edits, selective save')


if __name__ == '__main__':
    checks.main(check)
