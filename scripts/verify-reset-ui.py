"""Exercise the locked quiz draft, cancellation, reset and same-phone retry."""
from pathlib import Path
import runpy
import secrets
from types import SimpleNamespace
from playwright.sync_api import expect

checks = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('verify-browser.py'))))


def check(browser, base, entry):
    studio = checks.create_page(browser)
    studio.goto(entry.as_uri(), wait_until='commit')
    studio.wait_for_url(base + '/#bootstrap=*', wait_until='domcontentloaded')
    studio.locator('input[name=login]').fill('owner')
    studio.locator('input[name=displayName]').fill('Демо')
    studio.locator('input[name=password]').fill(secrets.token_urlsafe(24))
    checks.click(studio, 'Создать профиль')
    checks.onboard(studio)
    quiz = dict(id='q', productId=None, question='Куда поедем?', options=['Казань', 'Иркутск'], correctIndex=1, durationSec=90)
    slide = dict(id='one', layout='interactive', productId=None, speakerNotes='',
                 data=dict(interactiveType='quiz', interactiveId='q', headline='Квиз', subtitle=''))
    config = dict(title='Reset', slides=[slide], products=[], speakers=[], polls={}, quizzes={'q': quiz})
    response = studio.request.post(base + '/api/studio/decks/import-json', data={'config': config})
    assert response.ok, response.text()[:300]
    deck = response.json()['deck']['id']
    url = base + '/api/studio/decks/' + deck
    assert studio.request.post(url + '/broadcast/start', data={}).ok
    director = browser.new_page(storage_state=studio.context.storage_state())
    guest = browser.new_page()
    for page in [studio, director, guest]:
        page.set_default_timeout(10000)
    director.goto(base + '/director/' + deck)
    guest.goto(base + '/join/' + deck)
    guest.locator('#aud-name').fill('Слушатель')
    checks.click(guest, 'Войти и участвовать')
    guest.locator('.aud-reactions').wait_for()
    checks.click(director, 'Запустить раунд')
    guest.locator('.aud-options button').nth(1).click()
    guest.get_by_text('Ответ принят.', exact=False).wait_for()
    studio.goto(base + '/studio/' + deck)
    field = studio.get_by_label('Вариант квиза 1', exact=True)
    field.fill('Омск')
    studio.get_by_label('Правильный вариант 1', exact=True).check()
    studio.keyboard.press('Control+s')
    reset = studio.get_by_role('button', name='Сбросить данные аудитории', exact=True).first
    reset.click()
    dialog = studio.get_by_role('dialog', name='Сбросить данные аудитории?')
    confirm = dialog.get_by_role('button', name='Сбросить навсегда')
    expect(confirm).to_be_disabled()
    checks.click(dialog, 'Отмена')
    expect(field).to_have_value('Омск')
    expect(guest.locator('.aud-options button').nth(1)).to_be_disabled()
    assert studio.request.get(url).json()['deck']['quizzes']['q']['correctIndex'] == 1
    reset.click()
    dialog.get_by_role('checkbox').check()
    confirm.click()
    studio.locator('.le-studio-actions').get_by_text('Сохранено', exact=True).wait_for()
    saved = studio.request.get(url).json()['deck']['quizzes']['q']
    assert saved['correctIndex'] == 0 and saved['options'] == ['Омск', 'Иркутск']
    checks.click(director, 'Запустить раунд')
    guest.locator('.aud-options button').filter(has_text='Омск').click()
    guest.get_by_text('Ответ принят.', exact=False).wait_for()
    print('PASS: locked quiz, cancel, confirm, saved draft and new answer on same phone')


if __name__ == '__main__':
    checks.main(check)
