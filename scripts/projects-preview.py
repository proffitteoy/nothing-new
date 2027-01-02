"""Exercise the shared home and study renderer and capture local evidence."""
import argparse
import base64
import io
import json
import math
import re
import struct
import sys
import wave
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', default='http://127.0.0.1:3152')
parser.add_argument('--output', type=Path, default=Path('.audit/projects-preview'))
parser.add_argument('--case', help='Run a single WIDTHxHEIGHT case')
parser.add_argument('--browser', help='Existing Chromium executable; otherwise Playwright Chromium')
parser.add_argument('--reference-url', help='Optional baseline desktop server for the project camera pixel comparison')
parser.add_argument('--connection-only', action='store_true', help='Check the persistent world, reversible camera, and home/project interactions')
parser.add_argument('--navigation-only', action='store_true', help='Check home text/preview links, keyboard access, and pending page navigation')
parser.add_argument('--loading-only', action='store_true', help='Hold outdoor assets while exercising the live cabin, then check recovery and cancellation')
parser.add_argument('--cabin-only', action='store_true', help='Test automatic ambience and desk gestures without music')
parser.add_argument('--posters', action='store_true', help='Capture day/detail/mobile posters from the actual WebGL renderer')
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)

# Keep the on-demand tests independent of the host's bandwidth estimate.
slow_connection = """Object.defineProperty(navigator, 'connection', {
    value: {effectiveType:'3g', downlink:1.5, rtt:300}
})"""


def capture_canvas(target, name):
    # The lake ripples and birds outside the desk now move with scene time.
    # Compare the same still pose on both routes, including both windows.
    target.emulate_media(reduced_motion='reduce')
    # Read in the render task. At the next animation frame the WebGL buffer
    # may already have been cleared by the compositor.
    encoded = target.evaluate("""()=>new Promise((resolve, reject)=>{
        const canvas=document.querySelector('[data-world-canvas]')||document.querySelector('[data-room-status] canvas');
        const timeout=setTimeout(()=>reject(Error('No frame rendered')), 10000);
        const observer=new MutationObserver(()=>{
            observer.disconnect();
            clearTimeout(timeout);
            resolve(canvas.toDataURL().split(',')[1]);
        });
        observer.observe(canvas,{attributes:true,attributeFilter:['data-triangles']});
        document.dispatchEvent(new Event('visibilitychange'));
    })""")
    target.emulate_media(reduced_motion='no-preference')
    data = base64.b64decode(encoded)
    from PIL import Image
    with Image.open(io.BytesIO(data)) as image:
        assert any(a != b for a, b in image.getextrema()[:3]), 'Blank WebGL capture'
    (args.output / (name + '.png')).write_bytes(data)
    return io.BytesIO(data)


if args.cabin_only:
    # Observe real Web Audio sources, including starts that reuse a decoded clip.
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=args.browser,
                                    args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce',
                                timezone_id='Asia/Shanghai')
        page.clock.set_fixed_time("2000-01-01T04:00:00Z")
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(
            args.url + '/') else route.abort())
        page.route('**/api/music**', lambda route: route.fulfill(json=[]))
        page.route('**/anime/latest.json', lambda route: route.fulfill(status=503, json={}))
        page.add_init_script("""
            Object.defineProperty(navigator,'userActivation',{value:{hasBeenActive:false}});
            window.clips=[];
            const connect=AudioNode.prototype.connect;
            AudioNode.prototype.connect=function(destination,...args){
                if(destination === this.context.destination){
                    window.meter=this.context.createAnalyser();
                    connect.call(this,window.meter);
                }
                return connect.call(this,destination,...args);
            };
            window.peak=()=>{
                const samples=new Float32Array(meter.fftSize);
                meter.getFloatTimeDomainData(samples);
                return Math.max(...samples.map(Math.abs));
            };
            const start=AudioBufferSourceNode.prototype.start;
            AudioBufferSourceNode.prototype.start=function(...args){
                const result=start.apply(this,args);
                const clip={loop:this.loop,seconds:this.buffer.duration,ended:false};
                this.addEventListener('ended',()=>clip.ended=true);
                window.clips.push(clip);
                window.cabinContext=this.context;
                return result;
            };
        """)
        requests = []
        page.on('request', lambda r: requests.append(r.url.split('/')[-1]) if r.url.endswith('.mp3') else None)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(args.url + '/projects', wait_until='domcontentloaded', timeout=60000)
        page.wait_for_selector('[data-room-status="ready"]', timeout=60000)
        page.wait_for_function("document.documentElement.classList.contains('splash-seen')")
        def button(name):
            return page.get_by_role('button', name=name, exact=True)
        expect(button("台灯")).to_have_count(0)
        expect(page.locator('select:visible')).to_have_count(0)
        assert not requests, requests
        page.mouse.click(306, 405)
        page.wait_for_function("clips.length===2 && cabinContext.state==='running'")
        assert sorted(requests) == ['lamp.mp3', 'leaves.mp3'], requests
        assert page.evaluate("clips.filter(c=>c.loop && c.seconds===32).length") == 1
        page.wait_for_function("clips.some(c=>!c.loop && c.seconds<0.3 && c.ended) && peak()>0.0001")
        page.mouse.click(345, 560)
        page.wait_for_function("clips.length===3")
        assert requests[-1] == 'coffee.mp3'
        page.mouse.click(1028, 418)
        page.wait_for_function("clips.length===4")
        assert requests[-1] == 'book.mp3'
        page.wait_for_timeout(180)
        assert page.evaluate("!clips[2].ended && clips[3].seconds<1"), 'Taking a book cut off the coffee'
        book = page.locator('dialog[data-book]')
        expect(book).to_have_attribute("data-book", "14")
        button('下一本').click()
        expect(book).to_have_attribute("data-book", "15")
        page.wait_for_function("clips.length>=5")
        assert requests[-1] == 'page.mp3'
        page.keyboard.press('PageUp')
        expect(book).to_have_attribute("data-book", "14")
        expect(page.locator("select:visible")).to_have_count(0)
        page.keyboard.press('Escape')
        expect(page.get_by_role("dialog")).to_have_count(0)
        page.mouse.move(880, 236)
        page.mouse.down()
        page.mouse.move(932, 208, steps=6)
        page.wait_for_function("clips.some(c=>c.loop && c.seconds<4)")
        page.mouse.up()
        page.wait_for_function("clips.filter(c=>c.loop && c.seconds<4).every(c=>c.ended)")
        button("撤销").click()
        expect(button("重做")).to_be_enabled()
        page.keyboard.press("Control+y")
        expect(button("擦除笔迹")).to_be_enabled()
        button("擦除笔迹").click()
        expect(button("擦除笔迹")).to_be_disabled()
        button("撤销").click()
        page.mouse.click(880, 236)
        pad = page.get_by_role("dialog", name="白板")
        expect(pad).to_be_visible()
        expect(button("导出笔迹")).to_be_enabled()
        button("清空笔迹").click()
        expect(button("导出笔迹")).to_be_disabled()
        button("撤销").click()
        expect(button("导出笔迹")).to_be_enabled()
        button("空白点阵纸").click()
        expect(pad.locator("canvas")).to_have_attribute("data-grid", "true")
        with page.expect_download() as download:
            button("导出笔迹").click()
        assert download.value.path().read_bytes()[:4] == b"\x89PNG"
        page.keyboard.press("Escape")
        expect(pad).not_to_be_visible()
        assert 'eraser.mp3' in requests
        button("声音设置").click()
        button("细雨敲窗").click()
        page.wait_for_function("clips.filter(c=>c.loop && c.seconds===32).length===2")
        button("夏夜蛙鸣").click()
        page.wait_for_function("clips.filter(c=>c.loop && c.seconds===32).length===3")
        button("关闭自然声").click()
        page.wait_for_function("clips.every(c=>!c.loop || c.ended)", timeout=900)
        page.wait_for_function("clips.every(c=>c.ended) && peak()===0")
        fx = page.get_by_role('slider', name='互动音效音量')
        fx.press('Home')
        expect(button("听风铃")).to_be_disabled()
        fx.press('End')
        button("听风铃").click()
        page.wait_for_function("peak()>0.001")
        assert requests[-1] == 'chime.mp3'
        button("互动音效").click()
        page.wait_for_function("cabinContext.state==='closed'")
        button("雪落松林").click()
        page.wait_for_function("cabinContext.state==='running' && peak()>0.0001")
        assert requests[-1] == 'snow.mp3'
        button("关闭声音设置").click()
        button("静音").press("Enter")
        page.wait_for_function("cabinContext.state==='closed'")
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('[data-room-status="ready"]', timeout=60000)
        expect(button("开启场景声音")).to_be_visible()
        page.mouse.click(306, 405)
        page.wait_for_timeout(350)
        assert page.evaluate("clips.length===0")
        page.route("**/home-window/leaves.mp3", lambda r: r.fulfill(status=503))
        button("声音设置").click()
        expect(fx).to_have_value('100')
        expect(button("互动音效")).to_have_attribute("aria-pressed", "false")
        button("风过林梢").click()
        retry = button("未能播放 · 重试")
        expect(retry).to_be_visible()
        button("关闭声音设置").click()
        button("静音").click()
        button("声音设置").click()
        expect(retry).to_have_count(0)
        assert not errors, errors
        browser.close()
    print('PASS cabin gestures / real audio / reading / whiteboard / mute')
    raise SystemExit(0)

