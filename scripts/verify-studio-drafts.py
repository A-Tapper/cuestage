"""Studio must not lose text typed on the preview, a late upload, or a draft on browser Back."""
import base64
from pathlib import Path
import re
import runpy
import secrets
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==')
ACTIONS = '.le-studio-actions'
EDITOR = '.le-studio-preview [data-le-edit=on]'


def setup(browser, base, entry):
    page = checks.create_page(browser)
    token = re.search(r'#bootstrap=([\w-]+)', entry.read_text(encoding='utf-8')).group(1)
    profile = dict(token=token, login='owner', displayName='Автор', password=secrets.token_urlsafe(24))
    assert page.request.post(base + '/api/auth/bootstrap', data=profile).ok
    for step in (1, 2, 3):
        assert page.request.post(base + '/api/onboarding/progress', data={'step': step}).ok
    return page


def new_deck(page, base, layout, data, **extra):
    slides = [dict(id='one', layout=layout, productId=None, speakerNotes='', data=data, **extra)]
    config = dict(title='Черновик', slides=slides, products=[], speakers=[], polls={}, quizzes={})
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    return response.json()['deck']['id']


def hero(headline, **data):
    return dict(headline=headline, badge='', lead='', highlights=[], **data)


def stored(page, base, deck):
    return page.request.get(base + '/api/studio/decks/' + deck).json()['deck']['slides'][0]['data']


def edit_on_slide(page, text):
    page.locator('.le-studio-preview').get_by_text(text, exact=True).first.click()
    expect(page.locator(EDITOR)).to_be_focused()


def saved(page):
    expect(page.locator(ACTIONS)).to_contain_text('Сохранено')


def check_preview_text(page, base):
    deck = new_deck(page, base, 'hero', hero('Старый заголовок'))
    page.goto(base + '/studio/' + deck)
    edit_on_slide(page, 'Старый заголовок')
    page.keyboard.press('ControlOrMeta+a')
    # While the server is out of reach the button must not say "saved", and closing the tab must warn.
    page.route('**/save', lambda route: route.abort())
    page.keyboard.type('Новый заголовок')
    expect(page.locator(EDITOR)).to_be_focused()
    expect(page.locator(ACTIONS)).not_to_contain_text('Сохранено')
    assert page.evaluate('() => !dispatchEvent(new Event("beforeunload", {cancelable: true}))'), 'no warning'
    page.unroute('**/save')
    page.keyboard.press('ControlOrMeta+s')
    saved(page)
    expect(page.locator(EDITOR)).to_have_text('Новый заголовок')
    assert stored(page, base, deck)['headline'] == 'Новый заголовок'
    page.reload()
    expect(page.locator('#ep-hero-headline')).to_have_value('Новый заголовок')
    # Escape still returns the text the edit started from.
    edit_on_slide(page, 'Новый заголовок')
    page.keyboard.type('Лишнее ')
    page.keyboard.press('Escape')
    expect(page.locator('#ep-hero-headline')).to_have_value('Новый заголовок')
    saved(page)
    assert stored(page, base, deck)['headline'] == 'Новый заголовок'
    # Leaving through the toolbar keeps the text, and undo takes it back.
    edit_on_slide(page, 'Новый заголовок')
    page.keyboard.press('ControlOrMeta+a')
    page.keyboard.insert_text('Третий')
    page.get_by_role('button', name='Отменить (Ctrl+Z)', exact=True).click()
    expect(page.locator('#ep-hero-headline')).to_have_value('Новый заголовок')
    page.get_by_role('button', name='Повторить (Ctrl+Shift+Z)', exact=True).click()
    expect(page.locator('#ep-hero-headline')).to_have_value('Третий')
    # An emptied text stays open for the next letters, and stays empty when nothing is typed.
    texts = dict(hero('Заголовок'), lead='Вывод')
    texts['badge'] = 'Метка'
    metrics = [dict(value='125', label='Клиенты')]
    for layout, data, text, read in [
        ('hero', texts, 'Заголовок', lambda d: d['headline']), ('hero', texts, 'Метка', lambda d: d['badge']),
        ('hero', texts, 'Вывод', lambda d: d['lead']),
        ('kpi', dict(headline='Рост', metrics=metrics), '125', lambda d: d['metrics'][0]['value'])]:
        deck = new_deck(page, base, layout, data)
        page.goto(base + '/studio/' + deck)
        edit_on_slide(page, text)
        page.keyboard.press('ControlOrMeta+a')
        page.keyboard.press('Backspace')
        page.keyboard.type('77')
        expect(page.locator(EDITOR)).to_have_text('77')
        for _ in text:
            page.keyboard.press('Backspace')
        page.keyboard.type('Да')
        page.keyboard.press('Enter')
        expect(page.locator(EDITOR)).to_have_count(0)
        saved(page)
        assert read(stored(page, base, deck)) == 'Да', (layout, text, stored(page, base, deck))
    deck = new_deck(page, base, 'hero', texts)
    page.goto(base + '/studio/' + deck)
    edit_on_slide(page, 'Вывод')
    page.keyboard.press('ControlOrMeta+a')
    page.keyboard.press('Backspace')
    page.keyboard.press('Enter')
    saved(page)
    assert stored(page, base, deck)['lead'] == ''
    print('PASS: text typed on the preview is saved, guarded and reversible', flush=True)


