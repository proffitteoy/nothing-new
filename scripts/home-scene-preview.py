"""Unified homepage acceptance. Evidence goes to --output (ignored by Git by default).

The default preview captures the homepage and its sidebars. For the shared 3D
scene use projects-preview.py --connection-only and home-3d-performance.py.
The snapshots mode updates public/page-previews/ from local pages. It may read
the public production anime data when local data is unavailable, while keeping
the current local renderer and styles. Synthetic fixtures are never published.

Requires Python Playwright and Pillow. The music fixture is local test audio;
it validates the real MusicProvider, not availability of an external music API.
"""
import argparse
import io
import json
import math
import re
from pathlib import Path
import struct
import time
import wave
from urllib.parse import urljoin, urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', default='http://127.0.0.1:3161')
parser.add_argument('--output', default='.sync/tmp-home-scene-evidence')
parser.add_argument('--browser', default='C:/Program Files/Google/Chrome/Application/chrome.exe')
parser.add_argument('--mode', choices=['preview', 'navigation', 'snapshots', 'preload'], default='preview')
args = parser.parse_args()
out = Path(args.output).resolve()
out.mkdir(parents=True, exist_ok=True)
results = []
errors = []

def check(name, detail=True):
    results.append({'check': name, 'detail': detail})
    (out / f'{args.mode}-report.json').write_text(json.dumps({'checks': results, 'pageErrors': errors}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(name, detail, flush=True)

audio = io.BytesIO()
with wave.open(audio, 'wb') as wav:
    wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(8000)
    wav.writeframes(b''.join(struct.pack('<h', int(500 * math.sin(i * math.tau * 220 / 8000))) for i in range(8000 * 90)))

def fixture(context):
    songs = [{'id': i, 'name': f'场景测试曲 {i}', 'artist': '本地音频夹具', 'url': args.url + '/__scene-test.wav',
              'cover': '/avatar.jpg', 'lrc': '[00:00.00]此刻，风从花间经过\n[00:05.00]把一首歌留在这里\n[00:30.00]轨迹仍在继续'} for i in [1,2]]
    context.route('**/api/music?*', lambda r: r.fulfill(json=songs))
    def serve_audio(route):
        data = audio.getvalue()
        match = re.fullmatch(r'bytes=(\d+)-(\d*)', route.request.headers.get('range', ''))
        if match:
            start = int(match[1])
            end = min(int(match[2]) if match[2] else len(data) - 1, len(data) - 1)
            route.fulfill(status=206, body=data[start:end + 1], content_type='audio/wav',
                headers={'Accept-Ranges':'bytes', 'Content-Range':f'bytes {start}-{end}/{len(data)}'})
        else:
            route.fulfill(body=data, content_type='audio/wav', headers={'Accept-Ranges':'bytes'})
    context.route('**/__scene-test.wav', serve_audio)

def context_for(browser, width=1440, height=900, reduced=False, dpr=1):
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=dpr,
        reduced_motion='reduce' if reduced else 'no-preference', timezone_id='Asia/Shanghai')
    fixture(context)
    return context

def visit(context):
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    response = page.goto(args.url, wait_until='domcontentloaded', timeout=120000)
    assert response and response.ok
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')")
    page.wait_for_selector('[data-home-scene]')
    page.wait_for_selector('[data-home-artwork=ready]', state='attached', timeout=60000)
    return page

def capture(page, name):
    page.screenshot(path=str(out / (name + '.png')))

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=args.browser, args=['--mute-audio'])
    if args.mode == 'navigation':
        check('environment', {'browser':browser.version, 'url':args.url,
            'music':'local WAV fixture; external music service not asserted'})
    if args.mode == 'snapshots':
        from PIL import Image
        snapshots = Path(__file__).resolve().parents[1] / 'public/page-previews'
        snapshots.mkdir(parents=True, exist_ok=True)
        context = browser.new_context(viewport={'width': 1280, 'height': 960}, reduced_motion='reduce')
        page = context.new_page()
        for route in ['projects', 'anime', 'chatter', 'blog', 'friends', 'about']:
            response = page.goto(args.url + '/' + route, wait_until='domcontentloaded', timeout=120000)
            assert response and response.ok
            page.wait_for_function("document.documentElement.classList.contains('splash-seen')")
            try:
                page.wait_for_load_state('networkidle', timeout=15000)
            except Exception:
                pass  # A slow external image must not prevent the local page capture.
            if route == 'projects':
                page.wait_for_selector('[data-world-canvas][data-home-artwork=ready]', state='attached', timeout=60000)
                expect(page.locator('#app-scroll-root')).to_have_attribute('data-home-project-stage', 'room')
            if route == 'anime' and page.get_by_role('heading', name='番剧数据暂时不可用').count():
                # Read real public data, never an old production screenshot or a test fixture.
                latest = context.request.get('https://nothing-new.cn/anime/latest.json')
                assert latest.ok, 'Public anime pointer unavailable; do not publish a fixture preview'
                pointer = latest.json()
                snapshot_response = context.request.get(urljoin('https://nothing-new.cn', pointer['snapshot']))
                assert snapshot_response.ok, 'Public anime snapshot unavailable'
                snapshot = snapshot_response.json()
                assert snapshot.get('version') == 1 and snapshot.get('items'), 'Invalid public anime snapshot'
                context.route('**/anime/latest.json', lambda r: r.fulfill(json={
                    **pointer, 'snapshot': '/__preview-real-anime.json'}))
                context.route('**/__preview-real-anime.json', lambda r: r.fulfill(json=snapshot))

                def public_anime_cover(r):
                    parsed = urlparse(r.request.url)
                    source = parse_qs(parsed.query).get('url', [''])[0]
                    if not source.startswith('/anime/blob/covers/'):
                        r.continue_()
                        return
                    cover = context.request.get('https://nothing-new.cn' + parsed.path + '?' + parsed.query)
                    r.fulfill(response=cover)

                context.route('**/_next/image?*', public_anime_cover)
                page.reload(wait_until='domcontentloaded', timeout=120000)
                page.get_by_role('heading', name='番剧', exact=True).wait_for(timeout=30000)
                check('anime: public real data with local renderer', {'source': pointer['snapshot'], 'count': len(snapshot['items'])})
            try:
                page.wait_for_function("""() => [...document.images].filter(img => {
                    const b = img.getBoundingClientRect();
                    return b.width && b.height && b.top < innerHeight && b.bottom > 0;
                }).every(img => img.complete && img.naturalWidth > 0)""", timeout=20000)
            except Exception:
                pass  # Keep a real page capture if an external cover cannot load.
            page.wait_for_timeout(1500)
            page.add_style_tag(content='nextjs-portal { display: none !important; }')
            Image.open(io.BytesIO(page.screenshot())).resize((888, 666)).save(snapshots / f'{route}.webp', quality=82)
            check(f'{route}: real page snapshot', {'url': page.url, 'headings': page.locator('h1').all_text_contents()})
        context.close()
    elif args.mode == 'preview':
        context = browser.new_context(viewport={'width': 1440, 'height': 900})
        page = visit(context)
        page.wait_for_timeout(3000)
        capture(page, 'home-preview')
        for entry in ['projects', 'papers', 'contact']:
            trigger = page.locator(f'[data-edge-trigger={entry}]')
            trigger.hover()
            page.wait_for_timeout(700)
            expect(trigger).to_have_attribute('aria-expanded', 'true')
            capture(page, 'home-preview-' + entry)
        check('real homepage preview', {'music': page.get_by_role('region', name='音乐控制').inner_text(), 'pageErrors': errors})
        assert not errors, errors
        context.close()
    elif args.mode == 'preload':
        for name, reduced, dpr, constrained in [('normal', False, 1, False), ('reduced-dpr2', True, 2, False), ('save-data', False, 1, True)]:
            context = context_for(browser, reduced=reduced, dpr=dpr)
            if constrained:
                context.add_init_script("Object.defineProperty(navigator, 'connection', {value: Object.assign(new EventTarget(), {saveData: true, effectiveType: '2g'})})")
            context.add_init_script("""window.addEventListener('site-startup-phase', () => {
                if (document.documentElement.dataset.startupPhase === 'ready')
                    window.__previewsAtReveal = [...document.querySelectorAll('[data-home-preview] img')]
                        .map(img => ({src: img.currentSrc, complete: img.complete && img.naturalWidth > 0}));
            })""")
            pending, requests = [], []

            def hold_preview(route):
                source = parse_qs(urlparse(route.request.url).query).get('url', [''])[0]
                preview = source.startswith('/_next/static/media/') and any(
                    Path(source).name.startswith(entry + '.') for entry in ['projects', 'anime', 'chatter', 'blog', 'friends', 'about'])
                if preview or source == '/profile-studio.png':
                    requests.append(route.request.url)
                    pending.append(route)
                else:
                    route.continue_()

            context.route('**/_next/image?*', hold_preview)
            page = context.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            response = page.goto(args.url, wait_until='domcontentloaded', timeout=120000)
            assert response and response.ok
            page.wait_for_function("document.querySelectorAll('[data-home-preview] img[loading=eager]').length === 7")
            deadline = time.monotonic() + 5
            while len(pending) < 7 and time.monotonic() < deadline:
                page.wait_for_timeout(25)
            assert len(pending) == 7, (name, requests)
            assert page.locator('[data-edge-trigger][aria-expanded=true]').count() == 0
            assert not page.evaluate("document.documentElement.classList.contains('splash-seen')"), name
            # Simulate a delayed response while every sidebar remains closed.
            page.wait_for_timeout(250)
            for route in pending:
                route.continue_()
            page.wait_for_function("document.documentElement.classList.contains('splash-seen')")
            ready = page.evaluate('window.__previewsAtReveal')
            assert ready and len(ready) == 7 and all(image['complete'] for image in ready), (name, ready)
            assert len(set(requests)) == 7
            for entry in ['projects', 'anime', 'chatter', 'blog', 'papers', 'friends', 'about']:
                trigger = page.locator(f'[data-edge-trigger={entry}]')
                trigger.hover()
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                image = page.locator(f'#home-{entry}-panel img')
                expect(image).to_be_visible()
                assert image.evaluate('img => img.complete && img.naturalWidth > 0')
                page.mouse.move(720, 750)
                expect(trigger).to_have_attribute('aria-expanded', 'false')
            assert len(requests) == 7, (name, requests)
            check(name + ': seven images requested before reveal, first open ready, no hover fetch', ready)
            context.close()
        assert not errors, errors
    elif args.mode == 'navigation':
        for width, height in [(1440, 900), (1920, 1080), (1366, 768), (1280, 720), (1280, 800), (1024, 768), (640, 720), (1024, 480)]:
            context = context_for(browser, width, height, reduced=width != 1440)
            page = visit(context)
            left = page.locator('[data-home-rail=left] [data-edge-trigger]')
            right = page.locator('[data-home-rail=right] [data-edge-trigger]')
            assert left.all_text_contents() == ['项目', '番剧', '杂谈', '笔记']
            assert right.all_text_contents() == ['论文', '友链', '关于', '联系']
            assert page.locator('[data-edge-trigger=music]').count() == 0
            assert page.locator('[data-home-preview]:not(#home-papers-panel):not(#home-contact-panel) img[loading=eager]').count() == 6
            assert page.locator('[data-home-preview] img').evaluate_all('images => images.every(img => img.complete && img.naturalWidth > 0)')
            assert page.locator('audio').count() == 1
            assert page.locator('[data-home-canvas]').count() == 1
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            for rail in [left, right]:
                bounds = [trigger.bounding_box() for trigger in rail.all()]
                assert all(b and b['y'] >= 0 and b['y'] + b['height'] <= height and b['width'] >= 44 and b['height'] >= 44 for b in bounds)
                assert all(a['y'] + a['height'] < b['y'] for a, b in zip(bounds, bounds[1:]))
            # Moving directly between entries must retain the original hover behavior.
            for entry in ['projects', 'papers', 'about']:
                trigger = page.locator(f'[data-edge-trigger={entry}]')
                trigger.hover()
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                page.wait_for_timeout(200)
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                assert page.locator('[data-edge-trigger][aria-expanded=true]').count() == 1
                for other in page.locator('[data-edge-trigger][aria-expanded=false]').all():
                    other_box = other.bounding_box()
                    assert other_box['x'] >= -1 and other_box['x'] + other_box['width'] <= width + 1
            page.mouse.move(width / 2, 20)
            expect(trigger).to_have_attribute('aria-expanded', 'false')
            for entry in ['projects', 'anime', 'chatter', 'blog', 'papers', 'friends', 'about', 'contact']:
                trigger = page.locator(f'[data-edge-trigger={entry}]')
                closed_tab = trigger.bounding_box()
                trigger.hover()
                if width == 1440:
                    page.wait_for_timeout(150)
                    expect(trigger).to_have_attribute('aria-expanded', 'false')
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                assert page.locator('[data-edge-trigger][aria-expanded=true]').count() == 1
                panel = page.locator(f'#home-{entry}-panel')
                if entry not in ['papers', 'contact']:
                    image = panel.locator('img')
                    expect(image).to_be_visible()
                    image.evaluate('img => img.decode()')
                    href = panel.locator('a').get_attribute('href')
                    assert href.startswith('/blog') if entry == 'blog' else href == '/' + entry
                panel.hover()
                page.wait_for_timeout(200)
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                b = panel.bounding_box()
                assert b and b['x'] >= -1 and b['x'] + b['width'] <= width + 1 and b['y'] >= -1 and b['y'] + b['height'] <= height + 1, (entry, b)
                tab = trigger.bounding_box()
                expected_width = min(264, max(184, width * 0.183))
                assert abs(b['width'] - expected_width) < 1
                assert abs(b['y'] - tab['y']) < 1
                if entry in ['projects', 'anime', 'chatter', 'blog']:
                    assert abs(b['x']) < 1
                    assert abs(tab['x'] - b['width']) < 1
                else:
                    assert abs(b['x'] + b['width'] - width) < 1
                    assert abs(tab['x'] + tab['width'] - b['x']) < 1
                closed_inset = (min(150, max(72, width * .09)) - 56) / 2
                assert abs(abs(tab['x'] - closed_tab['x']) - (b['width'] - closed_inset)) < 1
                if width == 1440:
                    capture(page, 'sidebar-' + entry)
                # The unused strip beneath the moved tab must stay click-through.
                if b['height'] > tab['height'] + 8:
                    empty = {'x': tab['x'] + tab['width'] / 2, 'y': tab['y'] + tab['height'] + 4}
                    assert page.evaluate("p => !document.elementFromPoint(p.x,p.y).closest('[data-home-edge]')", empty)
                    page.mouse.move(empty['x'], empty['y'])
                    expect(trigger).to_have_attribute('aria-expanded', 'false')
                    trigger.hover()
                    expect(trigger).to_have_attribute('aria-expanded', 'true')
                page.mouse.move(width / 2, height - 150)
                expect(trigger).to_have_attribute('aria-expanded', 'false')
                assert abs(trigger.bounding_box()['x'] - closed_tab['x']) < 1
                # Match the original paper flow: hover open, then click the moved tab to pin.
                trigger.hover()
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                trigger.click()
                page.mouse.move(width / 2, height - 150)
                page.wait_for_timeout(200)
                expect(trigger).to_have_attribute('aria-expanded', 'true')
                page.mouse.click(width / 2, 20)
                expect(trigger).to_have_attribute('aria-expanded', 'false')
                page.keyboard.press('Tab')
                trigger.focus()
                page.keyboard.press('Tab')
                assert panel.evaluate('e => e.contains(document.activeElement)')
                page.keyboard.press('Escape')
                expect(trigger).to_be_focused()
                expect(trigger).to_have_attribute('aria-expanded', 'false')
            page.locator('[data-edge-trigger=contact]').focus()
            page.keyboard.press('Tab')
            for _ in range(5):
                page.keyboard.press('Tab')
            expect(page.locator('[data-edge-trigger=contact]')).to_have_attribute('aria-expanded', 'false')
            dock = page.locator('[data-home-music]')
            paper_trigger = page.locator('[data-edge-trigger=papers]')
            paper_trigger.hover()
            expect(paper_trigger).to_have_attribute('aria-expanded', 'true')
            paper_trigger.click()
            page.mouse.move(width / 2, 20)
            dock.locator('h2').click()
            expect(page.locator('[data-edge-trigger=papers]')).to_have_attribute('aria-expanded', 'false')
            play = dock.get_by_role('button', name='播放', exact=True)
            expect(play).to_be_visible()
            b = dock.bounding_box()
            assert b and b['y'] > height / 2 and b['y'] + b['height'] <= height
            play.click()
            page.wait_for_function("document.querySelector('audio').currentTime > 0")
            dock.get_by_role('button', name='下一首', exact=True).click()
            assert '场景测试曲 2' in dock.inner_text()
            dock.get_by_role('button', name='上一首', exact=True).click()
            seek = dock.get_by_role('slider', name='播放进度')
            expect(seek).to_be_enabled()
            seek.focus()
            page.keyboard.press('ArrowRight')
            expect(seek).not_to_have_value('0')
            expect(page.get_by_role('region', name='当前歌词')).to_be_visible()
            # Native two-level reading preserves focus and hover dismissal.
            trigger = page.locator('[data-edge-trigger=papers]')
            trigger.hover()
            page.locator('[data-paper-summary]').click()
            expect(page.locator('#tda-issue-dialog')).to_be_visible()
            page.locator('#tda-issue-dialog ol button').first.click()
            expect(page.locator('#tda-paper-dialog')).to_be_visible()
            page.keyboard.press('Escape')
            page.keyboard.press('Escape')
            page.mouse.move(width / 2, 20)
            expect(trigger).to_have_attribute('aria-expanded', 'false')
            trigger.focus()
            page.keyboard.press('Tab')
            page.keyboard.press('Enter')
            expect(page.locator('#tda-issue-dialog')).to_be_visible()
            page.keyboard.press('Escape')
            expect(page.locator('[data-paper-summary]')).to_be_focused()
            page.wait_for_timeout(200)
            expect(trigger).to_have_attribute('aria-expanded', 'true')
            page.keyboard.press('Tab')
            expect(trigger).to_have_attribute('aria-expanded', 'false')
            page.mouse.click(width / 2, 20)
            capture(page, f'home-sidebar-{width}x{height}')
            # Verify a preview uses soft navigation and keeps the root audio playing.
            page.locator('[data-edge-trigger=friends]').hover()
            before = page.locator('audio').evaluate('e => ({time:e.currentTime, src:e.currentSrc})')
            page.get_by_role('link', name='进入友链', exact=True).click()
            page.wait_for_url('**/friends')
            after = page.locator('audio').evaluate('e => ({time:e.currentTime, src:e.currentSrc})')
            assert before['src'] == after['src'] and after['time'] >= before['time']
            check(f'{width}x{height}: four per side, all previews, pointer/keyboard dismissal, bottom music, two-level reader, soft navigation')
            context.close()
        assert not errors, errors
    browser.close()