if args.posters:
    with sync_playwright() as p:
        options = {'headless': True}
        if args.browser: options['executable_path'] = args.browser
        browser = p.chromium.launch(**options)
        for name, width, height in [('day',1430,1000),('detail',1430,1000),('mobile',750,1100)]:
            page = browser.new_page(viewport={'width':width,'height':height}, device_scale_factor=1,
                                    timezone_id='Asia/Shanghai')
            # Day zero is sunny in cabin-weather.ts. Leave animation timing live.
            page.clock.set_fixed_time("2000-01-01T04:00:00Z")
            page_errors = []
            page.on('pageerror', lambda error: page_errors.append(str(error)))
            page.goto(args.url+'/projects', wait_until='domcontentloaded', timeout=60000)
            expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status','ready',timeout=60000)
            canvas = page.locator('[data-world-canvas]')
            gutter = width - canvas.evaluate('el => el.clientWidth')
            page.set_viewport_size({'width': width + gutter, 'height': height})
            expect(canvas).to_have_js_property('width', width)
            page.wait_for_function("document.documentElement.classList.contains('splash-seen')",timeout=45000)
            if name == 'detail':
                page.get_by_role('button',name='自由查看',exact=True).click()
                page.mouse.move(width/2,height/2)
                page.mouse.wheel(0,-650)
            page.mouse.move(0,0)
            page.wait_for_timeout(1200)
            capture_canvas(page, name)
            assert not page_errors, page_errors
            print('POSTER',name,flush=True)
            page.close()
        browser.close()
    raise SystemExit(0)
ids = ['rumor', 'topp', 'iris', 'competitions', 'gudhi', 'animeko']
names = ['early-rumor-propagation-tda', 'topp', 'Iris-Terminal',
         'ai-data-competitions-ui', 'GUDHI/gudhi-devel', 'open-ani/animeko']
errors = []
results = []
music_requests = 0
audio = io.BytesIO()
with wave.open(audio, 'wb') as wav:
    wav.setnchannels(1)
    wav.setsampwidth(2)
    wav.setframerate(8000)
    wav.writeframes(b''.join(struct.pack('<h', int(800 * math.sin(i * math.tau * 220 / 8000)))
                             for i in range(8000 * 120)))


def music_route(route):
    global music_requests
    music_requests += 1
    route.fulfill(json=[{'id': 'projects-check', 'name': '本地验收音轨', 'artist': 'Test fixture',
                         'url': args.url + '/projects-check.wav', 'lrc': '[00:00.00]本地验收'}])


def audio_route(route):
    data = audio.getvalue()
    range_header = route.request.headers.get('range')
    headers = {'Accept-Ranges': 'bytes'}
    status = 200
    if range_header:
        start, end = range_header.removeprefix('bytes=').split('-')
        start, end = int(start), int(end) if end else len(data) - 1
        end = min(end, len(data) - 1)
        headers['Content-Range'] = f'bytes {start}-{end}/{len(data)}'
        data = data[start:end + 1]
        status = 206
    route.fulfill(status=status, content_type='audio/wav', headers=headers, body=data)


def ready(page):
    expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status', 'ready', timeout=45000)
    expect(page.locator('[data-room-hotspot="rumor"]')).to_be_visible()


def shot(page, name):
    page.wait_for_timeout(1100)  # Include the completed reveal.
    page.screenshot(path=str(args.output / f'{name}.png'), full_page=True)


def unobscured(locator):
    locator.scroll_into_view_if_needed()
    assert locator.evaluate('''el => {
      const r=el.getBoundingClientRect();
      const top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return top && (el===top || el.contains(top));
    }'''), f'Obscured control: {locator}'


def project_checks(page):
    for target, name in zip(ids, names):
        button = page.locator(f'[data-room-hotspot="{target}"]')
        unobscured(button)
        button.click()
        dialog = page.get_by_role('dialog')
        expect(dialog.get_by_role('heading', name=name, exact=True)).to_be_visible()
        expect(page.locator('[data-unified-scene]')).to_have_attribute('inert', '')
        link = dialog.get_by_role('link', name='查看上游仓库' if target in ids[4:] else '打开项目仓库')
        link.scroll_into_view_if_needed()
        unobscured(link)
        assert link.get_attribute('href').startswith('https://github.com/')
        page.keyboard.press('Escape')
        expect(dialog).to_have_count(0)
        expect(button).to_be_focused()


def directory_checks(page):
    rows = page.locator('details[open] article')
    expect(rows).to_have_count(6)
    for index, name in enumerate(names):
        row = rows.nth(index).get_by_role('button')
        row.click()
        expect(page.get_by_role('dialog').get_by_role('heading', name=name, exact=True)).to_be_visible()
        page.get_by_role('button', name='关闭详情').click()
        expect(row).to_be_focused()
    music = page.locator('details').get_by_role('button', name='音乐', exact=True)
    music.focus()
    page.keyboard.press('Enter')
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_role('heading', name='桌边的音乐', exact=True)).to_be_visible()
    expect(dialog).to_be_focused()
    expect(page.locator('a[href="/music"]')).to_have_count(0)
    page.keyboard.press('Escape')
    expect(dialog).to_have_count(0)
    expect(music).to_be_focused()



def navigation_checks(browser):
    for reduced in [False, True]:
        context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce' if reduced else 'no-preference')
        context.route('**/api/music?*', music_route)
        context.route('**/projects-check.wav', audio_route)
        context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, json={}))
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.url + '/', wait_until='networkidle')
        page.wait_for_function("document.documentElement.classList.contains('splash-seen')", timeout=30000)
        expect(page.locator('[data-world-canvas]')).to_have_count(1, timeout=45000)
        for method in ['text', 'preview', 'keyboard']:
            for entry in ['projects', 'anime', 'chatter', 'blog', 'papers', 'friends', 'about']:
                trigger = page.locator(f'[data-edge-trigger="{entry}"]')
                assert trigger.evaluate('el => el.tagName') == 'A'
                destination = trigger.get_attribute('href')
                if method == 'preview':
                    trigger.hover()
                    expect(trigger).to_have_attribute('aria-expanded', 'true')
                    link = page.locator(f'#home-{entry}-panel a')
                    assert link.get_attribute('href') == destination
                    expect(link.locator('img')).to_be_visible()
                    link.click()
                elif method == 'keyboard':
                    expect(trigger).to_have_js_property('inert', False)
                    trigger.focus()
                    expect(trigger).to_be_focused()
                    if entry == 'projects':
                        # Focus must survive the first occlusion pass after returning from /about.
                        expect(page.locator('[data-home-scene]')).to_have_attribute('data-home-surface', 'material', timeout=20000)
                        expect(trigger).to_be_focused()
                    page.keyboard.press('Enter')
                else:
                    trigger.locator('span').click()
                page.wait_for_url(args.url + destination)
                page.wait_for_timeout(350)
                assert page.url == args.url + destination, (method, entry, page.url)
                if entry == 'papers':
                    expect(page.get_by_role('button', name='TDA 周报', exact=True)).to_have_attribute('aria-pressed', 'true')
                    expect(page.locator('dialog[open]')).to_have_count(0)
                if entry == 'projects':
                    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'room')
                    return_window(page)
                else:
                    expect(page.locator('[data-home-project-track]')).to_have_count(0)
                    if entry == 'papers':
                        page.go_back()
                    else:
                        page.locator('header a[href="/"]').click()
                page.wait_for_url(args.url + '/')
                expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'window')
                if entry == 'projects':
                    page.wait_for_selector('[data-world-canvas][data-home-artwork=ready]', state='attached', timeout=60000)
                    expect(page.locator('[data-home-scene]')).to_have_attribute('data-home-surface', 'material')
                else:
                    expect(page.locator('[data-world-canvas]')).to_have_count(1, timeout=45000)
                results.append(f'{"reduced" if reduced else "motion"}/{method}/{entry}')
                print('PASS', results[-1], flush=True)
        for entry in ['contact']:
            trigger = page.locator(f'[data-edge-trigger="{entry}"]')
            assert trigger.evaluate('el => el.tagName') == 'BUTTON'
            trigger.click()
            expect(trigger).to_have_attribute('aria-expanded', 'true')
            page.keyboard.press('Escape')
            expect(trigger).to_have_attribute('aria-expanded', 'false')
            expect(trigger).to_be_focused()
        results.append(f'{"reduced" if reduced else "motion"}/panel-buttons-and-escape')
        context.close()

    # Keep a real Link response pending while the visitor dismisses the preview
    # and scrolls. The scene must not replace that requested page with /projects.
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    context.route('**/api/music?*', music_route)
    context.route('**/projects-check.wav', audio_route)
    context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, json={}))
    pending = []
    context.route(re.compile(r'.*/about\?.*'), lambda route: route.abort() if 'next-router-prefetch' in route.request.headers else pending.append(route))
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(args.url + '/', wait_until='domcontentloaded')
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')", timeout=30000)
    page.wait_for_selector('[data-world-canvas][data-home-artwork=ready]', state='attached', timeout=60000)
    page.locator('[data-edge-trigger="about"]').click()
    page.wait_for_timeout(150)
    assert pending, 'The page response must still be pending for this race check'
    page.keyboard.press('Escape')
    page.mouse.move(720, 400)
    page.mouse.wheel(0, -8000)
    page.wait_for_timeout(500)
    assert page.url == args.url + '/', page.url
    assert page.locator('#app-scroll-root').evaluate('el => el.scrollTop == 2 * el.clientHeight')
    for route in pending:
        route.continue_()
    page.wait_for_url(args.url + '/about')
    page.wait_for_timeout(500)
    assert page.url == args.url + '/about'
    results.append('pending-link/escape/wheel/keeps-requested-page')
    # Exercise the desktop room in a short window without the mobile redirect.
    page.set_viewport_size({'width': 540, 'height': 320})
    page.goto(args.url + '/projects#project=topp', wait_until='domcontentloaded')
    dialog = page.get_by_role('dialog', name='topp', exact=True)
    expect(dialog).to_be_visible()
    assert dialog.evaluate('el => (el.scrollTop = el.scrollHeight, el.scrollTop > 0)')
    close = dialog.get_by_role('button', name='关闭详情')
    expect(close).to_be_in_viewport(ratio=1)
    unobscured(close)
    close.click()
    expect(dialog).to_have_count(0)
    results.append('short-window/project-close-after-scroll')
    context.close()