def check_ribbon(page, base):
    deck = new_deck(page, base, 'hero', hero('Клуб', templateValues={'t9': 'Встречи клуба'}),
                    design='juicy', designLayout='J01')
    page.goto(base + '/studio/' + deck)
    ribbon = page.locator('.le-studio-preview [data-field=t9]').first
    expect(ribbon).to_contain_text('Встречи клуба')
    ribbon.click()
    expect(page.locator(EDITOR)).to_have_text('Встречи клуба')
    page.locator(EDITOR).evaluate('el => getSelection().collapse(el.firstChild, 7)')
    page.keyboard.type('!')
    page.keyboard.press('Enter')
    saved(page)
    assert stored(page, base, deck)['templateValues'] == {'t9': 'Встречи! клуба'}
    print('PASS: a ribbon is edited as one phrase', flush=True)


def check_late_upload(page, base):
    picture = dict(name='old.png', mimeType='image/png', buffer=PNG)
    old = page.request.post(base + '/api/uploads', multipart={'file': picture}).json()['url']
    deck = new_deck(page, base, 'gallery', dict(headline='Кадры', items=[
        dict(url=old, tag='Экран 01', caption='', fit='contain')]))
    page.goto(base + '/studio/' + deck)
    held = []
    page.route('**/api/uploads', lambda route: held.append(route), times=1)
    with page.expect_request('**/api/uploads'):
        page.locator('.cs-properties input[type=file]').first.set_input_files(
            dict(picture, name='new.png'))
    checks.click(page, 'Добавить картинку')
    expect(page.get_by_label('Подпись картинки 2', exact=True)).to_be_visible()
    saved(page)
    with page.expect_response('**/api/uploads') as upload:
        held.pop().continue_()
    url = upload.value.json()['url']
    for _ in range(50):
        items = stored(page, base, deck)['items']
        if items[0]['url'] == url:
            break
        page.wait_for_timeout(100)
    assert [item['url'] for item in items] == [url, ''], items
    # The file follows its picture when others are removed, and is dropped together with it.
    page.unroute('**/api/uploads')
    urls = [page.request.post(base + '/api/uploads', multipart={'file': dict(picture, name=f'{i}.png')}).json()['url']
            for i in range(3)]
    for removed, left in [(1, ['B', 'C']), (2, ['A', 'C'])]:
        deck = new_deck(page, base, 'gallery', dict(headline='Кадры', items=[
            dict(url=url, tag=tag, caption='', fit='contain') for url, tag in zip(urls, 'ABC')]))
        page.goto(base + '/studio/' + deck)
        page.route('**/api/uploads', lambda route: held.append(route))
        with page.expect_request('**/api/uploads'):
            page.locator('.cs-properties input[type=file]').nth(1).set_input_files(dict(picture, name='late.png'))
        checks.click(page, f'Удалить картинку {removed}')
        with page.expect_response('**/api/uploads') as upload:
            held.pop().continue_()
        late = upload.value.json()['url']
        page.wait_for_timeout(300)
        saved(page)
        expected = [(tag, late if tag == 'B' else urls['ABC'.index(tag)]) for tag in left]
        assert [(item['tag'], item['url']) for item in stored(page, base, deck)['items']] == expected
        page.unroute('**/api/uploads')
    print('PASS: an upload finishing after another edit keeps both', flush=True)


