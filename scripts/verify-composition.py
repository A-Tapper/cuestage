"""Exercise the editor's canvas components without a server or a real deck."""
import os
import runpy
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
fixture = '''
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { CanvasSlideLayout } from './apps/web/src/slides/layouts/CanvasSlideLayout';
import { CanvasCompositionProvider } from './apps/web/src/canvas/CanvasComposition';
import { CanvasLayers } from './apps/web/src/canvas/CanvasLayers';
const original = [40, 260, 600, 920].map((x,i) => ({
  id:'ABCD'[i], type:'shape', x, y:50 + 10*i, w:100, h:90, zIndex:1
}));
function Editor() {
  const [id, select] = useState(null);
  const [elements, edit] = useState(window.saved ?? original);
  window.items = elements;
  const slide = { id:'test', layout:'canvas', data:{elements} };
  return <CanvasCompositionProvider slide={slide} selectedId={id} select={select} change={(_,fn)=>edit(fn)}>
    <div style={{ width:1280, height:720 }}>
      <CanvasSlideLayout interactive slide={slide} selectedElementId={id} onSelectElement={select} onUpdateElement={()=>{}}/>
    </div>
    <CanvasLayers label={item=>item.id}/>
  </CanvasCompositionProvider>;
}
createRoot(document.getElementById('root')).render(<Editor/>);
'''


def run(page, bundle, saved=None):
    page.set_content('<style>.relative{position:relative}.absolute{position:absolute}.w-full{width:100%}.h-full{height:100%}.pointer-events-none{pointer-events:none}</style><div id="root"></div>')
    page.evaluate('items => window.saved = items', saved)
    page.add_script_tag(path=str(bundle))
    page.locator('[data-canvas-el=A]').wait_for()


def verify(page, bundle):
    run(page, bundle)
    def click(name):
        page.get_by_role('button', name=name, exact=True).click()

    def items():
        return page.evaluate('window.items')

    a = page.locator('[data-canvas-el=A]')
    a.click()
    page.locator('[data-canvas-el=B]').click(modifiers=['Shift'])
    page.get_by_label('Выделить: C').check()
    click('Равные интервалы по горизонтали')
    assert items()[1]['x'] == 320
    click('Сверху')
    assert [i['y'] for i in items()] == [50, 50, 50, 80]
    click('Сгруппировать')
    box = a.bounding_box()
    x, y = box['x'] + 30, box['y'] + 30
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 217, y + 34, steps=8)
    page.wait_for_function('window.items[0].x===260')
    assert [i['x'] for i in items()] == [260, 540, 820, 920]
    assert items()[2]['y'] == 80
    page.mouse.up()
    click('На передний план')
    assert [i['zIndex'] for i in items()] == [2, 3, 4, 1]
    click('Заблокировать: Группа (3) · A')
    click('Скрыть: D')
    saved = items()
    run(page, bundle, saved)
    assert page.locator('[data-canvas-el=D]').count() == 0
    assert a.evaluate('el=>getComputedStyle(el).pointerEvents') == 'none'
    click('Показать: D')
    click('Разблокировать: Группа (3) · A')
    a.click()
    page.keyboard.press('ArrowDown')
    page.wait_for_function('window.items[0].y===82')
    assert [i['y'] for i in items()] == [82, 82, 82, 80]
    page.keyboard.press('Control+d')
    page.wait_for_function('window.items.length===7')
    assert items()[4]['groupId'] != items()[0]['groupId']
    page.keyboard.press('Delete')
    page.wait_for_function('window.items.length===4')
    a.click()
    click('Разгруппировать')
    assert not any(i.get('groupId') for i in items())
    page.locator('.ep-element', has_text='D').drag_to(page.locator('.ep-element', has_text='C'), target_position={'x': 20, 'y': 1})
    assert [i['zIndex'] for i in items()] == [1, 2, 3, 4], items()
    box = a.bounding_box()
    x, y = box['x'] + 30, box['y'] + 30
    page.keyboard.down('Alt')
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 181, y + 3, steps=4)
    page.mouse.up()
    page.keyboard.up('Alt')
    assert [i['x'] for i in items()] == [441, 540, 820, 920]
    print('PASS: canvas groups, snapping, alignment, layer order, visibility, lock, JSON restore and keyboard')


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        bundle = Path(tmp) / 'fixture.js'
        subprocess.run(['node', '-e', '''require('esbuild').buildSync({stdin:{contents:require('fs').readFileSync(0,'utf8'),loader:'tsx',resolveDir:process.cwd()},bundle:true,jsx:'automatic',outfile:process.argv[1],alias:{'@annual/shared':'./packages/shared/src/index.ts'}})''', str(bundle)], cwd=root, input=fixture.encode(), check=True)
        browser = pw.chromium.launch(executable_path=os.getenv('CUESTAGE_EXPORT_BROWSER') or None)
        page = browser.new_page(viewport={'width': 1440, 'height': 1200})
        page.set_default_timeout(4000)
        runpy.run_path(str(Path(__file__).with_name('verify-browser.py')))['settle_new_tab'](page)
        page.route('**/*', lambda route: route.abort())
        verify(page, bundle)
        browser.close()
