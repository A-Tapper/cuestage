"""Exercise the full Studio quality panel, including persistence, undo and navigation."""
from pathlib import Path
from types import SimpleNamespace
import runpy
import secrets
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
    text = dict(id='caption', type='text', x=-12, y=12, w=150, h=32, content='Подпись ' * 81,
                style=dict(color='#fafafa', fontSize=14))
    config = dict(title='Проверка слайдов', products=[], speakers=[], polls={}, quizzes={}, slides=[
        dict(id='one', layout='hero', productId=None, speakerNotes='',
             data=dict(headline='Начало', badge='', lead='', highlights=[])),
        dict(id='two', layout='canvas', productId=None, speakerNotes='',
             data=dict(fullBleed=True, backgroundColor='#ffffff', elements=[text, dict(text, id='locked', locked=True)]))])
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    page.goto(base + '/studio/' + response.json()['deck']['id'])
    panel = page.get_by_role('dialog', name='Качество слайдов')

    def review():
        page.get_by_label('Ещё действия', exact=True).click()
        page.get_by_role('menuitem', name='Качество слайдов').click()
        expect(panel).to_be_visible()

    review()
    for label in ['низкий контраст', 'выходит за границы', 'шрифт 14', 'не поместиться', 'Много текста']:
        expect(panel).to_contain_text(label)
    move = panel.get_by_role('button', name='Внести в кадр')
    expect(move).to_have_count(1)  # locked layer never offers a fix
    move.click()
    expect(move).to_have_count(0)
    page.keyboard.press('Escape')
    page.keyboard.press('Control+z')
    review()
    expect(move).to_have_count(1)
    panel.get_by_role('button', name='Чёрный текст').click()
    panel.get_by_role('button', name='Слайд 2').first.click()
    expect(page.locator('[data-canvas-el=caption]').first).to_be_visible()
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')
    page.reload()
    review()
    expect(panel.get_by_role('button', name='Чёрный текст')).to_have_count(0)
    expect(move).to_have_count(1)
    print('PASS: slide quality, per-object fixes, locked layer, undo, navigation and persistence')
    panel.get_by_role('button', name='Слайд 2').first.click()
    layers = page.get_by_role('group', name='Элементы на холсте', exact=True)
    layers.locator('[aria-label^="Разблокировать:"]').click()
    boxes = layers.get_by_role('checkbox')
    boxes.nth(0).check()
    boxes.nth(1).check()
    page.get_by_role('button', name='Сгруппировать', exact=True).click()
    expect(boxes).to_have_count(1)
    expect(page.locator('.le-studio-actions')).to_contain_text('Сохранено')
    page.reload()
    review()
    expect(move).to_have_count(0)
    panel.get_by_role('button', name='Слайд 2').first.click()
    expect(boxes).to_have_count(1)
    boxes.first.check()
    page.get_by_role('button', name='Разгруппировать', exact=True).click()
    expect(boxes).to_have_count(2)
    print('PASS: layer unlocking, grouping, save and restore in real Studio')


if __name__ == '__main__':
    checks.main(check)