# Reduced motion freezes the waves, but daylight still changes between page loads.
# Compare both entries at the same point in the Beijing sunset.
camera_time = "2026-12-26T11:30:00Z"


def compare_original_project_camera(browser, page):
    from PIL import Image, ImageChops, ImageStat
    actual = Image.open(capture_canvas(page, 'project-canvas')).convert('RGBA')
    # Compare the direct desktop entry with the shared-scene handoff. Mobile
    # clients intentionally redirect to notes and cannot supply a room reference.
    reference = browser.new_context(viewport={'width':1440,'height':900}, device_scale_factor=1,
                                    timezone_id='Asia/Shanghai')
    reference.route('**/api/music?*', music_route)
    reference.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, json={}))
    original = reference.new_page()
    original.clock.set_fixed_time(camera_time)
    original.goto((args.reference_url or args.url) + '/projects', wait_until='networkidle')
    ready(original)
    original.wait_for_function("document.documentElement.classList.contains('splash-seen')")
    expected = Image.open(capture_canvas(original, 'original-project-canvas')).convert('RGBA')
    assert actual.size == expected.size, (actual.size, expected.size)
    diff = ImageChops.difference(actual, expected)
    result = {'width':actual.width, 'height':actual.height, 'maxDifference':max(v[1] for v in diff.getextrema()), 'meanDifference':sum(ImageStat.Stat(diff).mean)/4}
    (args.output / 'project-camera-comparison.json').write_text(json.dumps(result,indent=2),encoding='utf8')
    assert result['meanDifference'] < .01, result
    reference.close()


def check_world_materials(page):
    result = page.evaluate("""() => new Promise(resolve => {
        const g=document.querySelector('[data-world-canvas]').getContext('webgl2');
        const original=g.drawElements, draws=[];
        g.drawElements=function(...args) {
            if(!g.getParameter(g.DRAW_FRAMEBUFFER_BINDING)) {
                const program=g.getParameter(g.CURRENT_PROGRAM);
                const source=g.getAttachedShaders(program).map(s=>g.getShaderSource(s)).join(' ');
                draws.push({architecture:source.includes('photoCoverage'),water:source.includes('sqrt(9.81*k)'),
                    surfaceInk:source.includes('uniform sampler2D uWindowInk'),
                    screenOverlay:source.includes('void shadeHome()'),
                    depthTest:g.isEnabled(g.DEPTH_TEST),depthWrite:g.getParameter(g.DEPTH_WRITEMASK),
                    worldProjection:source.includes('projectionMatrix*viewMatrix*world'),
                    movingPhoto:source.includes('riverHorizonPosition'),
                    waterNormal:source.includes('waterPoint') ? Array.from(g.getUniform(program,g.getUniformLocation(program,'modelMatrix')) || []).slice(8,11) : null});
            }
            return original.apply(this,args);
        };
        document.getElementById('app-scroll-root').dispatchEvent(new Event('home-project-frame'));
        let frames=0;
        const sample=()=>{if(++frames<30)requestAnimationFrame(sample);else{g.drawElements=original;resolve(draws);}};
        requestAnimationFrame(sample);
    })""")
    assert any(d['architecture'] and d['surfaceInk'] and d['worldProjection'] and d['depthTest'] and d['depthWrite'] for d in result), result
    assert any(d['water'] for d in result), result
    assert not any(d['screenOverlay'] or d['movingPhoto'] for d in result), result
    for draw in result:
        if draw['waterNormal']:
            x,y,z=draw['waterNormal']
            assert abs(x)+abs(z)<1e-8 and y>0, draw
    (args.output/'world-materials.json').write_text(json.dumps(result,indent=2),encoding='utf8')


def at_home_eye(page):
    # Pointer observation displaces the physical eye by up to 12mm/8mm.
    page.wait_for_function("""()=>{const c=document.querySelector('[data-world-canvas]');
        if(!c?.dataset.cameraPosition)return false;
        return c.dataset.cameraPosition.split(',').map(Number).every((v,i)=>Math.abs(v-[0,1.68,-.08][i])<[.013,.009,.00001][i]);}""")


