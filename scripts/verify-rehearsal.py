"""Exercise the virtual room against a disposable team server, never a real broadcast."""
from pathlib import Path
import re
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
    quiz = dict(id='q', productId=None, question='Какой ответ верный?', options=['A', 'Б'], correctIndex=1, durationSec=30)
    poll = dict(id='p', productId=None, question='Какой цвет?', options=['Синий', 'Белый'])
    polls = {'p': poll, 'wheel': dict(poll, id='wheel', pollMode='wheel', options=[]),
             'guess': dict(poll, id='guess', pollMode='guess', options=[], targetNumber=73),
             'scale': dict(poll, id='scale', pollMode='scale', options=list(map(str, range(1, 11))))}
    config = dict(title='Тест', products=[], speakers=[], polls=polls, quizzes={'q': quiz}, slides=[
        dict(id='test-' + key, layout='interactive', productId=None, speakerNotes='',
             data=dict(interactiveType=kind, interactiveId=key, headline='Вопрос', subtitle=''))
        for kind, key in [('quiz', 'q'), *(('poll', key) for key in polls)]])
    response = page.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck = response.json()['deck']['id']
    page.goto(base + '/studio/' + deck)
    page.set_default_timeout(10000)
    dialog = page.get_by_role('dialog', name='Виртуальный зал', exact=True)

    def report():
        data = page.request.get(base + '/api/decks/' + deck + '/export/json')
        assert data.ok
        result = data.json()
        result.pop('exportedAt', None)
        return result

    def start():
        page.get_by_role('button', name='Ещё действия', exact=True).click()
        page.get_by_role('menuitem', name=re.compile('Виртуальный зал')).click()
        expect(dialog).to_be_visible()

    def click(text):
        dialog.get_by_role('button', name=text, exact=True).click()

    before = report()
    start()
    expect(dialog.locator('.dc-screen')).to_contain_text(quiz['question'])
    dialog.get_by_label('Виртуальные зрители').select_option('100')
    click('Запустить раунд')
    expect(dialog.locator('.dc-round')).to_contain_text(re.compile('Ответов: [1-9]'))
    click('Закрыть приём')
    click('Показать итоги')
    click('Добавить вопрос')
    click('На экран')
    expect(dialog.locator('.show-question')).to_contain_text('Где можно будет посмотреть запись?')
    click('Отвечено')
    expect(dialog.locator('.show-question')).to_have_count(0)
    click('Далее')
    click('Открыть опрос')
    expect(dialog.locator('.dc-round')).to_contain_text(re.compile('Голосов: [1-9]'))
    for mode in ('wheel', 'guess', 'scale'):
        click('Далее')
        click('Открыть опрос' if mode == 'scale' else 'Запустить раунд')
        expect(dialog.locator('.dc-round')).to_contain_text(re.compile('(Участников|Голосов): [1-9]'))
        click('Закрыть приём')
        click('Крутить колесо' if mode == 'wheel' else 'Показать итоги')
        if mode != 'scale':
            expect(dialog.locator('.dc-screen .live-game')).to_contain_text('Зритель')
        if mode == 'guess':
            expect(dialog.locator('.dc-screen .live-number')).to_have_text('73')
    click('Сбросить')
    page.get_by_role('button', name='Начать заново', exact=True).click()
    expect(dialog.locator('.dc-round')).to_contain_text('Ответов: 0')
    click('Добавить вопрос')
    page.keyboard.press('Escape')
    expect(dialog).to_have_count(0)
    start()
    expect(dialog.locator('.dc-pane article')).to_have_count(0)
    for width in [1024, 354]:
        page.set_viewport_size(dict(width=width, height=800))
        assert dialog.evaluate('d => d.scrollWidth <= d.clientWidth + 1'), width
    click('Выйти из репетиции')
    assert before == report()
    print('PASS: quiz, poll, wheel, guess, scale, questions, reset, keyboard exit and unchanged server report')

    # Contrast the isolated rehearsal with a real, empty show on the disposable server.
    api = base + '/api/studio/decks/' + deck
    assert page.request.post(api + '/broadcast/start', data={}).ok
    guest = browser.new_context()
    try:
        public = guest.request.get(base + '/api/decks/' + deck + '/public')
        assert public.ok and 'targetNumber' not in public.text()
        for suffix in ['/export', '/package']:
            assert guest.request.get(api + suffix).status in (401, 403, 404)
        assert not guest.request.get(base + '/api/decks/' + deck + '/export/json').ok
    finally:
        guest.close()
    assert page.request.post(api + '/broadcast/stop', data={}).ok
    shows = report()['shows']
    assert len(shows) == 1 and shows[0]['ended'] and shows[0]['unique'] == 0
    page.set_viewport_size(dict(width=1280, height=800))
    page.goto(base + '/results/' + deck)
    page.locator('.rep-picker select').select_option(str(shows[0]['started']))
    expect(page.locator('.rep-body dl')).to_contain_text('Вовлечённость')
    with page.expect_download() as downloaded:
        page.get_by_role('button', name='Excel').click()
    assert downloaded.value.suggested_filename.endswith('.xlsx') and not downloaded.value.failure()
    page.evaluate('window.print = () => window.printed = true')
    page.get_by_role('button', name='Печать / PDF').click()
    assert page.evaluate('window.printed')
    print('PASS: protected exports, archived show, Excel download and print action')


if __name__ == '__main__':
    checks.main(check)