def check_two_editors(page, base):
    deck = new_deck(page, base, 'hero', hero('Sales grew'))
    page.goto(base + '/studio/' + deck)
    other = page.context.browser.new_page(storage_state=page.context.storage_state())
    other.goto(base + '/studio/' + deck)
    theirs = other.locator('#ep-hero-headline')
    for tab in (page, other):
        expect(tab.locator('.studio-presence')).to_have_attribute('data-peers', '1')
    mine = page.locator('#ep-hero-headline')
    # A colleague's word lands in the text under the caret; the caret stays on its letter.
    edit_on_slide(page, 'Sales grew')
    page.locator(EDITOR).evaluate('el => getSelection().collapse(el.firstChild, 10)')
    theirs.fill('Our Sales grew')
    expect(page.locator(EDITOR)).to_have_text('Our Sales grew')
    page.keyboard.type('!')
    expect(theirs).to_have_value('Our Sales grew!')
    page.keyboard.press('Escape')
    expect(theirs).to_have_value('Our Sales grew')
    saved(page)
    # Both change one word: the author chooses, nothing disappears.
    held = []
    page.route('**/save', lambda route: held.append(route), times=1)
    edit_on_slide(page, 'Our Sales grew')
    page.locator(EDITOR).evaluate('el => getSelection().setBaseAndExtent(el.firstChild, 10, el.firstChild, 14)')
    page.keyboard.insert_text('fell')
    expect(page.locator(ACTIONS)).to_contain_text('Сохранение')
    theirs.fill('Our Sales doubled')
    saved(other)
    held.pop().continue_()
    page.get_by_label('Название презентации', exact=True).click()
    conflict = page.locator('.studio-conflict')
    expect(conflict).to_contain_text('Our Sales fell')
    expect(conflict).to_contain_text('Our Sales doubled')
    expect(mine).to_have_value('Our Sales fell')
    conflict.get_by_role('button', name='Мои').click()
    expect(theirs).to_have_value('Our Sales fell')
    # A slide removed by a colleague ends the edit instead of leaving it on screen.
    checks.click(other, 'Добавить общий слайд')
    other.get_by_role('dialog').get_by_role('button').filter(has_text='Ключевая идея').first.click()
    expect(page.locator('.le-slide-jump')).to_have_count(2)
    edit_on_slide(page, 'Our Sales fell')
    other.locator('button[title="Удалить слайд"]').first.click()
    expect(page.locator(EDITOR)).to_have_count(0)
    expect(page.locator('.le-slide-jump')).to_have_count(1)
    other.close()
    print('PASS: two editors of one text merge or choose', flush=True)


def check_back(page, base):
    deck = new_deck(page, base, 'hero', hero('Начало'))
    page.goto(base + '/studio')
    page.locator(f'a[href="/studio/{deck}"]').first.click()
    field = page.locator('#ep-hero-headline')
    expect(field).to_have_value('Начало')
    page.route('**/save', lambda route: route.abort())
    field.fill('Не потерять')
    expect(page.locator('.le-studio-name')).to_contain_text('Нет связи')
    page.go_back(wait_until='commit')
    dialog = page.get_by_role('dialog', name='Сохранить изменения?')
    expect(dialog).to_be_visible()
    dialog.get_by_role('button', name='Закрыть').click()
    expect(field).to_have_value('Не потерять')
    assert page.url.endswith(deck), page.url
    page.get_by_role('link', name='Все презентации').click()
    expect(dialog).to_be_visible()
    page.unroute('**/save')
    dialog.get_by_role('button', name='Сохранить и выйти').click()
    page.wait_for_url(base + '/studio')
    assert stored(page, base, deck)['headline'] == 'Не потерять'
    page.locator(f'a[href="/studio/{deck}"]').first.click()
    page.route('**/save', lambda route: route.abort())
    field.fill('Черновик')
    page.go_back(wait_until='commit')
    dialog.get_by_role('button', name='Выйти без сохранения').click()
    page.wait_for_url(base + '/studio')
    page.unroute('**/save')
    assert stored(page, base, deck)['headline'] == 'Не потерять'
    print('PASS: browser Back asks before dropping a draft', flush=True)


def check_page_error(page, base):
    # A page whose code cannot be loaded, as after a deploy, must not turn white.
    page.route('**/assets/ResultsView-*.js', lambda route: route.abort())
    page.goto(base + '/results/missing')
    expect(page.get_by_role('alert')).to_contain_text('Страница не открылась')
    page.unroute('**/assets/ResultsView-*.js')
    page.get_by_role('button', name='Обновить').click()
    expect(page.get_by_text('Страница не открылась')).to_have_count(0)
    print('PASS: a broken page offers a reload', flush=True)


CASES = [check_preview_text, check_ribbon, check_late_upload, check_two_editors, check_back, check_page_error]


def check(browser, base, entry):
    page = setup(browser, base, entry)
    for case in CASES:
        case(page, base)


if __name__ == '__main__':
    checks.main(check)