def return_window(page):
    page.mouse.move(page.viewport_size['width']//2,page.viewport_size['height']//2)
    distance=page.locator('#app-scroll-root').evaluate('e=>2*e.clientHeight-e.scrollTop')
    page.mouse.wheel(0,distance)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage','window')


def connection_checks(browser):
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1,
                                  timezone_id='Asia/Shanghai')
    context.add_init_script(slow_connection)
    context.add_init_script("""(() => {
        window.worldContexts = new Set();
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(...args) {
            const context = original.apply(this, args);
            if (args[0].startsWith('webgl') && this.hasAttribute('data-world-canvas') && context)
                window.worldContexts.add(context);
            return context;
        };
    })()""")
    context.route('**/api/music?*', music_route)
    context.route('**/projects-check.wav', audio_route)
    context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, content_type='application/json', body='{}'))
    page = context.new_page()
    page.clock.set_fixed_time(camera_time)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda message: errors.append(message.text) if message.type=='error' and re.search(r'WebGL|Shader Error|VALIDATE_STATUS|GL_INVALID', message.text, re.I) else None)
    model_requests = []
    page.on('request', lambda request: model_requests.append(request.url) if '/projects-room/study.glb' in request.url else None)
    page.goto(args.url + '/', wait_until='networkidle')
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')", timeout=30000)
    expect(page.locator('[data-home-project-track]')).to_have_count(1)
    assert not model_requests, 'The window must not fetch the desk'
    page.wait_for_function("document.querySelector('[data-world-canvas]')?.dataset.homeArtwork === 'ready'", timeout=30000)
    world = page.locator('[data-world-canvas]').element_handle()
    assert world.get_attribute('data-river-state') == 'idle'
    page.mouse.move(720,450)
    page.mouse.wheel(0,240)
    page.wait_for_selector('[data-world-canvas][data-river-state=ready]', state='attached', timeout=60000)
    assert not model_requests, 'Exploring the lake must not fetch the desk'
    return_window(page)
    # The whiteboard also owns a 2D canvas. Only the world uses WebGL.
    expect(page.locator('canvas[data-world-canvas]')).to_have_count(1)
    results.append('single-shared-webgl-scene')
    river = json.loads(page.locator('[data-world-canvas]').get_attribute('data-river'))
    assert river['farTreeBatches'] == 3 and river['trees'] == 12480, river
    results.append('river/three-atlas-batches/preserved-tree-count')
    at_home_eye(page)
    check_world_materials(page)
    results.append('home/world-geometry/depth/planar-reflection')
    expect(page.locator('[data-home-scene]')).to_have_attribute('data-home-surface', 'material')
    assert page.locator('[data-home-ink]').evaluate_all("els=>els.length===10&&els.every(el=>getComputedStyle(el).opacity==='0')")
    trigger = page.locator('[data-edge-trigger="projects"]')
    original_box = trigger.bounding_box()
    page.mouse.move(1100, 240)
    page.wait_for_timeout(600)
    moved_box = trigger.bounding_box()
    assert abs(moved_box['x'] - original_box['x']) + abs(moved_box['y'] - original_box['y']) > .1
    assert trigger.evaluate("el=>el.style.transform.startsWith('matrix3d(')&&!el.inert")
    page.mouse.move(720, 450)
    results.append('home/material-ink/native-hit-areas-follow-physical-camera')
    for width, height in [(1024, 768), (2560, 1080), (800, 720), (1440, 900)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.mouse.move(width / 2, height / 2)
        page.wait_for_function("""() => {
            const stage=document.querySelector('[data-home-scene]');
            const canvas=document.querySelector('[data-world-canvas]');
            return stage.clientWidth===canvas.clientWidth && [...stage.querySelectorAll('[data-edge-trigger]')].every(el=>{
                const r=el.getBoundingClientRect();
                return !el.inert && r.left>=0 && r.right<=stage.clientWidth && r.width>=43 && r.width<=57;
            });
        }""")
        assert page.locator('[data-home-music] h2').evaluate("""el => {
            const stage=document.querySelector('[data-home-scene]'), css=getComputedStyle(stage);
            const range=document.createRange(); range.selectNodeContents(el);
            return range.getBoundingClientRect().top >= parseFloat(css.getPropertyValue('--view-y')) + parseFloat(css.getPropertyValue('--view-height'));
        }"""), 'The track title must be on the sill material, outside the transparent aperture'
    results.append('home/material-hit-areas-resize-with-architecture')
    reveal_samples = []
    # Small departures exposed the old double-landscape crossfade. Inspect the
    # actual rendered program at these positions, not just the two endpoints.
    for value in [-.01, -.03, -.06, -.2, -.45, .01, .03, .06, .12, .25, .32, .4, .45, .5, .53, .55, .56, .57, .6, .65, .72, .76, .78, .80, .82, .84, .9, 1, 0]:
        page.locator('#app-scroll-root').evaluate('(r,p)=>r.scrollTop=(2+(p<0?2:6)*p)*r.clientHeight', value)
        page.wait_for_function('(p)=>Math.abs(Number(document.getElementById("app-scroll-root").dataset.homeProjectProgress)-p)<.00001', arg=value)
        assert world.evaluate("c=>c.isConnected&&c===document.querySelector('[data-world-canvas]')")
        if value != 0:
            assert not page.locator('[data-world-canvas]').evaluate("c=>{const g=c.getContext('webgl2'),p=g.getParameter(g.CURRENT_PROGRAM);return g.getAttachedShaders(p).some(s=>g.getShaderSource(s).includes('void shadeHome()'));}")
        expect(page.locator('[data-return-window], [aria-label="场景快速导航"]')).to_have_count(0)
        reveal = float(page.locator('[data-world-canvas]').get_attribute('data-river-reveal'))
        if value <= 0:
            assert reveal == 0, (value, reveal)
        else:
            pose = [float(n) for n in page.locator('[data-world-canvas]').get_attribute('data-camera-position').split(',')]
            entry = [float(n) for n in page.locator('[data-world-canvas]').get_attribute('data-river-entry').split(',')]
            if pose[2] <= entry[2]-min(620, .6*(entry[2]+.08)): assert reveal == 0, (pose, entry, reveal)
            if 0 < reveal < 1: assert entry[2]-min(620, .6*(entry[2]+.08)) < pose[2] < entry[2]-min(165, .26*(entry[2]+.08)), (pose, entry, reveal)
            reveal_samples.append({'progress': value, 'reveal': reveal, 'position': pose, 'entry': entry})
        shot(page, 'path-' + str(value).replace('.', '_'))
    assert reveal_samples[0]['reveal'] == 0, reveal_samples
    assert any(0 < sample['reveal'] < 1 for sample in reveal_samples), reveal_samples
    assert reveal_samples[-1]['reveal'] == 1, reveal_samples
    assert all(a['reveal'] <= b['reveal'] for a, b in zip(reveal_samples, reveal_samples[1:])), reveal_samples
    (args.output / 'river-reveal.json').write_text(json.dumps(reveal_samples, indent=2), encoding='utf-8')
    check_world_materials(page)
    # Inspect the water plane again inside the river; local slopes must not tilt
    # the entire lake or displace the photographic mountain vertices.
    page.locator('#app-scroll-root').evaluate('r=>r.scrollTop=8*r.clientHeight')
    page.wait_for_function("document.querySelector('[data-world-canvas]').dataset.riverReveal==='1.000000'")
    check_world_materials_outdoor = page.evaluate("""()=>new Promise(resolve=>{
      const g=document.querySelector('[data-world-canvas]').getContext('webgl2'), original=g.drawElements;let found={normal:null,morph:null,terrainSeen:false,roomEnvironment:false,daylights:[]};
      g.drawElements=function(...args){
        if(!g.getParameter(g.DRAW_FRAMEBUFFER_BINDING)){
          const p=g.getParameter(g.CURRENT_PROGRAM), source=g.getAttachedShaders(p).map(s=>g.getShaderSource(s)).join(' ');
          if(source.includes('waterPoint')) {found.normal=Array.from(g.getUniform(p,g.getUniformLocation(p,'modelMatrix'))).slice(8,11);found.morph=source.includes('mix(position,riverWaterPosition');}
          if(source.includes('riverRock')) {found.terrainSeen=true;found.roomEnvironment ||= source.includes('#define USE_ENVMAP');found.daylights=[0,1].map(i=>g.getUniformLocation(p,'directionalLights['+i+'].direction')!==null);}
        }
        return original.apply(this,args);
      };
      document.getElementById('app-scroll-root').dispatchEvent(new Event('home-project-frame'));
      let frames=0;const sample=()=>{if(++frames<10)requestAnimationFrame(sample);else{g.drawElements=original;resolve(found);}};requestAnimationFrame(sample);
    })""")
    assert check_world_materials_outdoor and not check_world_materials_outdoor['morph'],check_world_materials_outdoor
    assert check_world_materials_outdoor['terrainSeen'] and not check_world_materials_outdoor['roomEnvironment'],check_world_materials_outdoor
    assert check_world_materials_outdoor['daylights']==[True,False],check_world_materials_outdoor
    x,y,z=check_world_materials_outdoor['normal']
    assert abs(x)+abs(z)<1e-8 and y>0,check_world_materials_outdoor
    page.locator('#app-scroll-root').evaluate('r=>r.scrollTop=2*r.clientHeight')
    results.append('river/shore-calibrated-entry/horizontal-lake/fixed-photo/no-navigation-hints')
    results.append('initial-small-scroll/midpoints/no-full-photo-overlay/reverse')
    for value in [-0.46, 0.35, -0.46, 0]:
        page.locator('#app-scroll-root').evaluate('(el,p) => el.scrollTop = (2 + (p<0?2:6)*p) * el.clientHeight', value)
        page.wait_for_function('(p) => Math.abs(Number(document.getElementById("app-scroll-root").dataset.homeProjectProgress)-p)<0.00001', arg=value)
        page.wait_for_timeout(250)
        if value == -0.46:
            pose = page.locator('[data-world-canvas]').get_attribute('data-camera-position')
            if 'desk_pose' in locals(): assert pose == desk_pose
            desk_pose = pose
            shot(page, 'interior-backtrack')
    results.append('reversible-spline/identical-resampled-pose')
    page.get_by_role('button', name='播放', exact=True).click()
    page.wait_for_function("document.querySelector('audio')?.currentTime > 0.1")
    audio_element = page.locator('audio').element_handle()
    playback_time = audio_element.evaluate('el => el.currentTime')
    home_top = page.locator('#app-scroll-root').evaluate('el => el.scrollTop')
    seek = page.get_by_role('slider', name='播放进度')
    seek.hover()
    page.mouse.down()
    page.mouse.move(720, 400)
    page.mouse.wheel(0, -600)
    page.wait_for_timeout(150)
    assert page.locator('#app-scroll-root').evaluate('el => el.scrollTop') == home_top
    page.mouse.up()

    player = page.locator('[data-home-music]').bounding_box()
    page.mouse.move(player['x'] + 20, player['y'] + 20)
    page.mouse.wheel(0, -2400)
    page.wait_for_timeout(200)
    assert page.locator('#app-scroll-root').evaluate('el => el.scrollTop') == home_top
    page.locator('[data-edge-trigger="projects"]').hover()
    expect(page.locator('[data-edge-trigger="projects"]')).to_have_attribute('aria-expanded', 'true')
    page.mouse.move(720, 400)
    page.mouse.wheel(0, -2400)
    page.wait_for_timeout(200)
    assert page.url == args.url + '/'
    assert page.locator('#app-scroll-root').evaluate('el => el.scrollTop') == home_top
    page.mouse.click(720, 400)
    page.mouse.wheel(0, -2400)
    page.wait_for_url(args.url + '/projects')
    ready(page)
    assert page.locator('[data-room-hotspot]:visible').count() == 9
    assert world.evaluate("c => c.isConnected && c === document.querySelector('[data-world-canvas]')")
    assert page.evaluate('window.worldContexts.size') == 1
    assert len(model_requests) == 1
    assert page.locator('[data-world-canvas]').get_attribute('data-camera-position') == '-0.62000,1.90000,2.72000'
    compare_original_project_camera(browser, page)
    results.append('original-project-camera/pixel-comparison')
    shot(page, 'unified-desk')
    results.append('same-canvas/desk-camera/player-and-preview-protection')
    page.locator('#app-scroll-root').evaluate('el => el.scrollTop = 2 * el.clientHeight')
    at_home_eye(page)
    page.locator('#app-scroll-root').evaluate('el => el.scrollTop = 0')
    page.wait_for_url(args.url + '/projects')
    ready(page)
    assert world.evaluate("c => c === document.querySelector('[data-world-canvas]')")
    results.append('route-handoff-preserves-unfinished-scroll-target')

    for target, name in zip(ids, names):
        button = page.locator(f'[data-room-hotspot="{target}"]')
        button.click()
        dialog = page.get_by_role('dialog')
        expect(dialog.get_by_role('heading', name=name, exact=True)).to_be_visible()
        assert dialog.get_by_role('link').get_attribute('href').startswith('https://github.com/')
        dialog.hover()
        page.mouse.wheel(0, 1200)
        page.wait_for_timeout(100)
        assert page.url == args.url + '/projects'
        page.keyboard.press('Escape')
        expect(button).to_be_focused()
    results.append('six-project-details/links/escape/scroll-protection')
    initial = page.locator('[data-room-hotspot="rumor"]').bounding_box()
    page.get_by_role('button', name='自由查看', exact=True).click()
    page.mouse.move(720, 500)
    page.mouse.wheel(0, 500)
    page.wait_for_timeout(300)
    assert page.url == args.url + '/projects'
    assert page.locator('#app-scroll-root').evaluate('el => el.scrollTop') == 0
    zoomed = page.locator('[data-room-hotspot="rumor"]').bounding_box()
    assert zoomed is None or abs(zoomed['x'] - initial['x']) + abs(zoomed['y'] - initial['y']) > 2
    page.mouse.move(360, 500)
    page.mouse.down()
    page.mouse.move(360 + 900 / (2 * .65), 500, steps=30)
    page.mouse.up()
    page.wait_for_function("(()=>{const q=document.querySelector('[data-world-canvas]').dataset.cameraQuaternion.split(',').map(Number);return 2*(q[0]**2+q[1]**2)-1 > .85;})()")
    assert world.evaluate("c => c.isConnected && c === document.querySelector('[data-world-canvas]')")
    shot(page, 'single-room-rear-view')
    results.append('single-room/reverse-view-with-same-canvas')
    page.get_by_role('button', name='结束自由查看', exact=True).click()
    page.wait_for_url(args.url + '/')
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'window')
    page.locator('#app-scroll-root').evaluate('el => el.scrollTop = 0')
    page.wait_for_url(args.url + '/projects')
    ready(page)
    assert world.evaluate("c => c.isConnected && c === document.querySelector('[data-world-canvas]')")
    page.wait_for_timeout(600)
    shot(page, 'single-room-restored-desk')
    page.get_by_role('button', name='自由查看', exact=True).click()
    page.locator('[data-room-hotspot="iris"]').click()
    page.keyboard.press('Escape')
    expect(page.get_by_role('dialog')).to_have_count(0)
    assert page.url == args.url + '/projects'
    expect(page.get_by_role('button', name='结束自由查看', exact=True)).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Escape')
    page.wait_for_url(args.url + '/')
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'window')
    results.append('free-view-return/button/escape/dialog-priority')
    # Turning and returning to the desk never reloads this visit or its audio.
    assert audio_element.evaluate("el => el.isConnected && el === document.querySelector('audio') && !el.paused")
    page.wait_for_function("document.querySelector('audio')?.currentTime > 0.1")
    playback_time = audio_element.evaluate('el => el.currentTime')
    page.mouse.move(720, 400)
    page.mouse.wheel(0, 12000)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'landscape')
    page.wait_for_function("(()=>{const d=document.querySelector('[data-world-canvas]').dataset;const e=d.riverEntry.split(',').map(Number);return d.cameraPosition.split(',').map(Number).every((v,i)=>Math.abs(v-[e[0]-76,e[1]+8.5344,e[2]+1000][i])<.00002);})()")
    expect(page.locator('canvas[data-world-canvas]')).to_have_count(1)
    assert page.locator('[data-home-ui]').evaluate('el => el.inert')
    shot(page, 'unified-lake')
    results.append('real-lake-camera/controls-inert')
    assert page.url == args.url + '/'
    page.mouse.wheel(0, -300)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'transition')
    page.mouse.wheel(0, -600)
    page.wait_for_timeout(200)
    page.mouse.move(720, 400)
    page.mouse.wheel(0, 200)
    page.wait_for_function("""() => {
        const root=document.getElementById('app-scroll-root');
        const distance=root.scrollTop/root.clientHeight-2;
        const target=Math.max(-1,Math.min(1,distance/(distance<0?2:6)));
        return root.dataset.homeProjectProgress===target.toFixed(5);
    }""", timeout=5000)
    stopped = page.locator('#app-scroll-root').get_attribute('data-home-project-progress')
    page.wait_for_timeout(300)
    assert page.locator('#app-scroll-root').get_attribute('data-home-project-progress') == stopped
    return_window(page)
    assert audio_element.evaluate("el => el === document.querySelector('audio') && !el.paused")
    assert audio_element.evaluate('el => el.currentTime') > playback_time
    assert not page.locator('[data-home-ui]').evaluate('el => el.inert')
    at_home_eye(page)
    results.append('three-states/native-wheel-reversal/same-audio')
    page.locator('#app-scroll-root').evaluate('el => el.scrollTop = 3.5 * el.clientHeight')
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress', '0.25000')
    page.goto(args.url + '/about', wait_until='domcontentloaded')
    page.wait_for_url(args.url + '/about')
    expect(page.locator('[data-home-project-track]')).to_have_count(0)
    page.go_back(wait_until='domcontentloaded')
    page.wait_for_url(args.url + '/')
    page.wait_for_selector('[data-world-canvas][data-river-state=ready]', state='attached', timeout=60000)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress', '0.25000')
    page.set_viewport_size({'width': 1280, 'height': 800})
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress', '0.25000')
    page.go_forward(wait_until='domcontentloaded')
    page.wait_for_url(args.url + '/about')
    page.go_back(wait_until='domcontentloaded')
    page.wait_for_url(args.url + '/')
    page.wait_for_selector('[data-world-canvas][data-river-state=ready]', state='attached', timeout=60000)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress', '0.25000')

    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('[data-world-canvas][data-river-state=ready]', state='attached', timeout=60000)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress', '0.25000', timeout=30000)
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')", timeout=30000)
    results.append('back-forward/refresh/normalized-checkpoint/resize')
    page.wait_for_selector('[data-world-canvas][data-home-artwork=ready]', state='attached', timeout=60000)
    page.mouse.move(640, 400)
    page.mouse.wheel(0, -8000)
    page.wait_for_url(args.url + '/projects')
    ready(page)
    page.locator('[data-room-hotspot="notes"]').click()
    page.wait_for_url(re.compile(r'.*/blog(?:/.*)?$'))
    expect(page.locator('[data-home-project-track]')).to_have_count(0)
    assert page.evaluate('scrollY') == 0
    results.append('normal-notes-route')
    print('PASS core three-state/input/return/history checks', flush=True)
    context.close()

    for width, height, reduced in [(1920, 1080, False), (1648, 928, False), (1440, 900, False), (1366, 768, False), (1280, 800, False), (1024, 768, False), (700, 800, False), (844, 480, False), (1440, 900, True)]:
        context = browser.new_context(viewport={'width': width, 'height': height}, reduced_motion='reduce' if reduced else 'no-preference')
        context.route('**/api/music?*', music_route)
        context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, content_type='application/json', body='{}'))
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.url + '/projects', wait_until='networkidle')
        ready(page)
        page.wait_for_function("document.documentElement.classList.contains('splash-seen')", timeout=30000)
        expect(page.locator('[data-home-project-track]')).to_have_count(1)
        page.mouse.move(width // 2, height // 2)
        page.mouse.wheel(0, 1200)
        page.wait_for_url(args.url + '/')
        page.wait_for_selector('[data-home-scene]')
        if page.locator('#app-scroll-root').get_attribute('data-home-project-stage') != 'window':
            return_window(page)
        expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'window')
        if reduced:
            page.mouse.move(width//2,height//2)
            page.mouse.wheel(0,240)
            page.wait_for_selector('[data-world-canvas][data-river-state=ready]', state='attached', timeout=60000)
            page.mouse.wheel(0,12000)
            expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage','landscape')
            page.wait_for_function("(()=>{const d=document.querySelector('[data-world-canvas]').dataset;const e=d.riverEntry.split(',').map(Number);return d.cameraPosition.split(',').map(Number).every((v,i)=>Math.abs(v-[e[0]-76,e[1]+8.5344,e[2]+1000][i])<.00002);})()")
            return_window(page)
            results.append('reduced-motion/absolute-camera-sampling')
        page.mouse.move(width//2,height//2)
        page.mouse.wheel(0, -2400)
        page.wait_for_url(args.url + '/projects')
        ready(page)
        context.close()
        results.append(f'desktop-wheel-roundtrip/{width}x{height}/reduced-{reduced}')
        print(f'PASS desktop {width}x{height} reduced={reduced}', flush=True)

    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    context.route('**/projects-room/study.glb', lambda route: route.abort())
    context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, content_type='application/json', body='{}'))
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(args.url + '/projects', wait_until='networkidle')
    expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status', 'error', timeout=45000)
    expect(page.locator('details article')).to_have_count(6)
    expect(page.locator('summary').filter(has_text='项目目录')).to_be_visible()
    results.append('model-failure/readable-six-projects')
    context.close()
    context = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
        user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')
    context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'), lambda route: route.fulfill(status=503, content_type='application/json', body='{}'))
    page = context.new_page()
    page.goto(args.url + '/', wait_until='networkidle')
    page.wait_for_url(re.compile(r'.*/blog(?:/.*)?$'))
    expect(page.locator('[data-home-project-track]')).to_have_count(0)
    context.close()
    results.append('mobile-home-redirect')


def recovery_checks(browser):
    # A failed model still exposes all six projects and the music entry.
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, reduced_motion='reduce')
    context.route('**/api/music?*', music_route)
    context.route('**/projects-check.wav', audio_route)
    # A proxy can return a successful HTML response for a missing model.
    context.route('**/projects-room/study.glb', lambda route: route.fulfill(status=200, body='<html>not a model</html>'))
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(args.url + '/projects', wait_until='domcontentloaded')
    status = page.locator('[data-room-status]')
    expect(status).to_have_attribute('data-room-status', 'error', timeout=45000)
    directory_checks(page)
    shot(page, 'load-failure')
    context.unroute('**/projects-room/study.glb')
    retry = page.get_by_role('button', name='进入 3D', exact=True)
    retry.click()
    ready(page)
    canvas = page.locator('[data-world-canvas]')
    lose = "c => c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()"
    canvas.evaluate(lose)
    expect(status).to_have_attribute('data-room-status', 'error', timeout=15000)
    retry.click()
    ready(page)
    expect(page.locator('details article')).to_have_count(0)
    results.append('study/directory/model-error/context-loss/retry')

    page.goto(args.url + '/', wait_until='domcontentloaded')
    poster = page.locator('[data-home-artwork-kind]')
    expect(poster).to_have_attribute('data-home-artwork-kind', 'scene', timeout=45000)
    expect(poster).to_have_attribute('data-home-artwork', 'ready', timeout=45000)
    # Lose the renderer away from the window, while the navigation is inert.
    ui = page.locator('[data-home-ui]')
    page.mouse.move(720, 450)
    page.mouse.wheel(0, 1320)
    expect(ui).to_have_js_property('inert', True)
    canvas.evaluate(lose)
    expect(poster).to_have_attribute('data-home-artwork-kind', 'static-fallback')
    expect(poster).to_have_attribute('data-home-artwork', 'ready')
    expect(poster).to_be_visible()
    expect(poster).to_have_css('opacity', '1')
    expect(ui).to_have_js_property('inert', False)
    expect(ui).to_have_css('opacity', '1')
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'window')
    shot(page, 'home-context-loss')
    page.get_by_role('button', name='重试 3D', exact=True).click()
    expect(poster).to_have_attribute('data-home-artwork-kind', 'scene', timeout=45000)
    expect(canvas).to_have_count(1)
    expect(canvas).to_have_attribute('data-home-artwork', 'ready', timeout=45000)
    expect(poster).to_be_hidden()
    results.append('home/context-loss/visible-poster/retry')
    context.close()

    # Keep the original URL blocked until the context closes. Both the
    # fallback and the retry must load independently of the first request.
    for path in ['/', '/projects']:
        context = browser.new_context(viewport={'width': 1440, 'height': 900})
        context.route('**/api/music?*', music_route)
        held = []
        context.route('**/home-window/summer-window.webp', lambda route: held.append(route))
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.url + path, wait_until='domcontentloaded')
        if path == '/projects':
            expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status', 'error', timeout=25000)
            directory_checks(page)
            page.get_by_role('button', name='进入 3D', exact=True).click()
            ready(page)
        else:
            poster = page.locator('[data-home-artwork-kind=static-fallback]')
            expect(poster).to_have_attribute('data-home-artwork', 'ready', timeout=25000)
            expect(poster).to_be_visible()
            page.get_by_role('button', name='重试 3D', exact=True).click()
            expect(page.locator('[data-world-canvas]')).to_have_attribute('data-home-artwork', 'ready', timeout=20000)
        assert held
        results.append(path + '/stalled-window-texture/fallback/retry')
        context.close()


def warmup_checks(browser):
    for case in ['idle', 'takeover', 'reverse', 'failure', 'hidden']:
        print('Checking background loading: ' + case, flush=True)
        context = browser.new_context(viewport={'width':1440, 'height':900}, reduced_motion='reduce')
        context.add_init_script("""Object.defineProperty(navigator, 'connection', {
            value: Object.assign(new EventTarget(), {effectiveType:'4g', downlink:10, rtt:40})
        })""")
        context.route('**/api/music?*', music_route)
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(error.stack))
        models, held = [], []
        def model(route):
            target = 'room' if route.request.url.endswith('/study.glb') else 'river'
            models.append(target)
            if len(models) == 1 and case == 'failure':
                route.fulfill(status=503)
            elif len(models) == 1 and case != 'idle':
                held.append(route)
            else:
                route.continue_()
        context.route('**/*.glb', model)
        with page.expect_request('**/projects-room/study.glb', timeout=15000) as download:
            page.goto(args.url, wait_until='domcontentloaded')
        canvas = page.locator('[data-world-canvas]')
        assert canvas.get_attribute('data-home-artwork') == 'ready'
        assert page.locator('html').get_attribute('data-startup-phase') == 'ready'
        identity = canvas.element_handle()
        root = page.locator('#app-scroll-root')
        if case == 'idle':
            expect(canvas).to_have_attribute('data-river-state', 'ready', timeout=60000)
            timings = page.evaluate("""() => {
                const mark = name => performance.getEntriesByName(name)[0].startTime
                const downloads = performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.glb'))
                return [mark('site:ready'), downloads[0].startTime, mark('site:room-prepared'),
                        downloads[1].startTime, mark('river:prepared')]
            }""")
            print('Window, study start/ready, river start/ready (ms)', timings, flush=True)
            assert timings == sorted(timings), timings
            expect(root).to_have_attribute('data-home-project-stage', 'window')
            expect(page.get_by_text('正在加载书房…')).to_have_count(0)
            page.mouse.move(720,450)
            page.mouse.wheel(0,-5000)
            ready(page)
            page.mouse.wheel(0,40000)
            expect(root).to_have_attribute('data-home-project-stage', 'landscape')
            assert models == ['room', 'river'], models
        elif case == 'failure':
            expect(canvas).to_have_attribute('data-river-state', 'ready', timeout=60000)
            expect(page.get_by_text('重试 3D')).to_have_count(0)
            page.mouse.move(720,450)
            page.mouse.wheel(0,-5000)
            ready(page)
            assert models == ['room', 'river', 'room'], models
        else:
            expect(page.get_by_text('正在加载书房…')).to_have_count(0)
            page.mouse.move(720,450)
            if case == 'takeover':
                page.mouse.wheel(0,-5000)
                expect(page.get_by_text('正在加载书房…')).to_be_visible()
                page.evaluate("navigator.connection.saveData=true; navigator.connection.dispatchEvent(new Event('change'))")
                held[0].continue_()
                ready(page)
                assert models == ['room'], models
            else:
                with page.expect_event('requestfailed', predicate=lambda request: request == download.value, timeout=10000):
                    if case == 'reverse':
                        page.mouse.wheel(0,240)
                    else:
                        page.evaluate("""Object.defineProperty(document,'hidden',{configurable:true,value:true})
                            document.dispatchEvent(new Event('visibilitychange'))""")
                held[0].abort()
                if case == 'reverse':
                    expect(canvas).to_have_attribute('data-river-state', 'ready', timeout=60000)
                    assert models[:2] == ['room', 'river'], models
                else:
                    page.wait_for_timeout(1000)
                    assert models == ['room'], models
                    page.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
                    page.wait_for_function("performance.getEntriesByName('site:room-prepared').length")
                    assert models == ['room', 'room'], models
        assert canvas.evaluate('(c,old)=>c===old', identity)
        results.append('warmup/' + case)
        context.close()


def loading_checks(browser):
    from PIL import Image, ImageChops
    def request_outdoors(page):
        # Keep the camera fixed for failure injection and before/after pixel checks.
        canvas = page.locator('[data-world-canvas]')
        expect(canvas).to_have_attribute('data-home-artwork', 'ready', timeout=45000)
        expect(canvas).to_have_attribute('data-river-state', 'idle')
        page.locator('#app-scroll-root').dispatch_event('home-river-request')
        expect(canvas).not_to_have_attribute('data-river-state', 'idle')

    def watch(page):
        page.add_init_script(slow_connection)
        page.on('pageerror', lambda error: errors.append(error.stack))
        page.on('console', lambda msg: errors.append(msg.text) if msg.type=='error' and re.search(r'WebGL|Shader Error|GL_INVALID|VALIDATE_STATUS',msg.text) else None)

    # A fast 503 used to be forgotten between navigation prewarm and parsing.
    context = browser.new_context(viewport={'width':1440, 'height':900})
    attempts, prints = [], []
    def unavailable(route):
        attempts.append(route.request.url)
        route.fulfill(status=503, body='unavailable')
    model = '**/projects-room/study.glb'
    context.route(model, unavailable)
    page = context.new_page()
    watch(page)
    page.goto(args.url + '/projects', wait_until='domcontentloaded')
    expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status', 'error', timeout=20000)
    assert len(attempts) == 1, attempts
    context.unroute(model)
    context.route('**/projects-room/wall-scrolls.webp', lambda route: prints.append(route))
    page.get_by_role('button', name='进入 3D', exact=True).click()
    canvas = page.locator('[data-world-canvas]')
    expect(page.locator('[data-room-status]')).to_have_attribute('data-room-status', 'ready', timeout=12000)
    assert prints, 'The optional scroll must start without holding the first draw'
    for route in prints: route.continue_()
    # A visible window may lose focus to another app without becoming hidden.
    mark = page.locator('header [data-rotor]')
    page.evaluate("""() => {
        Object.defineProperty(document, 'hasFocus', {configurable: true, value: () => false})
        window.dispatchEvent(new Event('blur'))
    }""")
    page.wait_for_timeout(400)
    frames = canvas.get_attribute('data-render-frames')
    rotation = mark.get_attribute('transform')
    expect(canvas).not_to_have_attribute('data-render-frames', frames, timeout=1500)
    expect(mark).not_to_have_attribute('transform', rotation, timeout=1500)
    page.evaluate("""() => {
        delete document.hasFocus
        window.dispatchEvent(new Event('focus'))
    }""")
    results.append('study/visible-without-focus')
    page.locator('[data-room-hotspot="rumor"]').click()
    expect(page.get_by_role('dialog')).to_be_visible()
    page.wait_for_timeout(400)
    frames = canvas.get_attribute('data-render-frames')
    rotation = mark.get_attribute('transform')
    page.wait_for_timeout(600)
    assert canvas.get_attribute('data-render-frames') == frames, 'Rendering behind the project detail'
    assert mark.get_attribute('transform') == rotation, 'Hidden navigation kept animating'
    page.keyboard.press('Escape')
    expect(canvas).not_to_have_attribute('data-render-frames', frames)
    expect(mark).not_to_have_attribute('transform', rotation)
    results.append('study/single-download/manual-retry/nonblocking-artwork/detail-pause')
    context.close()

    context = browser.new_context(viewport={'width':1440, 'height':900})
    context.add_init_script("localStorage.setItem('home-sounds','off')")
    context.route('**/api/music?*', lambda route: route.fulfill(json=[]))
    photos = []
    context.route('**/home-window/studio-print.webp', lambda route: photos.append(route))
    page = context.new_page()
    watch(page)
    page.goto(args.url, wait_until='domcontentloaded')
    canvas = page.locator('[data-world-canvas]')
    expect(canvas).to_have_attribute('data-home-artwork', 'ready', timeout=12000)
    assert photos
    for route in photos: route.continue_()
    expect(page.locator('[data-home-photo]')).to_have_attribute('data-printed', '')
    page.mouse.move(550,420)
    page.mouse.move(-5,-5)
    # Stay past the old eight-second cutoff without any events waking the scene.
    page.wait_for_timeout(9500)
    frames = canvas.get_attribute('data-render-frames')
    page.wait_for_timeout(800)
    assert int(canvas.get_attribute('data-render-frames')) - int(frames) >= 8, 'Visible window stalled after pointer leave'
    page.evaluate("""() => {
        const root = document.getElementById('app-scroll-root')
        root.addEventListener('home-sound', e => window.breeze = e.detail, {once: true})
        root.dispatchEvent(new CustomEvent('home-interact', {detail: 'breeze'}))
    }""")
    assert page.evaluate("window.breeze") == 'chime'
    page.evaluate("""() => {
        Object.defineProperty(document,'hidden',{configurable:true,value:true})
        document.dispatchEvent(new Event('visibilitychange'))
    }""")
    frames = canvas.get_attribute('data-render-frames')
    page.wait_for_timeout(800)
    assert canvas.get_attribute('data-render-frames') == frames, 'Hidden page kept drawing'
    page.evaluate("""() => {
        delete document.hidden
        document.dispatchEvent(new Event('visibilitychange'))
    }""")
    expect(canvas).not_to_have_attribute('data-render-frames', frames)
    results.append('window/nonblocking-print/continuous-animation/hidden-pause/resume')
    context.close()

    # A reversal during the first study download should move immediately,
    # and a failed study must be recoverable without remounting the window.
    context = browser.new_context(viewport={'width':1440, 'height':900}, reduced_motion='reduce')
    context.route('**/api/music?*', music_route)
    desk = []
    context.route('**/projects-room/study.glb', lambda route: desk.append(route))
    page = context.new_page()
    watch(page)
    page.goto(args.url, wait_until='domcontentloaded')
    canvas = page.locator('[data-world-canvas]')
    expect(canvas).to_have_attribute('data-home-artwork', 'ready', timeout=45000)
    identity = canvas.element_handle()
    assert not desk
    page.mouse.move(720,450)
    with page.expect_request('**/projects-room/study.glb'):
        page.mouse.wheel(0,-5000)
    expect(page.get_by_text('正在加载书房…')).to_be_visible()
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage','window')
    page.mouse.wheel(0,240)
    expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage','transition')
    desk[0].abort()
    retry = page.get_by_role('button', name='重试 3D', exact=True)
    expect(retry).to_be_visible()
    context.unroute('**/projects-room/study.glb')
    page.mouse.wheel(0,-5000)
    retry.click()
    ready(page)
    assert canvas.evaluate('(c,old)=>c===old', identity)
    results.append('study/reverse-before-download/retry-with-same-window')
    context.close()

    for path in ['/', '/projects']:
        for asset in ['*.glb', '*.webp']:
            print('Checking loading: ' + path + ' ' + asset, flush=True)
            context = browser.new_context(viewport={'width':1440, 'height':900}, reduced_motion='reduce')
            context.route('**/api/music?*', music_route)
            context.route('**/projects-check.wav', audio_route)
            context.route('**/api/papers**', lambda route: route.fulfill(json={'reports':[], 'latest':None, 'issues':[]}))
            held = []
            pattern = '**/home-river/' + asset
            context.route(pattern, lambda route: held.append(route))
            page = context.new_page()
            # Match both camera and sun. Loading can take several real seconds.
            page.clock.set_fixed_time(camera_time)
            watch(page)
            page.goto(args.url + path, wait_until='domcontentloaded')
            canvas = page.locator('[data-world-canvas]')
            with page.expect_request(pattern, timeout=10000):
                request_outdoors(page)
            page.wait_for_function("document.documentElement.dataset.startupPhase==='ready'")
            page.wait_for_function("document.querySelector('[data-world-canvas]')?.dataset.riverState==='loading'")
            identity = canvas.element_handle()
            expect(page.locator('canvas[data-world-canvas]')).to_have_count(1)
            name = ('home' if path == '/' else 'projects') + ('-model' if asset == '*.glb' else '-texture')
            before = args.output / (name + '-before.png')
            if path == '/projects':
                page.locator('[data-room-hotspot="rumor"]').click()
                expect(page.get_by_role('dialog')).to_be_visible()
                page.keyboard.press('Escape')
                page.get_by_role('button', name='自由查看', exact=True).click()
                page.get_by_role('button', name='结束自由查看', exact=True).click()
                page.wait_for_url(args.url + '/')
                page.mouse.move(720,450)
                page.mouse.wheel(0,-5000)
                page.wait_for_url(args.url + '/projects')
                ready(page)
            else:
                page.mouse.move(720,450)
                page.mouse.wheel(0,10000)
                expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress','0.32000')
                page.mouse.wheel(0,-5000)
                page.wait_for_url(args.url + '/projects')
                ready(page)
                page.mouse.wheel(0,5000)
                page.wait_for_url(args.url + '/')
                page.mouse.wheel(0,10000)
                expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress','0.32000')
                # Pin the camera to the same lake pose for the pixel comparison.
                # Otherwise it will resume the pending trip as soon as the river is ready.
                page.locator('#app-scroll-root').evaluate("root => root.scrollTop = 3.92 * root.clientHeight")
            page.mouse.move(1,1)
            page.wait_for_timeout(200)
            canvas.screenshot(path=str(before))
            assert held, 'Outdoor preload did not start'
            context.unroute(pattern)
            for route in held: route.continue_()
            expect(canvas).to_have_attribute('data-river-state', 'ready', timeout=60000)
            assert canvas.evaluate('(c,old)=>c===old', identity)
            page.mouse.move(1,1)
            page.wait_for_timeout(200)
            after = args.output / (name + '-after.png')
            canvas.screenshot(path=str(after))
            difference = ImageChops.difference(Image.open(before).convert('RGB'),Image.open(after).convert('RGB'))
            assert difference.getbbox() is None, (name, difference.getextrema())
            page.mouse.move(720,450)
            page.mouse.wheel(0,40000)
            expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-progress','1.00000',timeout=30000)
            results.append(name + '/interactive-before-outdoor/same-canvas/pixel-identical/enter-river')
            context.close()

    for path in ['/', '/projects']:
        context = browser.new_context(viewport={'width':1440, 'height':900})
        context.route('**/api/music?*', music_route)
        context.route('**/projects-check.wav', audio_route)
        context.route('**/home-river/*.glb', lambda route: route.fulfill(status=200, body='truncated') if path == '/' else route.abort())
        page = context.new_page()
        watch(page)
        page.goto(args.url + path, wait_until='domcontentloaded')
        request_outdoors(page)
        canvas = page.locator('[data-world-canvas]')
        expect(canvas).to_have_attribute('data-river-state','error',timeout=60000)
        expect(canvas).to_have_attribute('data-home-artwork','ready')
        identity = canvas.element_handle()
        if path == '/projects':
            page.locator('[data-room-hotspot="rumor"]').click()
            expect(page.get_by_role('dialog')).to_be_visible()
            page.keyboard.press('Escape')
        context.unroute('**/home-river/*.glb')
        page.evaluate("window.dispatchEvent(new Event('online'))")
        expect(canvas).to_have_attribute('data-river-state','ready',timeout=60000)
        assert canvas.evaluate('(c,old)=>c===old',identity)
        results.append(path + '/outdoor-failure-keeps-cabin/retry-without-remount')
        context.close()

    context = browser.new_context(viewport={'width':1440, 'height':900})
    held = []
    context.route('**/api/music?*', music_route)
    context.route('**/home-river/*.glb', lambda route: held.append(route))
    page = context.new_page()
    watch(page)
    page.goto(args.url, wait_until='domcontentloaded')
    with page.expect_request('**/home-river/*.glb') as download:
        request_outdoors(page)
    with page.expect_event('requestfailed', predicate=lambda request: request == download.value, timeout=10000):
        page.evaluate("document.querySelector('a[href=\"/about\"]').click()")
    page.wait_for_url(args.url+'/about')
    expect(page.locator('[data-world-canvas]')).to_have_count(0)
    results.append('outdoor-download/aborted-on-navigation')
    context.close()

    context = browser.new_context(viewport={'width':1440, 'height':900})
    context.add_init_script("""(() => {
        window.holdRiverCompiler=true;
        const getContext=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(...args) {
            const gl=getContext.apply(this,args);
            if(args[0]==='webgl2' && gl && this.hasAttribute('data-world-canvas')) {
                const canvas=this, getParameter=gl.getProgramParameter.bind(gl);
                gl.getProgramParameter=(program,key)=>{
                    if(key===0x91B1 && window.holdRiverCompiler && canvas.dataset.homeArtwork==='ready') {
                        window.riverCompilerHeld=true;return false;
                    }
                    return getParameter(program,key);
                };
            }
            return gl;
        };
    })()""")
    context.route('**/api/music?*', music_route)
    page = context.new_page()
    watch(page)
    page.goto(args.url, wait_until='domcontentloaded')
    request_outdoors(page)
    page.wait_for_function('window.riverCompilerHeld===true', timeout=60000)
    canvas = page.locator('[data-world-canvas]')
    frames = int(canvas.get_attribute('data-render-frames'))
    page.wait_for_timeout(300)
    assert int(canvas.get_attribute('data-render-frames')) > frames, 'Compilation paused cabin draws'
    page.evaluate("document.querySelector('a[href=\"/about\"]').click()")
    page.wait_for_url(args.url+'/about')
    page.evaluate('window.holdRiverCompiler=false')
    page.wait_for_timeout(500)
    expect(page.locator('[data-world-canvas]')).to_have_count(0)
    results.append('cancel-during-shader-compilation/live-cabin/disposed')
    context.close()


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=args.browser)
    if args.loading_only:
        warmup_checks(browser)
        loading_checks(browser)
        recovery_checks(browser)
        browser.close()
        (args.output/'report.json').write_text(json.dumps({'matrix':results,'pageErrors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
        assert not errors, errors
        print('PASS loading checks: ' + str(len(results)),flush=True)
        sys.exit(0)
    if args.navigation_only:
        navigation_checks(browser)
        browser.close()
        (args.output / 'navigation-report.json').write_text(json.dumps({'checks': results, 'pageErrors': errors}, indent=2), encoding='utf-8')
        assert not errors, errors
        print('PASS', ', '.join(results), flush=True)
        sys.exit(0)
    if args.connection_only:
        try:
            connection_checks(browser)
        except Exception:
            (args.output / 'connection-failure.json').write_text(json.dumps({'passed': results, 'pageErrors': errors}, indent=2), encoding='utf-8')
            for i, context in enumerate(browser.contexts):
                for j, failed_page in enumerate(context.pages):
                    print('FAILURE STATE', failed_page.evaluate('()=>({url:location.href,classes:document.documentElement.className,data:{...document.documentElement.dataset}})'), errors, flush=True)
                    failed_page.screenshot(path=str(args.output / f'failure-{i}-{j}.png'))
            raise
        browser.close()
        (args.output / 'connection-report.json').write_text(json.dumps({'matrix': results, 'pageErrors': errors,
            'music': 'Local browser fixture; unchanged root Provider and real audio element',
            'scope': 'Physical window with persistent depth-tested architecture; mirrored scene water; continuous turn; original project camera; reversible shared scene'}, indent=2), encoding='utf-8')
        assert not errors, errors
        print('PASS', ', '.join(results), flush=True)
        sys.exit(0)
    matrix = [(1440, 1000), (1366, 850), (960, 800), (768, 1024), (390, 844), (320, 568), (844, 390)]
    if args.case:
        matrix = [(w, h) for w, h in matrix if args.case == f'{w}x{h}']
        if not matrix:
            parser.error('Unknown --case viewport')
    for width, height in matrix:
        label = f'{width}x{height}'
        mobile = width < 900
        options = {'viewport': {'width': width, 'height': height}, 'device_scale_factor': 1,
                   'color_scheme': 'dark' if width in (960, 390) else 'light',
                   'reduced_motion': 'reduce' if width in (960, 320) else 'no-preference'}
        if mobile:
            options.update(is_mobile=True, has_touch=True,
                           user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1')
        context = browser.new_context(**options)
        context.add_init_script("localStorage.setItem('blog-theme','dark');"
                                "localStorage.setItem('blog-theme-override-until',String(Date.now()+3600000))")
        context.route('**/api/music?*', music_route)
        context.route('**/projects-check.wav', audio_route)
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        music_requests_before = music_requests
        page.goto(args.url + '/projects', wait_until='domcontentloaded', timeout=60000)
        expect(page.locator('html')).not_to_have_class(re.compile(r'.*\bdark\b.*'))
        if mobile:
            page.wait_for_url(re.compile(r'.*/blog(?:/.*)?$'))
            expect(page.locator('[data-home-project-track], [data-world-canvas]')).to_have_count(0)
            label += '-redirect'
        else:
            ready(page)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), label
            expect(page.locator('[data-room-hotspot]:visible')).to_have_count(9)
            canvas = page.locator('[data-world-canvas]')
            assert int(canvas.get_attribute('data-triangles')) > 50000
            original = canvas.evaluate('el => el.width')
            page.set_viewport_size({'width': width + 120, 'height': height})
            page.wait_for_function("w => document.querySelector('[data-world-canvas]').width !== w", arg=original)
            page.set_viewport_size({'width': width, 'height': height})
            expect(canvas).to_have_js_property('width', original)
            shot(page, label)
            if width == 1366:
                # Pick up the figurine on the bookcase in the actual desk view.
                page.mouse.click(911, 311)
                item = page.get_by_role('dialog', name='幸运星 · 泉此方')
                expect(item).to_be_visible()
                shot(page, 'figurine')
                item.get_by_role('button', name='向右转').click()
                shot(page, 'figurine-side')
                item.get_by_role('button', name='放回').click()
                expect(item).to_be_hidden()
            project_checks(page)
            assert music_requests == music_requests_before, 'The unopened room must not request music'
            headphones = page.locator('[data-room-hotspot="headphones"]')
            headphones.focus()
            page.keyboard.press('Enter')
            dialog = page.get_by_role('dialog')
            expect(dialog.get_by_role('heading', name='桌边的音乐', exact=True)).to_be_visible()
            dialog.get_by_role('button', name='继续播放', exact=True).click()
            page.wait_for_function("document.querySelector('audio')?.currentTime > 0.1")
            expect(page.locator('audio')).to_have_count(1)
            page.keyboard.press('Escape')
            expect(headphones).to_be_focused()
            audio_element = page.locator('audio').element_handle()
            playback_time = audio_element.evaluate('el => el.currentTime')
            page.locator('[data-room-hotspot="notes"]').click()
            page.wait_for_url(re.compile(r'.*/blog(?:/.*)?$'))
            page.wait_for_function('''({audio, time}) => audio.isConnected &&
                document.querySelector('audio') === audio && !audio.paused && audio.currentTime > time''',
                arg={'audio': audio_element, 'time': playback_time})
            page.go_back(wait_until='domcontentloaded')
            ready(page)
            assert audio_element.evaluate("el => el === document.querySelector('audio') && !el.paused")
            assert music_requests == music_requests_before + 1, 'Soft navigation must reuse the playlist'
            headphones.click()
            dialog.get_by_role('button', name='暂停播放', exact=True).click()
            page.wait_for_function("document.querySelector('audio')?.paused === true")
            page.keyboard.press('Escape')
            expect(headphones).to_be_focused()
        results.append(label)
        print('PASS', label, flush=True)
        context.close()

    recovery_checks(browser)
    browser.close()
(args.output / 'report.json').write_text(json.dumps({'matrix': results, 'pageErrors': errors,
    'music': 'Browser-only fixture; real Provider and HTMLAudioElement; external service not verified',
    'fallback': 'GLB request failure, context loss, retry passed'},ensure_ascii=False,indent=2),encoding='utf-8')
assert not errors, errors
print('PASS all matrix cases, GLB failure, context loss and retries', flush=True)
