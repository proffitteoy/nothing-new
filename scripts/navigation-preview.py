"""Check desktop links and the mobile wheel, or capture the current site pages.

Requires Python Playwright.
"""

import argparse
import math
from pathlib import Path
from urllib.parse import unquote, urlparse

from playwright.sync_api import expect, sync_playwright, TimeoutError as PlaywrightTimeoutError


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:3100")
parser.add_argument("--stage", choices=["before", "after"], required=True)
parser.add_argument("--browser", help="Optional existing Chromium executable")
parser.add_argument("--check-only", action="store_true", help="Check navigation interactions instead of all-page captures")
args = parser.parse_args()
args.url = args.url.rstrip("/")
output = Path(__file__).resolve().parents[1] / "docs/images/navigation-renewal" / args.stage
if not args.check_only:
    output.mkdir(parents=True, exist_ok=True)
routes = ["/projects", "/anime", "/chatter", "/blog", "/papers", "/friends", "/about"]
names = ["项目", "番剧", "杂谈", "笔记", "论文", "友链", "关于"]
errors = []


def visit(page, route):
    response = page.goto(args.url + route, wait_until="domcontentloaded", timeout=60000)
    assert response and response.ok, f"{route}: {response.status if response else 'no response'}"
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')")


def test_page(context):
    # Keep navigation independent of music, weekly updates and external anime feeds.
    context.route("**/api/music?*", lambda r: r.fulfill(json=[]))
    context.route("**/api/papers*", lambda r: r.fulfill(status=503, body="Offline"))
    context.route("**/anime/latest.json", lambda r: r.fulfill(json={"snapshot": "/__anime.json"}))
    context.route("**/__anime.json", lambda r: r.fulfill(json={"version": 1, "username": "test", "items": []}))
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    visit(page, "/about")
    return page


def wait_for_settle(locator):
    # Let the touch release and any trailing spring frames finish before the next tap.
    locator.evaluate("""async el => {
        let last = getComputedStyle(el).transform, stable = 0;
        for (let frame = 0; frame < 180; frame++) {
            await new Promise(requestAnimationFrame);
            const next = getComputedStyle(el).transform;
            stable = next === last ? stable + 1 : 0;
            if (stable >= 6) return;
            last = next;
        }
        throw new Error("Navigation gesture did not settle");
    }""")


def check_ime(field):
    # WebKit may fire the last keydown after compositionend with code 229.
    field.focus()
    value = field.input_value()
    for key, composing in [("ArrowDown", True), ("Escape", False), ("Enter", False)]:
        assert field.evaluate("""(el, [key, composing]) => el.dispatchEvent(new KeyboardEvent('keydown', {
            key, isComposing: composing, keyCode: composing ? 40 : 229, bubbles: true, cancelable: true
        }))""", [key, composing])
        expect(field).to_be_focused()
        expect(field).to_have_value(value)


def check_search(browser):
    context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    context.add_init_script("delete AbortSignal.timeout")
    page = test_page(context)
    page.route("**/__anime.json", lambda r: r.fulfill(json={
        "version": 1, "username": "test", "items": [
            {"id": i, "status": "watched", "name": "Example", "cover": None} for i in (42, 420)
        ],
    }))
    visit(page, "/friends")
    page.route("**/api/search-index", lambda r: r.fulfill(status=503), times=1)
    # Subpage HTML is visible before the client registers keyboard shortcuts.
    page.wait_for_function("history.scrollRestoration === 'manual'")
    page.keyboard.press("Control+k")
    dialog = page.get_by_role("dialog", name="站内搜索")
    search = dialog.get_by_role("searchbox")
    for query in ["#42", "https://bgm.tv/subject/42?from=search", "https://bgm.tv/subject/42/ep",
                  "https://bangumi.tv/subject/42/characters", args.url + "/anime#subject=42", "/anime#subject=0042"]:
        search.fill(query)
        expect(dialog.locator('ol a[href^="/anime#subject="]')).to_have_attribute("href", "/anime#subject=42")
        expect(dialog.locator('ol a[href="/anime#subject=42"] mark')).to_have_text("#42")
    search.fill("___nothing_found___")
    dialog.get_by_role("button", name="论文", exact=False).first.click()
    expect(dialog.get_by_role("alert")).to_contain_text("论文暂时无法搜索")
    search.press("ArrowDown")
    expect(dialog.get_by_role("button", name="重新加载栏目索引")).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(search).to_be_focused()
    search.clear()
    # Retrying the failed directory must not refetch a working shelf, even after its TTL.
    unexpected = []
    page.route("**/anime/latest.json", unexpected.append, times=1)
    page.evaluate("() => { const now = Date.now; Date.now = () => now() + 310000 }")
    with page.expect_response("**/api/search-index") as response:
        dialog.get_by_role("button", name="重新加载栏目索引").click()
    expect(search).to_be_focused()
    assert not unexpected
    page.unroute("**/anime/latest.json")
    papers = [row for row in response.value.json() if row["label"] == "论文"]
    search.fill("___nothing_found___")
    clear = dialog.get_by_role("button", name="清空搜索，浏览栏目")
    expect(clear).to_be_visible()
    search.press("ArrowUp")
    expect(clear).to_be_focused()
    page.keyboard.press("Enter")
    expect(search).to_have_value("")
    expect(search).to_be_focused()
    assert all(ref.startswith(("doi:", "arxiv:")) for row in papers for ref in row["refs"])
    paper, ref = next((row, ref) for row in papers for ref in row["refs"] if ref.startswith("arxiv:"))
    search.fill(args.url + paper["href"])
    expect(dialog.locator("ol a")).to_have_attribute("href", paper["href"])
    for query in [ref[6:] + "v2", "arXiv: " + ref[6:], "https://arxiv.org/pdf/" + ref[6:] + "v3.pdf",
                  "arXiv:" + ref[6:] + "v2 [math.AT]",
                  args.url + "/papers#paper=" + ref + "v2", "/papers#paper=doi:10.48550/arXiv." + ref[6:]]:
        search.fill(query)
        expect(dialog.locator('ol a[href^="/papers#paper="]')).to_have_attribute("href", paper["href"])
        expect(dialog.locator('ol a[href^="/papers#paper="] span mark')).to_have_text(ref[6:])
    search.fill("[笔记](/blog/math/Fubini-Tonelli定理#1-例子1典型的用法)")
    expect(dialog.locator("ol a")).to_have_count(1)
    expect(dialog.locator("ol a")).to_contain_text("1. 例子1：典型的用法")
    search.fill("[[math/Fubini-Tonelli定理.md#1. 例子1：典型的用法|例题]]")
    expect(dialog.locator("ol a")).to_have_count(1)
    assert unquote(dialog.locator("ol a").get_attribute("href")).endswith("#1-例子1典型的用法")
    search.fill("Fubini σ-finite")
    expect(dialog.locator("ol a")).to_have_count(1)
    expect(dialog.locator("ol a span mark")).to_have_text("σ-finite")
    assert "sigmatext-finite" in dialog.locator("ol a").get_attribute("href")
    search.fill("calderon-zygmund")
    expect(dialog.locator("ol a").first.locator("strong mark")).to_have_text("Calderón–Zygmund")
    notes = dialog.get_by_role("group", name="搜索范围").get_by_role("button", name="笔记")
    notes.click()
    search.evaluate("""el => {
        const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        el.dispatchEvent(new CompositionEvent('compositionstart', {bubbles: true}))
        for (const value of ['', '同调']) {
            write.call(el, value)
            el.dispatchEvent(new InputEvent('input', {bubbles: true, isComposing: true, data: value}))
        }
        el.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true, data: '同调'}))
    }""")
    expect(notes).to_have_attribute("aria-pressed", "true")
    search.clear()
    search.fill("a")
    rows = dialog.locator("ol li[aria-posinset]")
    active = dialog.locator('ol a[data-current="true"]')
    expect(rows).to_have_count(24)
    total = int(rows.first.get_attribute("aria-setsize"))
    assert total > 48
    scopes = dialog.get_by_role("group", name="搜索范围").get_by_role("button")
    scopes.first.press("ArrowLeft")
    expect(scopes.last).to_be_focused()
    scopes.last.press("Home")
    expect(scopes.first).to_be_focused()
    expect(scopes.first).to_have_attribute("aria-pressed", "true")
    search.press("ArrowUp")
    expect(rows.last).to_have_attribute("aria-posinset", str(total))
    expect(active).to_be_in_viewport()
    assert rows.count() <= 48
    search.press("ArrowDown")
    expect(rows.first).to_have_attribute("aria-posinset", "1")
    expect(rows).to_have_count(24)
    more = dialog.get_by_role("button", name="再看", exact=False)
    more.click()
    expect(dialog.locator('li[aria-posinset="25"] a')).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(dialog.locator('li[aria-posinset="26"] a')).to_be_focused()
    page.keyboard.press("End")
    expect(dialog.locator(f'li[aria-posinset="{total}"] a')).to_be_focused()
    assert rows.count() <= 48
    page.keyboard.press("Home")
    expect(dialog.locator('li[aria-posinset="1"] a')).to_be_focused()
    more.click()
    expect(dialog.locator('li[aria-posinset="25"] a')).to_be_focused()
    more.click()
    expect(dialog.locator('li[aria-posinset="49"] a')).to_be_focused()
    assert rows.count() <= 48
    dialog.get_by_role("button", name="往前看", exact=False).click()
    expect(dialog.locator('li[aria-posinset="24"] a')).to_be_focused()
    # Rapidly returning to the query takes priority over focusing the new batch.
    more.evaluate("""async (button, input) => {
        button.focus()
        button.click()
        input.focus()
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }""", search.element_handle())
    expect(search).to_be_focused()
    search.fill("homology")
    hits = dialog.locator("ol a")
    expect(hits).to_have_count(24)
    check_ime(search)
    for _ in range(24):
        search.press("ArrowDown")
    expect(hits.nth(24)).to_have_attribute("data-current", "true")
    expect(hits.nth(24)).to_be_in_viewport()
    search.press("PageUp")
    active = dialog.locator('ol a[data-current="true"]')
    expect(active).to_be_in_viewport()
    earlier = active.get_attribute("href")
    assert earlier and earlier != hits.nth(24).get_attribute("href")
    search.press("PageDown")
    expect(active).to_be_in_viewport()
    assert active.get_attribute("href") != earlier
    expect(search).to_be_focused()
    search.press("Escape")
    expect(dialog).not_to_be_visible()
    field = page.get_by_role("searchbox", name="搜索友链")
    field.fill("___no_match___")
    page.get_by_role("link", name="交换友链", exact=True).click()
    expect(page.locator("#friend-application")).to_be_in_viewport()
    expect(field).to_have_value("___no_match___")
    page.keyboard.press("Control+k")
    dialog.locator('nav a[href="/about"]').click()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(page.locator("#friend-application")).to_be_in_viewport()
    for name in ["失去理想的獾", "Halfcity"]:
        field.fill("___no_match___")
        expect(page.locator("li[id^='friend-']")).to_have_count(0)
        page.keyboard.press("Control+k")
        search.fill(name)
        dialog.locator('ol a[href^="/friends#friend-"]').click()
        row = page.locator('li[aria-current="location"]')
        expect(row).to_contain_text(name)
        expect(row).to_be_in_viewport()
    # Enter before the first result arrives should still open the best hit.
    pending = []
    page.route("**/quartz-assets/search/blog.json", pending.append)
    visit(page, "/friends")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    page.keyboard.press("Control+k")
    search.fill("Fubini-Tonelli定理")
    expect(dialog.get_by_role("status")).to_contain_text("正在查找")
    search.press("Enter")
    pending.pop().continue_()
    page.wait_for_url(lambda url: "Fubini-Tonelli定理" in unquote(urlparse(url).path))
    # A separate slow index must not block Enter inside a chosen scope.
    delayed = []
    page.route("**/quartz-assets/search/chatter.json", delayed.append)
    visit(page, "/friends")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    with page.expect_request("**/quartz-assets/search/chatter.json"):
        page.keyboard.press("Control+k")
    search.fill("Fubini-Tonelli定理")
    scopes.filter(has_text="笔记").first.click()
    expect(scopes.filter(has_text="杂谈").first).to_contain_text("…")
    search.press("Enter")
    pending.pop().continue_()
    page.wait_for_url(lambda url: "Fubini-Tonelli定理" in unquote(urlparse(url).path))
    delayed.pop().continue_()
    context.close()
    print("PASS search: partial failure, retry, exact paper/anime identifiers and encoded friend links", flush=True)


def check_note_content(browser):
    context = browser.new_context(viewport={"width": 320, "height": 640}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    page = test_page(context)
    visit(page, "/blog/math/Fubini-Tonelli定理")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    expression = page.locator("#main-content .katex-display").first
    # Integer clientWidth rounds up a fractional shortfall at 320px.
    section = page.locator(".reading-tools [data-section]")
    expect(section).to_have_text("本页目录")
    assert section.evaluate("""el => {
        const range = new Range()
        range.selectNodeContents(el)
        return range.getBoundingClientRect().width <= el.getBoundingClientRect().width
    }""")
    tex = expression.locator("annotation").text_content()
    assert tex and "\\int" in tex
    copied = page.locator("#main-content p:has(br):has(.katex)").first.evaluate("""p => {
        const range = new Range()
        range.selectNodeContents(p)
        const selection = getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        const event = new ClipboardEvent('copy', {clipboardData: new DataTransfer(), cancelable: true})
        document.dispatchEvent(event)
        const kept = selection.getRangeAt(0).startContainer === p
        selection.removeAllRanges()
        return [event.clipboardData.getData('text/plain'), event.clipboardData.getData('text/html'), kept]
    }""")
    assert "$" in copied[0] and "\n\n" not in copied[0]
    assert "<math" in copied[1] and "katex-html" not in copied[1] and copied[2]
    page.get_by_role("button", name="专注阅读").tap()
    expression.locator(".base").first.tap()
    viewer = page.get_by_role("dialog", name="查看公式")
    expect(viewer.get_by_label("LaTeX 源码")).to_have_value(tex)
    assert viewer.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    viewer.get_by_role("button", name="复制链接").press("ArrowRight")
    expect(viewer.get_by_role("button", name="复制链接")).to_have_count(0)
    expect(viewer.get_by_role("button", name="复制 LaTeX")).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(viewer.get_by_label("LaTeX 源码")).to_have_value(tex)
    # A late link write must not relabel a newer TeX copy.
    page.evaluate("""() => Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
        writeText: value => value.startsWith("http") ?
            new Promise(resolve => window.finishLink = resolve) : Promise.resolve()
    }})""")
    viewer.get_by_role("button", name="复制链接").tap()
    viewer.get_by_role("button", name="复制 LaTeX").tap()
    expect(viewer.get_by_role("status")).to_have_text("已复制")
    page.evaluate("() => { window.finishLink(); return new Promise(requestAnimationFrame) }")
    expect(viewer.get_by_role("status")).to_have_text("已复制")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async () => { throw Error("clipboard blocked") }
    }})""")
    viewer.get_by_role("button", name="复制 LaTeX").tap()
    expect(viewer.get_by_role("status")).to_contain_text("手动复制")
    assert viewer.locator("textarea").evaluate("el => el.selectionEnd - el.selectionStart === el.value.length")
    viewer.get_by_role("button", name="复制链接").tap()
    link = viewer.get_by_label("定位链接")
    expect(link).to_be_visible()
    assert link.input_value() == page.evaluate("location.origin + location.pathname") + "#" + expression.get_attribute("id")
    assert link.evaluate("el => el.selectionEnd - el.selectionStart === el.value.length")
    for width, height in [(640, 300), (320, 640)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(link).to_be_in_viewport(ratio=1)
        expect(viewer.get_by_role("button", name="关闭预览")).to_be_in_viewport(ratio=1)
        expect(viewer.get_by_role("button", name="复制 LaTeX")).to_be_in_viewport(ratio=1)
        assert viewer.evaluate("el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1")
    page.keyboard.press("Escape")
    expect(viewer).to_be_hidden()
    expect(page.get_by_role("button", name="专注阅读")).to_have_attribute("aria-pressed", "true")
    second = page.locator("#main-content .katex").nth(1)
    second.locator(".base").first.tap()
    previous = viewer.get_by_role("button", name="上一项")
    previous.press("Enter")
    expect(previous).to_be_disabled()
    expect(previous).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(viewer.get_by_label("LaTeX 源码")).to_have_value(second.locator("annotation").text_content())
    expect(previous).to_be_enabled()
    page.keyboard.press("Escape")
    # Permission prompts can resolve after the reader moves to another tool.
    page.evaluate("""() => {
        navigator.clipboard.writeText = () => new Promise((resolve, reject) => window.denyCopy = reject)
    }""")
    page.get_by_role("button", name="复制当前章节链接").tap()
    page.get_by_role("button", name="字号", exact=True).tap()
    increase = page.get_by_role("button", name="放大字号")
    increase.focus()
    page.evaluate("() => window.denyCopy(Error('denied'))")
    expect(increase).to_be_focused()
    expect(page.get_by_label("当前章节链接", exact=True)).to_have_count(0)
    for _ in range(4):
        page.keyboard.press("Enter")
    expect(increase).to_be_disabled()
    expect(increase).to_be_focused()
    assert page.evaluate("sessionStorage.getItem('journal-type')") == '6'
    page.keyboard.press("Shift+Tab")
    expect(page.get_by_role("button", name="默认", exact=True)).to_be_focused()
    page.keyboard.press("Enter")
    expect(increase).to_be_enabled()
    page.keyboard.press("Escape")

    chapter = page.locator('.reading-tools [title="复制当前章节链接"]')
    chapter.press("Enter")
    page.evaluate("() => { navigator.clipboard.writeText = async () => {} }")
    chapter.press("Enter")
    expect(chapter).to_have_attribute("aria-label", "已复制")
    page.evaluate("() => { window.denyCopy(Error('late')); return new Promise(requestAnimationFrame) }")
    expect(chapter).to_be_focused()
    expect(page.get_by_label("当前章节链接", exact=True)).to_have_count(0)

    step = page.locator("#main-content .callout li").filter(has_text="如果发现其中一个积分").first
    step.evaluate("el => scrollBy(0, el.getBoundingClientRect().top - 106)")
    page.get_by_role("button", name="字号", exact=True).tap()
    for _ in range(3):
        page.get_by_role("button", name="放大字号").tap()
    assert abs(step.bounding_box()["y"] - 106) < 15
    page.get_by_role("button", name="默认", exact=True).tap()
    page.keyboard.press("Escape")

    page.locator(".journal-entry-head").get_by_role("link", name="分析", exact=True).tap()
    expect(page.get_by_label("按标签筛选")).to_have_value("分析")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    search = page.get_by_role("textbox", name="搜索本目录")
    search.fill("Fubini")
    tags = page.get_by_label("按标签筛选")
    expect(tags.locator('option[value="分析"]')).to_have_text("分析（1）")
    expect(tags.locator('option[value="代数"]')).to_have_text("代数（0）")
    page.set_viewport_size({"width": 568, "height": 300})
    page.evaluate("scrollTo({ top: 0, behavior: 'instant' })")
    expect(page.locator(".note-collection h3").first).to_be_in_viewport(ratio=1)
    tags.select_option("代数")
    expect(page.get_by_role("button", name="取消标签，查看 1 篇")).to_be_in_viewport(ratio=1)
    page.set_viewport_size({"width": 320, "height": 640})
    search.press("ArrowDown")
    expect(page.get_by_role("button", name="取消标签，查看 1 篇")).to_be_focused()
    page.keyboard.press("Enter")
    expect(search).to_have_value("Fubini")
    expect(tags).to_have_value("")
    search.fill("Gautschi 考研")
    card = page.locator(".note-collection > li > a").filter(has_text="部分积的上界估计")
    expect(card.locator("ul").get_by_text("考研", exact=True)).to_be_visible()
    assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    search.fill("《分段估计》")
    expect(page.locator(".note-collection h3").first).to_have_text("分段估计")
    search.press("Enter")
    expect(page.locator(".journal-entry-head h1")).to_have_text("分段估计")
    page.go_back()
    expect(page.locator(".note-collection > li > a").first).to_be_focused()
    expect(search).to_have_value("《分段估计》")
    page.set_viewport_size({"width": 568, "height": 300})
    search.fill("行列式")
    search.press("ArrowDown")
    heading = page.locator(".note-collection h3").first
    expect(heading).to_have_text("行列式")
    expect(heading).to_be_in_viewport(ratio=1)
    assert heading.bounding_box()["y"] >= 56
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 320, "height": 640})
    search.fill("Fubini")
    tags.select_option("分析")
    page.get_by_role("button", name="只看标题").tap()
    expect(page.locator(".note-collection .note-card-excerpt:visible")).to_have_count(0)
    result = page.locator(".note-collection").get_by_role("link").filter(has_text="Fubini-Tonelli定理").first
    search.press("ArrowDown")
    expect(result).to_be_focused()
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    expect(search).to_have_value("Fubini")
    search.press("Enter")
    expect(page.locator("#main-content")).to_be_visible()
    page.go_back()
    expect(result).to_be_focused()
    expect(search).to_have_value("Fubini")
    expect(page.get_by_role("button", name="显示摘要")).to_be_visible()
    page.set_viewport_size({"width": 844, "height": 390})
    expect(result.locator("h3")).to_be_in_viewport(ratio=1)
    expect(result).to_be_focused()
    page.set_viewport_size({"width": 320, "height": 640})
    expect(result.locator("h3")).to_be_in_viewport(ratio=1)
    # Preserve the selection when the search is interrupted by a cross-page lookup.
    search.focus()
    search.evaluate("el => el.setSelectionRange(1, 5, 'backward')")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    expect(search).to_be_focused()
    assert search.evaluate("el => [el.selectionStart,el.selectionEnd,el.selectionDirection]") == [1,5,"backward"]
    page.keyboard.insert_text("X")
    expect(search).to_have_value("FXi")

    page.set_viewport_size({"width": 320, "height": 568})
    visit(page, "/chatter/数学建模")
    search.fill("智能算法")
    first = page.locator(".note-collection h3").first
    expect(first).to_have_text("智能算法")
    expect(first).to_be_in_viewport(ratio=1)
    page.set_viewport_size({"width": 320, "height": 640})

    visit(page, "/chatter/script/讨论班板书截屏")
    original = page.get_by_role("button", name="放大插图 1", exact=True)
    original.press("Enter")
    gallery = page.get_by_role("dialog", name="查看插图")
    expect(gallery.locator("img")).to_be_visible()
    gallery.locator("img").evaluate("img => img.decode()")
    pixels = original.evaluate("el => Number(el.getAttribute('width'))")
    assert pixels > 0 and gallery.locator("img").evaluate("el => el.naturalWidth") == pixels
    page.set_viewport_size({"width": 568, "height": 300})
    shrink = gallery.get_by_role("button", name="缩小")
    expect(shrink).to_be_disabled()
    fitted = gallery.locator("img").bounding_box()["height"]
    shrink.focus()
    page.keyboard.press("Enter")
    assert gallery.locator("img").bounding_box()["height"] <= fitted + 1
    page.set_viewport_size({"width": 320, "height": 640})
    expect(shrink).to_be_enabled()
    gallery.get_by_text("1:1", exact=True).tap()
    stage = gallery.get_by_role("region", name="插图预览")
    assert stage.evaluate("""el => el.scrollWidth > el.clientWidth &&
        Math.abs(el.scrollLeft * 2 + el.clientWidth - el.scrollWidth) <= 2""")
    fit = gallery.get_by_text("适应", exact=True)
    fit.press("Home")
    assert stage.evaluate("el => el.scrollTop === 0")
    fit.press("PageDown")
    assert stage.evaluate("el => el.scrollTop > 0 && el.scrollTop < el.clientHeight")
    fit.press("End")
    assert stage.evaluate("el => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) < 2")
    expect(fit).to_be_focused()
    stage.evaluate("el => el.scrollLeft = 96")
    gallery.get_by_role("button", name="下一项").tap()
    expect(gallery.get_by_text("1:1", exact=True)).to_be_visible()
    gallery.get_by_role("button", name="上一项").tap()
    gallery.locator("img").evaluate("img => img.decode()")
    assert gallery.locator("img").evaluate("el => el.naturalWidth") == pixels
    page.wait_for_function("el => Math.abs(el.scrollLeft - 96) < 2", arg=stage.element_handle())
    center = stage.evaluate("el => el.scrollTop + el.clientHeight / 2")
    page.set_viewport_size({"width": 640, "height": 300})
    page.wait_for_function("""([el, center]) => el.clientHeight < 200 &&
        Math.abs(el.scrollTop + el.clientHeight / 2 - center) < 2""", arg=[stage.element_handle(), center])
    page.set_viewport_size({"width": 320, "height": 640})
    gallery.get_by_text("适应", exact=True).tap()
    gallery.get_by_role("button", name="下一项").tap()
    expect(gallery.locator("strong")).to_contain_text("2 /")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async () => { throw Error("clipboard blocked") }
    }})""")
    gallery.get_by_role("button", name="复制链接").tap()
    link = gallery.get_by_label("定位链接")
    expect(link).to_be_focused()
    assert link.evaluate("el => el.selectionEnd - el.selectionStart === el.value.length")
    for width, height in [(320, 640), (640, 300)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(link).to_be_in_viewport(ratio=1)
        expect(gallery.get_by_role("link", name="打开原图")).to_be_in_viewport(ratio=1)
        assert gallery.evaluate("el => el.scrollHeight <= el.clientHeight + 1")
    link.evaluate("el => el.setSelectionRange(1, 3)")
    zoom = gallery.get_by_role("button", name="放大", exact=True)
    zoom.press("Enter")
    expect(zoom).to_be_focused()
    assert link.evaluate("el => [el.selectionStart, el.selectionEnd]") == [1, 3]
    page.keyboard.press("ArrowLeft")
    expect(gallery.locator("strong")).to_contain_text("1 /")
    expect(link).to_have_count(0)
    assert gallery.evaluate("el => el.scrollHeight <= el.clientHeight + 1")
    gallery.get_by_role("button", name="关闭预览").tap()
    expect(original).to_be_focused()
    original.press("Enter")
    expect(gallery).to_be_visible()
    page.keyboard.press("Escape")
    page.keyboard.press("Enter")
    expect(gallery.get_by_text("1:1", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    expect(original).to_be_focused()
    page.set_viewport_size({"width": 320, "height": 640})
    visit(page, "/chatter/数学建模/聚类")
    frame = page.get_by_role("region", name="可横向滚动的表格").first
    expect(frame).to_be_visible()
    assert frame.evaluate("el => el.scrollWidth > el.clientWidth")
    frame.evaluate("el => el.scrollLeft = el.scrollWidth")
    expect(frame).to_have_attribute("data-pin-label", "")
    assert frame.evaluate("""el => {
        const row = el.querySelector('tbody tr')
        return row.firstElementChild.getBoundingClientRect().left >= el.getBoundingClientRect().left - 1 &&
            row.lastElementChild.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1
    }""")
    assert page.locator("#main-content").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    left = frame.evaluate("el => el.scrollLeft")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    expect(frame).to_be_visible()
    page.wait_for_function("""left => Math.abs(
        document.querySelector('#main-content .table-container').scrollLeft - left
    ) < 2""", arg=left, timeout=4000)
    frame.evaluate("el => el.scrollLeft = 0")
    page.wait_for_function("document.querySelector('#main-content .table-container').scrollLeft === 0")
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("聚类 样本集中")
    page.locator("dialog[open] ol a").filter(has_text="聚类").first.tap()
    page.wait_for_function("document.querySelector('#main-content .table-container').scrollLeft > 30")
    page.go_back()
    page.wait_for_function("document.querySelector('#main-content .table-container').scrollLeft === 0")
    # Search must reveal the actual cell, including when returning to the first column.
    for title, term in (("聚类", "样本集中"), ("聚类", "K-Means"), ("聚类", "算法类别"), ("牛顿迭代法", "观察单调性")):
        page.keyboard.press("Control+k")
        page.get_by_label("搜索全站").fill(title + " " + term)
        page.locator("dialog[open] ol a").filter(has_text=title).first.tap()
        page.wait_for_function("""term => {
            const range = [...(CSS.highlights.get("note-match") || [])][0]
            if (range?.toString() !== term) return false
            const pane = range.startContainer.parentElement.closest(".table-container, pre > code")
            const rect = range.getBoundingClientRect(), box = pane.getBoundingClientRect()
            if (term === "K-Means" && rect.left < pane.querySelector('td').getBoundingClientRect().right)
                return false
            return rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
                rect.top >= 100 && rect.bottom <= innerHeight && scrollX === 0
        }""", arg=term, timeout=6000)
    block = page.locator("#main-content pre").filter(has_text="观察单调性").first
    wrap = block.get_by_role("button", name="换行")
    code = block.locator("code").first
    code.evaluate("el => el.scrollLeft = 29")
    page.wait_for_function("el => el.scrollLeft === 29", arg=code.element_handle())
    wrap.tap()
    expect(wrap).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    expect(wrap).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#main-content pre > code[data-wrap]")).to_have_count(1)
    wrap.tap()
    page.wait_for_function("el => el.scrollLeft === 29", arg=code.element_handle())
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("牛顿迭代法 观察单调性")
    page.locator("dialog[open] ol a").filter(has_text="牛顿迭代法").first.tap()
    expect(page.get_by_label("搜索全站")).to_have_count(0)
    wrap.tap()
    expect(wrap).to_have_attribute("aria-pressed", "true")
    page.go_back()
    expect(wrap).to_have_attribute("aria-pressed", "false")
    page.go_forward()
    expect(wrap).to_have_attribute("aria-pressed", "true")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: () => new Promise((resolve, reject) => window.denyCopy = reject)
    }})""")
    copy_code = block.get_by_role("button", name="复制", exact=True)
    copy_code.press("Enter")
    wrap.focus()
    page.evaluate("() => window.denyCopy(Error('denied'))")
    expect(wrap).to_be_focused()
    expect(copy_code).to_be_visible()
    assert page.evaluate("getSelection().isCollapsed")
    copy_code.press("Enter")
    page.evaluate("() => window.denyCopy(Error('denied'))")
    expect(block.get_by_role("button", name="请手动复制")).to_be_visible()
    assert code.evaluate("el => getSelection().containsNode(el, true)")
    # Submit the search before the first section index has arrived.
    pending = []
    page.route("**/quartz-assets/search/blog.json", pending.append)
    visit(page, "/blog/math/Fubini-Tonelli定理")
    page.locator("summary").filter(has_text="搜索与浏览笔记").first.tap()
    explorer = page.locator("#note-search")
    explorer.fill("牛顿迭代法")
    expect(page.get_by_text("正在搜索…", exact=True)).to_be_visible()
    explorer.press("Enter")
    pending.pop().fulfill(status=503, body="index unavailable")
    retry = page.get_by_role("button", name="重试搜索")
    expect(retry).to_be_visible()
    assert "Fubini-Tonelli定理" in unquote(urlparse(page.url).path)
    retry.tap()
    expect(page.get_by_text("正在搜索…", exact=True)).to_be_visible()
    explorer.press("Enter")
    pending.pop().continue_()
    page.wait_for_url(lambda url: "牛顿迭代法" in unquote(urlparse(url).path))
    context.close()
    print("PASS note content: TeX, copy fallback, folder history, gallery and tables", flush=True)


def check_mobile_reading(browser):
    context = browser.new_context(viewport={"width": 320, "height": 568}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    page = test_page(context)
    visit(page, "/blog/math/Fubini-Tonelli定理")
    article = page.locator("#main-content")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    page.get_by_role("link", name="跳至正文").focus()
    page.keyboard.press("Enter")
    expect(article).to_be_focused()
    page.get_by_role("button", name="字号", exact=True).tap()
    for _ in range(3):
        page.get_by_role("button", name="放大字号").tap()
    page.keyboard.press("Escape")
    expect(article).to_have_css("font-size", "23px")
    assert article.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    expect(article.locator(".katex-display").first).to_have_css("overscroll-behavior-x", "contain")
    assert page.evaluate("""() => {
        window.scrollTo(0, 64)
        return !!document.elementFromPoint(150, 18).closest("header")
    }""")
    page.evaluate("scrollTo(0, 2000)")
    chapter = page.get_by_role("button", name="本页目录")
    expect(chapter).to_be_in_viewport()
    chapter.tap()
    outline = page.get_by_role("navigation", name="本页目录")
    outline.evaluate("el => el.scrollTop = el.scrollHeight")
    close_outline = outline.get_by_role("button", name="关闭目录")
    expect(close_outline).to_be_in_viewport()
    close_outline.tap()
    expect(outline).to_be_hidden()
    chapter.tap()
    outline.get_by_role("link").nth(2).tap()
    expect(outline).to_be_hidden()
    page.wait_for_function("""() => document.activeElement.id === decodeURIComponent(location.hash.slice(1))""")
    destination = page.url
    chapter.tap()
    outline.get_by_role("link").nth(7).tap()
    assert page.url != destination
    page.go_back()
    page.wait_for_url(destination)
    aligned = """() => {
        const title = document.getElementById(decodeURIComponent(location.hash.slice(1)))
        const bottom = document.querySelector('.reading-tools').getBoundingClientRect().bottom
        const top = title?.getBoundingClientRect().top
        return top >= bottom && top < bottom + 45
    }"""
    page.wait_for_function(aligned)
    page.reload(wait_until="domcontentloaded")
    expect(article).to_have_css("font-size", "23px")
    page.wait_for_function(aligned)
    for width, height in [(820, 1050), (320, 568)]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function(aligned, timeout=5000)
    chapter.tap()
    field = outline.get_by_role("searchbox", name="筛选本页目录")
    field.fill("step5")
    expect(outline.get_by_role("link")).to_have_count(1)
    field.press("Escape")
    expect(field).to_have_value("")
    outline.get_by_role("link").last.tap()
    expect(page.locator("#reader-outline a[aria-current]")).to_have_text("总结")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async text => { window.copied = text }
    }})""")
    page.get_by_role("button", name="复制当前章节链接").tap()
    assert unquote(urlparse(page.evaluate("window.copied")).fragment) == "总结"
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill(page.evaluate("window.copied"))
    expect(page.locator("dialog[open] ol a")).to_have_count(1)
    assert unquote(urlparse(page.locator("dialog[open] ol a").get_attribute("href")).fragment) == "总结"
    page.get_by_role("button", name="关闭站内搜索").tap()
    page.go_back()
    page.wait_for_function(aligned)
    page.evaluate("scrollBy(0, 280)")
    point = page.evaluate("scrollY")
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    field = page.get_by_role("searchbox", name="搜索全站")
    field.fill("a")
    scopes = page.get_by_role("group", name="搜索范围")
    last = scopes.get_by_role("button").last
    last.tap()
    page.set_viewport_size({"width": 320, "height": 215})
    expect(last).to_be_in_viewport(ratio=1)
    expect(field).to_be_focused()
    field.fill("homology")
    expect(last).to_be_in_viewport(ratio=1)
    scopes.get_by_role("button").first.tap()
    page.set_viewport_size({"width": 320, "height": 568})
    page.get_by_role("searchbox", name="搜索全站").fill("homology")
    hit = page.locator('dialog[open] a[href^="/papers#paper="]').first
    expect(hit).to_be_visible()
    for height in (228, 168):
        page.evaluate("""height => {
            Object.defineProperty(visualViewport, 'height', { configurable: true, value: height })
            visualViewport.dispatchEvent(new Event('resize'))
        }""", height)
        assert hit.evaluate("""el => {
            const bounds = el.getBoundingClientRect()
            const list = el.closest('ol').getBoundingClientRect()
            return list.bottom <= visualViewport.height && bounds.bottom <= list.bottom + 1
        }""")
    # The match at the end of a long title and a matching author must remain
    # visible above the keyboard even when part of that name is in the title.
    field = page.get_by_label("搜索全站")
    long_title = page.locator('dialog[open] ol a').filter(has_text="Minimal Cycle Representatives")
    for query, selector in [("Guide", "strong mark"), ("Lu Li", "strong + span mark")]:
        field.fill(query)
        long_title.focus()
        mark = long_title.locator(selector).first
        expect(mark).to_be_visible()
        assert mark.evaluate("""el => {
            const rect = el.getBoundingClientRect()
            const parent = el.parentElement.getBoundingClientRect()
            const list = el.closest("ol").getBoundingClientRect()
            return rect.top >= Math.max(list.top, parent.top) - 1 &&
                rect.bottom <= Math.min(list.bottom, parent.bottom) + 1
        }""")
    expect(page.locator("dialog[open] ol a").first).to_contain_text("Minimal Cycle Representatives")
    expect(long_title.locator("strong + span mark")).to_have_text("Lu Li")
    field.fill("“Lu Li” 2021")
    expect(page.locator("dialog[open] ol a")).to_have_count(1)
    expect(long_title).to_be_visible()
    field.fill("homology")
    hit.tap()
    page.get_by_role("button", name="关闭论文预览").tap()
    expect(page.locator("[data-paper-id]:focus")).to_be_in_viewport()
    page.go_back()
    expect(article).to_have_css("font-size", "23px")
    page.wait_for_function("y => Math.abs(scrollY - y) < 5", arg=point, timeout=5000)
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    search = page.get_by_role("searchbox", name="搜索全站")
    page.get_by_role("button", name="清除", exact=True).tap()
    expect(search).to_be_focused()
    page.set_viewport_size({"width": 320, "height": 450})
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    page.set_viewport_size({"width": 320, "height": 568})
    page.wait_for_timeout(200)
    assert page.evaluate("sessionStorage.getItem('journal-read-v1')") == "[]"
    page.go_back()
    expect(page.get_by_role("dialog", name="站内搜索")).to_be_hidden()
    visit(page, "/papers")
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    search.fill("Burnaev")
    byline = page.locator("dialog[open] ol a").filter(has_text="Loss Barcode").locator("span mark").first
    expect(byline).to_be_visible()
    assert byline.evaluate("el => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom + 1")
    search.fill("收敛 单调收敛定理")
    fubini = page.locator("dialog[open] ol a").filter(has_text="Fubini").first
    expect(fubini).to_contain_text("单调收敛定理")
    fubini.tap()
    paragraph = article.locator("p").filter(has_text="单调收敛定理").first
    expect(paragraph).to_be_in_viewport()
    page.wait_for_function("CSS.highlights.has('note-match')", timeout=5000)
    assert paragraph.evaluate("el => el.getBoundingClientRect().bottom > 110 && el.contains(document.activeElement)")
    assert not urlparse(page.url).query and not urlparse(page.url).fragment
    # Jump to this same article by title, then return to the body hit.
    page.keyboard.press("Control+k")
    search.fill("Fubini-Tonelli")
    page.locator("dialog[open] ol a").filter(has_text="Fubini").first.tap()
    expect(page.locator(".journal-entry-head h1")).to_be_focused()
    assert not page.evaluate("CSS.highlights.has('note-match')")
    page.go_back()
    expect(paragraph).to_be_in_viewport()
    page.wait_for_function("CSS.highlights.has('note-match')", timeout=5000)
    single = page.get_by_role("navigation", name="正文匹配")
    expect(single.get_by_role("button")).to_have_count(1)
    for width, height in [(568, 320), (320, 568)]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("""() => {
            const range = [...CSS.highlights.get("note-match")][0]
            const rect = range.getBoundingClientRect()
            return rect.top >= document.querySelector(".reading-tools").getBoundingClientRect().bottom &&
                rect.bottom <= innerHeight && Math.abs(rect.top - Math.max(130, innerHeight * 0.36)) <= 2
        }""", timeout=4000)
    dismiss = single.get_by_role("button", name="关闭正文匹配")
    expect(dismiss).to_be_in_viewport(ratio=1)
    offset = page.evaluate("scrollY")
    dismiss.tap()
    expect(single).to_be_hidden()
    assert not page.evaluate("CSS.highlights.has('note-match')")
    assert paragraph.evaluate("el => el.contains(document.activeElement)")
    assert abs(page.evaluate("scrollY") - offset) < 4
    # Reopen the single hit in a new history entry for the later Back test.
    # A deliberately dismissed match must stay cleared on its own entry.
    page.keyboard.press("Control+k")
    search.fill("收敛 单调收敛定理")
    fubini.tap()
    expect(dismiss).to_be_visible()
    # Move among matches without making each step a new history entry.
    page.keyboard.press("Control+k")
    search.fill("Fubini “可测”")
    fubini.tap()
    matches = page.get_by_role("navigation", name="正文匹配")
    expect(matches).to_be_in_viewport(ratio=1)
    total = article.inner_text().count("可测")
    assert total > 1
    position = matches.locator("output")
    expect(position).to_have_text(f"1 / {total}")
    entries = page.evaluate("history.length")
    page.keyboard.press("Shift+Enter")
    expect(position).to_have_text(f"{total} / {total}")
    matches.get_by_role("button", name="下一处匹配").tap()
    expect(position).to_have_text(f"1 / {total}")
    assert page.evaluate("history.length") == entries
    assert not urlparse(page.url).query and not urlparse(page.url).fragment
    # Preserve the selected occurrence across a detour and a change of scroll root.
    for _ in range(5):
        matches.get_by_role("button", name="下一处匹配").tap()
    expect(position).to_have_text(f"6 / {total}")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    for width, height in [(844, 390), (320, 568)]:
        expect(page.get_by_label("搜索论文")).to_be_visible()
        assert not page.evaluate("CSS.highlights.has('note-match')")
        page.set_viewport_size({"width": width, "height": height})
        page.go_back()
        expect(position).to_have_text(f"6 / {total}")
        page.wait_for_function("""() => {
            const hit = [...(CSS.highlights.get('note-match') || [])][0]
            return hit?.toString() === '可测' && hit.getBoundingClientRect().top > 100 &&
                hit.getBoundingClientRect().bottom < innerHeight
        }""")
        assert not page.evaluate("JSON.stringify(history.state).includes('可测')")
        if width == 844:
            page.go_forward()
    for _ in range(5):
        matches.get_by_role("button", name="上一处匹配").tap()
    expect(position).to_have_text(f"1 / {total}")
    point = page.evaluate("scrollY")
    # After reading past a hit, dismissing it must leave Tab in this section.
    page.evaluate("scrollBy(0, 2300)")
    continued = page.evaluate("scrollY")
    matches.get_by_role("button", name="关闭正文匹配").tap()
    expect(matches).to_be_hidden()
    assert not page.evaluate("CSS.highlights.has('note-match')")
    assert article.evaluate("""el => {
        const r = document.activeElement.getBoundingClientRect()
        return el.contains(document.activeElement) && r.bottom > 100 && r.top < innerHeight
    }""")
    assert abs(page.evaluate("scrollY") - continued) < 4
    page.keyboard.press("Tab")
    assert page.evaluate("scrollY") >= continued - 568
    page.evaluate("y => scrollTo(0, y)", point)
    page.keyboard.press("Control+k")
    search.fill("Fubini 可测")
    fubini.tap()
    expect(position).to_have_text(f"1 / {total}")
    page.get_by_role("button", name="本页目录", exact=True).tap()
    page.locator("#reader-outline a").nth(2).tap()
    expect(matches).to_be_hidden()
    page.go_back()
    expect(position).to_have_text(f"1 / {total}")
    page.wait_for_function("y => Math.abs(scrollY - y) < 4", arg=point, timeout=5000)
    assert article.evaluate("el => !el.scrollTop && !el.parentElement.scrollTop")
    page.go_back()
    expect(matches).to_be_hidden()
    page.go_back()
    page.wait_for_function("""[...(CSS.highlights.get('note-match') || [])][0]?.toString() === '单调收敛定理'""")
    # A formatting boundary must not turn a valid hit into a jump to the top.
    page.evaluate("""() => {
        const [match] = CSS.highlights.get('note-match')
        const start = match.startOffset
        const part = match.cloneRange()
        part.setStart(match.startContainer, start + 2)
        part.setEnd(match.startContainer, start + 4)
        part.surroundContents(document.createElement("strong"))
        CSS.highlights.delete("note-match")
        scrollTo(0, 0)
    }""")
    for legacy in (False, True):
        if legacy:
            page.evaluate("Object.defineProperty(CSS, 'highlights', {value: undefined})")
        page.keyboard.press("Control+k")
        search.fill("单调收敛定理")
        page.locator("dialog[open] ol a").filter(has_text="Fubini").first.tap()
        expect(paragraph).to_be_in_viewport()
        page.wait_for_function("""() => (CSS.highlights ?
            [...(CSS.highlights.get('note-match') || [])][0] : getSelection())?.toString() === '单调收敛定理'
        """, timeout=5000)
    visit(page, "/blog/math/函数矩的约束条件下对范数的优化问题")
    expect(article).to_have_css("font-size", "23px")
    page.evaluate("document.fonts.ready")
    page.evaluate("scrollTo(0, 4300)")
    page.wait_for_function("""() => {
        const [item] = JSON.parse(sessionStorage.getItem('journal-read-v1') || '[]')
        return item?.route.includes('函数矩') && item.position?.block > 0
    }""")
    visit(page, "/papers")
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    recent = page.locator('dialog[open] ol a').filter(has_text="函数矩").first
    expect(recent).to_contain_text("%")
    recent.tap()
    expect(article).to_have_css("font-size", "23px")
    page.wait_for_function("Math.abs(scrollY - 4300) <= 6", timeout=5000)
    page.evaluate("""async () => {
        scrollTo(0, 4850)
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    }""")
    page.keyboard.press("Control+k")
    recent.tap()
    page.wait_for_function("Math.abs(scrollY - 4850) <= 6 && document.activeElement.id === 'main-content'", timeout=5000)
    # The selected formula need not be the first display currently on screen.
    page.set_viewport_size({"width": 1280, "height": 800})
    page.keyboard.press("Control+k")
    search.fill(r"Fubini \int")
    fubini.click()
    for _ in range(5):
        matches.get_by_role("button", name="下一处匹配").click()
    chosen = article.locator(".katex[data-note-match]")
    expect(chosen).to_be_in_viewport()
    page.get_by_role("button", name="查看公式与 LaTeX").click()
    expect(page.get_by_label("LaTeX 源码")).to_have_value(chosen.locator("annotation").text_content())
    expect(page.locator("dialog[open] [data-note-match]")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(chosen).to_be_in_viewport()
    visit(page, "/blog/math/矩阵分解")
    side = page.locator("aside nav[aria-label=本页目录]")
    chapters = side.locator("[data-outline] a")
    expect(chapters.first).to_be_visible()
    middle = chapters.nth(chapters.count() // 2)
    middle.evaluate("""a => {
        const heading = document.getElementById(a.getAttribute('href').slice(1))
        document.getElementById('app-scroll-root').scrollBy({top: heading.getBoundingClientRect().top - 128, behavior: 'instant'})
    }""")
    expect(middle).to_have_attribute("aria-current", "location")
    bar = side.locator(".outline-search").bounding_box()
    assert middle.bounding_box()["y"] >= bar["y"] + bar["height"] - 1
    page.evaluate("() => { navigator.clipboard.writeText = async () => {} }")
    copy = page.locator('.reading-tools [title="复制当前章节链接"]')
    copy.press("Enter")
    expect(copy).to_have_attribute("aria-label", "已复制")
    chapters.first.click()
    expect(chapters.first).to_have_attribute("aria-current", "location")
    expect(copy).to_have_attribute("aria-label", "复制当前章节链接", timeout=850)
    page.get_by_role("button", name="本页目录", exact=True).click()
    outline = page.locator("#reader-outline")
    field = outline.get_by_role("searchbox", name="筛选本页目录")
    field.fill("工程应用")
    sections = outline.locator("[data-outline] a:visible")
    field.evaluate("""() => {
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: 183 })
        Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 61 })
        visualViewport.dispatchEvent(new Event('resize'))
    }""")
    assert outline.evaluate("""el => {
        const r = el.getBoundingClientRect()
        return r.top >= 61 && r.bottom <= 244 && el.querySelector('li:not([hidden]) a').getBoundingClientRect().bottom <= r.bottom
    }""")
    field.evaluate("""() => {
        delete visualViewport.height
        delete visualViewport.offsetTop
        visualViewport.dispatchEvent(new Event('resize'))
    }""")
    field.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    expect(sections.nth(1)).to_be_focused()
    page.keyboard.press("End")
    expect(sections.last).to_be_focused()
    expect(sections.last).to_be_in_viewport(ratio=0.98)
    page.keyboard.press("Escape")
    expect(field).to_be_focused()
    expect(field).to_have_value("工程应用")
    field.fill("广义特征值 工程应用")
    result = outline.locator("[data-outline] a:visible")
    expect(result).to_have_count(1)
    expect(result).to_contain_text("工程应用")
    heading = unquote(result.get_attribute("href")[1:])
    field.press("Enter")
    page.wait_for_function("id => document.activeElement.id === id", arg=heading, timeout=5000)
    expect(page.locator("[data-section]")).to_contain_text("广义特征值")
    expect(page.locator("[data-section]")).to_contain_text("工程应用")
    page.get_by_role("button", name="本页目录", exact=True).click()
    field.fill(page.url)
    expect(result).to_have_count(1)
    expect(result).to_have_attribute("href", "#" + heading)
    field.fill("[[#16. 广义特征值分解#工程应用|案例]]")
    expect(result).to_have_attribute("href", "#" + heading)
    field.fill("[[其他笔记#16. 广义特征值分解#工程应用]]")
    expect(result).to_have_count(0)
    field.fill(args.url + "/blog/other#" + heading)
    expect(result).to_have_count(0)
    field.fill("___no_such_chapter___")
    field.press("Escape")
    expect(field).to_be_focused()
    expect(outline.locator('a[aria-current="location"]')).to_be_in_viewport(ratio=0.98)
    context.close()
    print("PASS mobile reading: inline math, sticky outline, anchored history and text size", flush=True)


def check_anime(browser):
    context = browser.new_context(viewport={"width": 320, "height": 568}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    page = test_page(context)
    items = [
        {"id": i, "name": f"Story {i}", "status": "watched", "score": i,
         "airDate": f"{2024 + i % 2}-01-01", "cover": None} for i in range(1, 11)
    ]
    items.append({"id": 11, "name": "Unrated", "status": "watched", "cover": None})
    items[0].update(nameCn="穿过群山和辽阔的海，寻找那天夏夜湖畔的萤火虫", tags=["校园"])
    items[0]["cover"] = "/anime/blob/covers/test-cover.png"
    items[9]["tags"] = ["萤火"]
    page.route("**/*test-cover.png*", lambda r: r.fulfill(
        content_type="image/svg+xml", body='<svg xmlns="http://www.w3.org/2000/svg" width="96" height="128"/>',
    ))
    page.route("**/__anime.json", lambda r: r.fulfill(json={"version": 1, "username": "test", "items": items}))
    visit(page, "/anime")
    chart = page.get_by_role("group", name="看过的番剧评分分布")
    expect(chart.get_by_role("button")).to_have_count(11)
    assert chart.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    year = page.get_by_role("combobox", name="播出年份")
    year.select_option("2025")
    watched_link = page.locator('main a[href="#watched"]')
    watched_link.press("Enter")
    expect(page.locator("#watched-title")).to_be_focused()
    year.focus()
    year.select_option("2024")
    page.go_back()
    expect(year).to_have_value("2025")
    expect(watched_link).to_be_focused()
    page.go_forward()
    expect(year).to_have_value("2024")
    expect(year).to_be_focused()
    page.go_back()
    expect(year).to_have_value("2025")
    expect(watched_link).to_be_focused()
    expect(chart.get_by_role("button", name="10 分，0 部")).to_be_disabled()
    rating = chart.get_by_role("button", name="9 分，1 部")
    rating.press("ArrowRight")
    expect(chart.get_by_role("button", name="7 分，1 部")).to_be_focused()
    page.keyboard.press("End")
    expect(chart.get_by_role("button", name="1 分，1 部", exact=True)).to_be_focused()
    page.keyboard.press("Home")
    expect(rating).to_be_focused()
    page.keyboard.press("Escape")
    query = page.get_by_role("searchbox", name="搜索番剧")
    expect(query).to_be_focused()
    expect(page.get_by_label("观看状态或评分")).to_have_value("all")
    chart.get_by_role("button", name="1 分，1 部", exact=True).tap()
    title = page.locator("#watched a span[title]")
    expect(title).to_have_count(1)
    assert title.evaluate("el => el.clientWidth > 150 && el.scrollHeight <= el.clientHeight + 1")
    chart.get_by_role("button", name="9 分，1 部").tap()
    matches = page.locator('main a[href^="https://bgm.tv/subject/"]')
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/9")
    rating.focus()
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    expect(rating).to_be_focused()
    query.fill("萤火虫 校园")
    page.get_by_role("button", name="取消评分，查看 1 部番剧").tap()
    expect(year).to_have_value("2025")
    expect(query).to_be_focused()
    expect(matches.locator("mark")).to_have_text(["萤火虫", "校园"])
    matches.locator("img").evaluate("image => image.decode()")
    expect(matches).to_have_accessible_name("1 分 " + items[0]["nameCn"] + " 校园")
    assert matches.locator("span[title]").first.bounding_box()["width"] > 150
    assert matches.locator("mark").first.evaluate("""el =>
        el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom + 1""")
    query.clear()
    year.select_option("2025")
    score = page.get_by_label("观看状态或评分")
    expect(score.locator('option[value="10"]')).to_contain_text("0 部")
    score.select_option("10")
    expect(year.locator('option[value="2024"]')).to_contain_text("1 部")
    expect(page.get_by_role("button", name="取消评分，查看 5 部番剧")).to_be_in_viewport(ratio=1)
    page.get_by_role("button", name="取消年份，查看 1 部番剧").tap()
    expect(year).to_have_value("")
    expect(score).to_have_value("10")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/10")
    query.fill("#2")
    expect(page.get_by_role("button", name="取消评分，查看 1 部番剧")).to_be_visible()
    query.press("ArrowUp")
    expect(page.get_by_role("button", name="清空关键词，查看 1 部番剧")).to_be_focused()
    page.keyboard.press("Escape")
    expect(query).to_be_focused()
    expect(query).to_have_value("#2")
    query.press("Escape")
    expect(query).to_have_value("")
    expect(score).to_have_value("10")
    query.fill("#2")
    page.get_by_role("button", name="清空关键词，查看 1 部番剧").tap()
    expect(score).to_have_value("10")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/10")
    query.fill("___unknown___")
    page.get_by_role("button", name="清空关键词，查看 1 部番剧").tap()
    expect(query).to_have_value("")
    expect(score).to_have_value("10")
    year.select_option("2025")
    chart.get_by_role("button", name="9 分，1 部").tap()
    query.fill("#2")
    relax = page.get_by_role("button", name="取消筛选，查看 1 部番剧")
    expect(relax).to_be_in_viewport(ratio=1)
    relax.tap()
    expect(query).to_have_value("#2")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/2")
    expect(matches.locator("mark")).to_have_text("#2")
    expect(matches).to_be_in_viewport(ratio=1)
    expect(page.get_by_role("heading", name="2 分", exact=True)).to_have_count(1)
    check_ime(query)
    query.press("Enter")
    expect(matches).to_be_focused()
    expect(matches).to_be_in_viewport(ratio=1)
    matches.press("Escape")
    expect(query).to_be_focused()
    assert query.bounding_box()["y"] >= 56
    expect(query).to_have_value("#2")
    page.get_by_role("button", name="重置筛选").tap()
    year.select_option("年份不详")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/11")
    page.evaluate("location.hash = 'subject=2'")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/2")
    page.evaluate("location.hash = 'watched'")
    expect(matches).to_have_count(11)
    visit(page, "/anime")
    query.fill("Story 1")
    query.press("ArrowUp")
    expect(matches.last).to_be_focused()
    page.keyboard.press("Escape")
    expect(query).to_be_focused()
    query.press("ArrowDown")
    expect(matches.first).to_be_focused()
    page.keyboard.press("Escape")
    query.press("Enter")
    expect(page.locator('a[href="https://bgm.tv/subject/1"]')).to_be_focused()
    page.keyboard.press("Escape")
    expect(query).to_have_value("Story 1")
    query.fill("萤火")
    query.press("ArrowDown")
    expect(page.locator('a[href="https://bgm.tv/subject/10"]')).to_be_focused()
    query.press("Enter")
    expect(page.locator('a[href="https://bgm.tv/subject/1"]')).to_be_focused()
    query.clear()
    page.locator('a[href="#watched"]').tap()
    expect(page.locator("#watched")).to_be_in_viewport()
    page.locator('a[href="#watched"]').tap()
    expect(page.locator("#watched-title")).to_be_focused()
    query.fill("Story")
    year.select_option("2025")
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("#2")
    page.locator('dialog[open] a[href="/anime#subject=2"]').tap()
    expect(matches).to_have_count(1)
    expect(matches).to_be_focused()
    expect(matches).to_be_in_viewport(ratio=1)
    query.focus()
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("#2")
    page.locator('dialog[open] a[href="/anime#subject=2"]').tap()
    expect(matches).to_be_focused()
    expect(matches).to_be_in_viewport(ratio=1)
    page.go_back()
    expect(query).to_have_value("Story")
    expect(year).to_have_value("2025")
    expect(matches).to_have_count(5)
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(page.locator("#watched")).to_be_in_viewport()
    expect(query).to_have_value("Story")
    expect(year).to_have_value("2025")
    expect(matches).to_have_count(5)
    visit(page, "/anime")
    query.fill("Story")
    year.select_option("2025")
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("#2")
    page.locator('dialog[open] a[href="/anime#subject=2"]').tap()
    expect(matches).to_have_count(1)
    page.locator('a[href="#watched"]').tap()
    expect(matches).to_have_count(11)
    page.go_back()
    expect(query).to_have_value("#2")
    page.go_back()
    expect(query).to_have_value("Story")
    expect(year).to_have_value("2025")
    expect(matches).to_have_count(5)
    # Editing a linked item removes the fragment. Both history entries now
    # have the same URL, but they represent different filtered lists.
    query.focus()
    query.evaluate("el => el.setSelectionRange(1, 4, 'backward')")
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("Story 4")
    expect(page.locator("dialog[open] ol a").first).to_have_attribute("href", "/anime#subject=4")
    page.get_by_label("搜索全站").fill("#2")
    page.locator('dialog[open] a[href="/anime#subject=2"]').tap()
    expect(query).to_have_value("#2")
    query.fill("Unrated")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/11")
    assert not urlparse(page.url).fragment
    page.go_back()
    expect(query).to_have_value("Story")
    expect(year).to_have_value("2025")
    expect(matches).to_have_count(5)
    expect(query).to_be_focused()
    assert query.evaluate("el => [el.selectionStart, el.selectionEnd, el.selectionDirection]") == [1, 4, "backward"]
    page.go_forward()
    expect(query).to_have_value("Unrated")
    expect(query).to_be_focused()
    page.evaluate("location.hash = 'subject=2bad'")
    expect(matches).to_have_count(0)
    expect(query).to_be_focused()
    expect(page.get_by_text("番剧链接中的条目编号无效，请重新搜索。")).to_be_visible()
    # A score picked in the select can be outside the scrollable chart.
    items.extend({"id": 100 + i, "name": f"Half {i}", "status": "watched",
                  "score": i + 0.5, "cover": None} for i in range(1, 10))
    visit(page, "/anime")
    score.focus()
    for value in ("1", "10"):
        score.select_option(value)
        expect(chart.locator('button[aria-pressed="true"]')).to_be_in_viewport(ratio=1)
        expect(score).to_be_focused()
    del items[11:]
    items[1]["nameCn"] = items[2]["nameCn"] = "星空"
    visit(page, "/anime")
    query.fill("星空")
    expect(matches).to_have_count(2)
    for i in (2, 3):
        twin = page.locator(f'#watched a[href$="/{i}"]')
        expect(twin).to_contain_text(items[i - 1]["airDate"])
        expect(twin).to_contain_text(f"Story {i}")
        del items[i - 1]["nameCn"]
    items.extend({"id": i, "name": f"Story {i}", "status": "watched", "cover": None}
                 for i in range(12, 68))
    # Focusing the load button brings the sentinel into view. Do not move
    # the button a batch away before the reader can activate it.
    visit(page, "/anime")
    more = page.get_by_role("button", name="继续展开")
    expect(matches).to_have_count(30)
    matches.last.evaluate("el => el.focus({preventScroll:true})")
    page.keyboard.press("Tab")
    expect(more).to_be_focused()
    expect(more).to_be_in_viewport()
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').first.tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    expect(more).to_be_focused()
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    expect(matches).to_have_count(30)
    expect(more).to_be_in_viewport()
    page.keyboard.press("Enter")
    expect(matches.nth(30)).to_be_focused()
    # With automatic loading unavailable, Enter should reach the new batch even
    # when the last page removes the button that previously held focus.
    page.add_init_script("delete window.IntersectionObserver")
    visit(page, "/anime")
    matches.first.focus()
    page.keyboard.press("ArrowRight")
    expect(matches.nth(1)).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(matches.first).to_be_focused()
    matches.nth(29).focus()
    page.keyboard.press("ArrowRight")
    expect(more).to_be_focused()
    for width, height in [(844, 390), (320, 568)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(more).to_be_focused()
        expect(more).to_be_in_viewport(ratio=1)
        assert more.bounding_box()["y"] >= (72 if width >= 768 else 56)
    for index in (30, 60):
        expect(matches).to_have_count(index)
        more.press("Enter")
        expect(matches.nth(index)).to_be_focused()
        expect(matches.nth(index)).to_be_in_viewport()
    expect(more).to_have_count(0)
    last = matches.last
    last.focus()
    last.evaluate("el => el.scrollIntoView({block:'center'})")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.set_viewport_size({"width": 844, "height": 390})
    page.go_back()
    expect(matches).to_have_count(len(items))
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport(ratio=1)
    assert last.bounding_box()["y"] >= 72
    # Follow a specific subject, leave the shelf, then return through
    # both history entries after switching from landscape to portrait.
    query.fill("Story")
    page.get_by_label("观看状态或评分").select_option("watched")
    item = matches.nth(18)
    item.focus()
    item.evaluate("el => el.scrollIntoView({block:'center'})")
    href = item.get_attribute("href")
    page.keyboard.press("Control+k")
    page.get_by_label("搜索全站").fill("#2")
    page.locator('dialog[open] a[href="/anime#subject=2"]').tap()
    expect(query).to_have_value("#2")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').tap()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.set_viewport_size({"width": 320, "height": 568})
    page.go_back()
    expect(query).to_have_value("#2")
    page.go_back()
    expect(query).to_have_value("Story")
    expect(page.get_by_label("观看状态或评分")).to_have_value("watched")
    expect(item).to_have_attribute("href", href)
    expect(item).to_be_focused()
    expect(item).to_be_in_viewport(ratio=1)
    assert item.bounding_box()["y"] >= 56
    year.focus()
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').first.tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(year).to_be_focused()
    expect(year).to_be_in_viewport(ratio=1)
    # A refreshed snapshot no longer offers the selected year and rating.
    query.fill("Story 2")
    score.select_option("2")
    year.select_option("2024")
    expect(matches).to_have_count(1)
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').first.tap()
    expect(page.locator("#about-title")).to_be_visible()
    items[:] = [dict(items[1], score=7, airDate="2012-01-01")]
    page.evaluate("() => { const now = Date.now; Date.now = () => now() + 301000 }")
    page.go_back()
    expect(query).to_have_value("Story 2")
    expect(year).to_have_value("")
    expect(score).to_have_value("all")
    expect(matches).to_have_attribute("href", "https://bgm.tv/subject/2")
    context.close()
    print("PASS anime: narrow ratings, year, unknown dates, score and hash navigation", flush=True)


def check_landscape(browser):
    context = browser.new_context(viewport={"width": 844, "height": 390}, has_touch=True,
                                  user_agent=p.devices["iPhone 13"]["user_agent"],
                                  is_mobile=True, reduced_motion="reduce")
    page = test_page(context)
    visit(page, "/blog/math/Fubini-Tonelli定理")
    notice = page.get_by_role("button", name="关闭电脑访问提示")
    expect(notice).to_have_count(1)
    panel = page.get_by_text("搜索与浏览笔记", exact=True)
    panel.tap()
    local = page.get_by_role("searchbox", name="搜索当前笔记")
    local.fill("Gautschi 考研")
    page.set_viewport_size({"width": 1024, "height": 720})
    hit = page.locator('[aria-label="笔记搜索结果"] a').filter(has_text="部分积的上界估计")
    tag = hit.locator("span:last-child mark").filter(has_text="考研")
    expect(tag).to_be_visible()
    assert tag.evaluate("""el => Array.from(el.getClientRects()).every(
        r => r.right <= el.parentElement.getBoundingClientRect().right + 1)""")
    page.set_viewport_size({"width": 844, "height": 390})
    local.fill("定理")
    results = page.locator('[aria-label="笔记搜索结果"] a')
    expect(results.first).to_be_visible()
    check_ime(local)
    for width, height in ((1152, 780), (844, 390)):
        page.set_viewport_size({"width": width, "height": height})
        expect(local).to_have_value("定理")
        expect(local).to_be_focused()
        expect(results.first).to_be_visible()
    panel.tap()
    page.evaluate("document.getElementById('app-scroll-root').scrollTop = 2600")
    assert notice.evaluate("el => el.closest('header') && el.getBoundingClientRect().bottom <= 72")
    expect(page.get_by_role("button", name="本页目录")).to_be_in_viewport(ratio=1)
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    query = page.get_by_label("搜索全站")
    query.fill("homology")
    expect(page.locator("dialog[open] ol a").nth(12)).to_be_visible()
    for _ in range(12):
        query.press("ArrowDown")
    page.evaluate("""() => {
        Object.defineProperty(visualViewport, 'height', { value: 183 })
        Object.defineProperty(visualViewport, 'offsetTop', { value: 61 })
        visualViewport.dispatchEvent(new Event('resize'))
    }""")
    page.wait_for_function("""() => {
        const hit = document.querySelector('dialog[open] [data-current=true]')?.getBoundingClientRect()
        return hit?.top >= 61 && hit.bottom <= 244
    }""", timeout=5000)
    query.press("ArrowDown")
    expect(page.locator('dialog[open] ol a').nth(13)).to_have_attribute("data-current", "true")
    visit(page, "/papers")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    page.get_by_role("button", name="读过的论文").tap()
    toggle = page.get_by_role("button", name="文件夹关系图", exact=True)
    expect(toggle).to_have_attribute("aria-expanded", "false")
    first = page.locator("button[data-paper-id]").first
    expect(first).to_be_in_viewport(ratio=0.5)
    toggle.tap()
    expect(page.locator("#paper-folder-graph")).to_be_visible()
    toggle.tap()
    expect(page.locator("#paper-folder-graph")).to_be_hidden()
    paper = page.locator("button[data-paper-id]").nth(20)
    paper.focus()
    page.set_viewport_size({"width": 1152, "height": 780})
    expect(paper).to_be_in_viewport()
    paper.press("Enter")
    expect(page.get_by_role("button", name="关闭论文预览")).to_be_focused()
    page.set_viewport_size({"width": 844, "height": 390})
    page.keyboard.press("Escape")
    expect(paper).to_be_focused()
    expect(paper).to_be_in_viewport()
    page.set_viewport_size({"width": 1152, "height": 780})
    page.get_by_label("搜索论文").fill("topolog")
    paper = page.locator("button[data-paper-id]").nth(12)
    paper.focus()
    paper.evaluate("e => e.scrollIntoView({block: 'center'})")
    inner = page.locator("[data-list-scroll]").evaluate("el => el.scrollTop")
    assert inner > 0
    selected = paper.get_attribute("data-paper-id")
    page.keyboard.press("Control+k")
    query.fill("barcode")
    page.locator('dialog[open] a[href^="/papers#paper="]').first.tap()
    expect(page.get_by_role("button", name="关闭论文预览")).to_be_focused()
    page.go_back()
    expect(page.get_by_label("搜索论文")).to_have_value("topolog")
    expect(paper).to_be_focused()
    page.wait_for_function("top => Math.abs(document.querySelector('[data-list-scroll]').scrollTop - top) <= 6", arg=inner, timeout=5000)
    page.keyboard.press("Control+k")
    query.fill("Fubini")
    page.locator("dialog[open] ol a").filter(has_text="Fubini-Tonelli").first.tap()
    expect(page.locator("#main-content")).to_be_visible()
    page.go_back()
    expect(page.get_by_label("搜索论文")).to_have_value("topolog")
    expect(page.locator("button[data-paper-id]:focus")).to_have_attribute("data-paper-id", selected)
    expect(paper).to_be_in_viewport()
    page.wait_for_function("top => Math.abs(document.querySelector('[data-list-scroll]').scrollTop - top) <= 6", arg=inner, timeout=5000)
    page.set_viewport_size({"width": 844, "height": 390})
    page.route("**/__anime.json", lambda r: r.fulfill(json={
        "version": 1, "username": "test", "items": [
            {"id": 42, "name": "Story 42", "nameCn": "银河之旅", "score": 9, "status": "watched", "cover": None}
        ]}))
    visit(page, "/anime")
    page.get_by_label("搜索番剧").fill("Story 42")
    expect(page.locator("#watched a mark").first).to_be_in_viewport(ratio=1)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.set_viewport_size({"width": 568, "height": 320})
    expect(page.locator("#watched a mark").last).to_be_in_viewport(ratio=1)
    expect(notice).to_have_count(1)
    visit(page, "/papers")
    page.wait_for_function("history.scrollRestoration === 'manual'")
    page.get_by_role("button", name="读过的论文").tap()
    expect(first).to_be_in_viewport(ratio=0.5)
    context.close()
    print("PASS landscape: reading, keyboard offset, folder graph, filtered anime", flush=True)


def check_sections(browser):
    check_search(browser)
    check_mobile_reading(browser)
    check_note_content(browser)
    check_anime(browser)
    check_landscape(browser)


def check_desktop(browser):
    # Check CSS geometry and navigation with the same buffer size as the return trip.
    context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=0.5)
    page = test_page(context)
    nav = page.get_by_role("navigation", name="主导航", exact=True)
    expect(nav.get_by_role("link")).to_have_text(names)
    brand = page.get_by_title("回到观景窗", exact=True)
    expect(brand).to_have_attribute("href", "/")
    hrefs = nav.get_by_role("link").evaluate_all("links => links.map(a => a.getAttribute('href'))")
    for route, href in zip(routes, hrefs):
        assert href == route or (route == "/blog" and href.startswith("/blog/")), href
    for width in [768, 960, 1280, 1440]:
        page.set_viewport_size({"width": width, "height": 900})
        bounds = [link.bounding_box() for link in nav.get_by_role("link").all()]
        assert all(b and b["x"] >= 0 and b["x"] + b["width"] <= width and b["height"] >= 44 for b in bounds)
        assert len({round(b["y"]) for b in bounds}) == 1
        b = brand.bounding_box()
        assert b["x"] + b["width"] <= bounds[0]["x"], "Brand overlaps navigation"
    page.keyboard.press("Control+k")
    search = page.get_by_role("searchbox", name="搜索全站")
    expect(search).to_be_focused()
    search.fill("研究身份")
    result = page.locator('dialog[open] ol a[href="/about#about-research"]')
    expect(result).to_be_visible()
    result.click()
    expect(page.locator("#about-research")).to_be_in_viewport()
    assert urlparse(page.url).fragment == "about-research"
    expect(search).not_to_be_visible()
    for name, href in zip(names, hrefs):
        nav.get_by_role("link", name=name, exact=True).click()
        page.wait_for_url(lambda url: unquote(urlparse(url).path) == unquote(href), timeout=30000)
        expect(nav.locator('[aria-current="page"]')).to_have_text([name])
    context.close()
    return hrefs


def check_return_home(browser):
    # Both WebGL scenes can be alive during the transition. Exercise reduced
    # motion here to keep the overlap short. The link pass uses normal motion.
    context = browser.new_context(viewport={"width": 1440, "height": 900},
                                  device_scale_factor=0.5, reduced_motion="reduce")
    page = test_page(context)
    nav = page.get_by_role("navigation", name="主导航", exact=True)
    brand = page.get_by_title("回到观景窗", exact=True)
    brand.focus()
    page.keyboard.press("Tab")
    assert nav.get_by_role("link", name="项目", exact=True).evaluate("a => a === document.activeElement")
    page.keyboard.press("Enter")
    page.wait_for_url("**/projects")
    page.set_viewport_size({"width": 667, "height": 375})
    room_search = page.get_by_role("button", name="站内搜索", exact=True)
    room_search.click()
    search = page.get_by_role("searchbox", name="搜索全站")
    expect(search).to_be_focused()
    page.keyboard.press("Escape")
    expect(room_search).to_be_focused()
    page.set_viewport_size({"width": 1440, "height": 900})
    brand.click()
    page.wait_for_url(args.url + "/")
    expect(page.locator("[data-home-rail] a[data-edge-trigger]")).to_have_count(len(names))
    page.get_by_role("button", name="站内搜索", exact=True).click()
    expect(search).to_be_focused()
    page.keyboard.press("Escape")
    expect(search).not_to_be_visible()
    context.close()
    print("PASS desktop: bounds, current section, keyboard links and return to window", flush=True)


def check_navigation(browser, hrefs):
    # Use a chapter with enough preceding math for typography changes to affect scroll position.
    context = browser.new_context(viewport={"width": 1200, "height": 800}, reduced_motion="reduce")
    page = test_page(context)
    visit(page, "/blog/math/Fubini-Tonelli定理")
    explorer = page.get_by_role("searchbox", name="搜索当前笔记")
    explorer.fill("___no_matching_note___")
    explorer.press("ArrowDown")
    expect(page.get_by_role("button", name="清空搜索，浏览目录", exact=True)).to_be_focused()
    page.keyboard.press("Enter")
    expect(explorer).to_be_focused()
    expect(explorer).to_have_value("")
    expect(page.get_by_role("list", name="笔记目录树")).to_be_visible()
    tree = page.get_by_role("list", name="笔记目录树")
    explorer.press("ArrowDown")
    expect(tree.locator("summary, a").first).to_be_focused()
    folder = tree.locator("details[open]").first
    folder.locator("summary").first.focus()
    page.keyboard.press("ArrowRight")
    expect(folder.locator(":scope > ul :is(summary, a)").first).to_be_focused()
    page.keyboard.press("ArrowLeft")
    expect(folder.locator("summary").first).to_be_focused()
    page.keyboard.press("End")
    expect(tree.locator("summary, a").last).to_be_focused()
    page.keyboard.press("Home")
    expect(tree.locator("summary, a").first).to_be_focused()
    page.keyboard.press("Escape")
    expect(explorer).to_be_focused()
    explorer.fill("定理")
    results = page.get_by_role("list", name="笔记搜索结果").get_by_role("link")
    expect(results.nth(1)).to_be_visible()
    expect(results.first.locator("mark").first).to_have_text("定理")
    explorer.press("ArrowUp")
    expect(page.get_by_role("button", name="继续查看")).to_be_focused()
    page.keyboard.press("Enter")
    expect(results.nth(10)).to_be_focused()
    # Open a result in the second batch. Back should still have that batch
    # and the chosen result, even with the narrow explorer collapsed by default.
    entry = results.nth(15)
    route = entry.get_attribute("href")
    original = page.url
    entry.press("Enter")
    page.wait_for_url(lambda url: unquote(urlparse(url).path) == unquote(route))
    expect(explorer).to_have_value("")
    page.set_viewport_size({"width": 760, "height": 390})
    page.go_back()
    page.wait_for_url(original)
    expect(explorer).to_have_value("定理")
    expect(entry).to_be_focused()
    expect(entry).to_be_in_viewport(ratio=0.98)
    page.set_viewport_size({"width": 660, "height": 340})
    expect(entry).to_be_in_viewport(ratio=0.98)
    toggle = page.locator("summary").filter(has_text="搜索与浏览笔记")
    toggle.click()
    expect(explorer).to_be_hidden()
    page.evaluate("window.scrollTo({top: 2600, behavior: 'instant'})")
    page.wait_for_function("scrollY === 2600")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/papers"]').click()
    expect(page.get_by_label("搜索论文")).to_be_visible()
    page.go_back()
    page.wait_for_url(original)
    page.wait_for_function("Math.abs(scrollY - 2600) <= 5")
    expect(explorer).to_be_hidden()
    toggle.click()
    explorer.fill("定理")
    explorer.press("ArrowDown")
    expect(results.first).to_be_focused()
    page.keyboard.press("Escape")
    expect(explorer).to_be_focused()
    page.keyboard.press("Escape")
    expect(explorer).to_be_hidden()
    expect(page.locator("summary").filter(has_text="搜索与浏览笔记")).to_be_focused()
    page.set_viewport_size({"width": 1200, "height": 800})
    explorer.fill("定理")
    explorer.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    expect(results.nth(1)).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(results.first).to_be_focused()
    page.keyboard.press("Escape")
    expect(explorer).to_be_focused()
    expect(explorer).to_have_value("")
    chapter = page.locator("[data-outline]:visible a").nth(2)
    chapter.click()
    expect(chapter).to_have_attribute("aria-current", "location")
    assert chapter.evaluate("""a => JSON.parse(sessionStorage.getItem('journal-read-v1') || '[]')[0]?.anchor
        === decodeURIComponent(a.hash.slice(1))"""), "New chapter was not saved on selection"
    target = page.url
    page.get_by_role("button", name="专注阅读", exact=True).click()
    page.get_by_role("button", name="字号", exact=True).click()
    page.get_by_role("button", name="放大字号").click()
    page.keyboard.press("Escape")
    page.keyboard.press("Control+k")
    search = page.get_by_role("searchbox", name="搜索全站")
    search.fill("homology")
    page.locator('dialog[open] a[href^="/papers#paper="]').first.click()
    page.get_by_role("button", name="关闭论文预览").click()
    page.get_by_role("button", name="站内搜索", exact=True).click()
    page.locator('dialog[open] ol a[href^="/blog/"]').first.click()
    page.wait_for_url(target)
    expect(chapter).to_have_attribute("aria-current", "location")
    # Next's pushState navigation can position the anchor without updating CSS :target.
    page.wait_for_function("""() => {
        const h = document.getElementById(decodeURIComponent(location.hash.slice(1)))
        const top = h?.getBoundingClientRect().top
        return h?.closest("article") && top >= 110 && top < 150
    }""")
    context.close()
    print("PASS reading: focus, text resize and return to the same chapter from a paper", flush=True)

    # A fresh tab can have an about:blank entry, but no previous page on the site.
    context = browser.new_context(viewport={"width": 320, "height": 568}, has_touch=True,
                                  is_mobile=True, reduced_motion="reduce")
    context.add_init_script("sessionStorage.setItem('journal-desktop-notice', 'dismissed')")
    page = test_page(context)
    page.wait_for_function("history.scrollRestoration === 'manual'")
    back = page.get_by_role("button", name="返回上一页")
    back.tap()
    page.wait_for_url(lambda url: unquote(urlparse(url).path) == unquote(hrefs[3]), timeout=5000)
    back.tap()
    expect(page.get_by_role("dialog", name="移动导航")).to_be_visible()
    page.keyboard.press("Escape")
    page.route("**/api/search-index", lambda r: r.fulfill(status=503))
    page.evaluate("""() => sessionStorage.setItem('journal-read-v1', JSON.stringify([{
        route: '/blog/math/Fubini-Tonelli定理', anchor: 'chapter', heading: '积分与截面'
    }]))""")
    page.get_by_role("button", name="站内搜索", exact=True).tap()
    recent = page.get_by_role("list", name="最近阅读").get_by_role("link").first
    retry = page.get_by_role("button", name="重新加载栏目索引")
    expect(retry).to_be_visible()
    for height in (218, 320):
        page.evaluate("""height => {
            Object.defineProperty(visualViewport, 'height', { configurable: true, value: height })
            visualViewport.dispatchEvent(new Event('resize'))
        }""", height)
        expect(recent).to_be_in_viewport(ratio=1)
        assert retry.bounding_box()["y"] + retry.bounding_box()["height"] <= height
    expect(recent.locator("span")).to_have_text("积分与截面")
    expect(recent.locator("span")).to_be_visible()
    context.close()
    print("PASS mobile: new tab, recent reading and retry above the keyboard", flush=True)

    for width, reduced in [(320, "reduce"), (390, "no-preference"), (390, "reduce")]:
        context = browser.new_context(viewport={"width": width, "height": 844}, has_touch=True,
                                      user_agent=p.devices["iPhone 13"]["user_agent"],
                                      is_mobile=True, reduced_motion=reduced)
        page = test_page(context)
        expect(page.get_by_title("进入笔记", exact=True)).to_have_attribute("href", hrefs[3])
        notice = page.get_by_role("button", name="关闭电脑访问提示")
        notice.tap()
        page.reload(wait_until="networkidle")
        expect(notice).to_have_count(0)
        finder = page.get_by_role("button", name="站内搜索", exact=True)
        back = page.get_by_role("button", name="返回上一页", exact=True).bounding_box()
        assert back["x"] + back["width"] <= finder.bounding_box()["x"]
        finder.tap()
        search_dialog = page.get_by_role("dialog", name="站内搜索")
        expect(search_dialog.get_by_role("searchbox")).to_be_focused()
        expect(search_dialog.get_by_role("link", name="项目", exact=True)).to_have_count(0)
        search_dialog.get_by_role("searchbox").fill("研究身份")
        scopes = search_dialog.get_by_role("group", name="搜索范围")
        expect(search_dialog.locator('a[href="/about#about-research"]')).to_be_visible()
        assert scopes.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        scopes.get_by_role("button", name="番剧").tap()
        search_dialog.get_by_role("button", name="查看全部").tap()
        expect(search_dialog.locator('a[href="/about#about-research"]')).to_be_visible()
        search_dialog.get_by_role("button", name="关闭站内搜索").tap()
        expect(search_dialog).not_to_be_visible()
        trigger = page.get_by_role("button", name="打开导航", exact=True)
        dialog = page.get_by_role("dialog", name="移动导航")

        def open_menu():
            trigger.tap()
            dialog.wait_for(state="visible")
            expect(dialog.get_by_role("button", name="关闭导航")).to_be_focused()
            expect(dialog).to_have_css("opacity", "1")

        open_menu()
        bounds = dialog.bounding_box()
        assert bounds["x"] >= 8 and bounds["x"] + bounds["width"] <= width - 8
        for link in dialog.get_by_role("link").all():
            b = link.bounding_box()
            assert b["x"] >= 0 and b["x"] + b["width"] <= width and b["width"] >= 44 and b["height"] >= 44
        expect(dialog.get_by_role("link")).to_have_text(names[1:])
        assert dialog.locator('[aria-current="page"]').all_text_contents() == ["关于"]
        page.keyboard.press("Shift+Tab")
        assert dialog.get_by_role("link", name="关于").evaluate("a => a === document.activeElement")
        page.keyboard.press("Tab")
        assert dialog.get_by_role("button", name="关闭导航").evaluate("b => b === document.activeElement")
        page.keyboard.press("Escape")
        dialog.wait_for(state="hidden")
        assert trigger.evaluate("b => b === document.activeElement")
        assert page.evaluate("document.body.style.overflow") != "hidden"
        open_menu()
        page.touchscreen.tap(10, 100)
        dialog.wait_for(state="hidden")
        open_menu()
        dialog.get_by_role("button", name="关闭导航").tap()
        dialog.wait_for(state="hidden")

        # Real touch events exercise Framer Motion's drag/pan recognition.
        cdp = context.new_cdp_session(page)
        b = trigger.bounding_box()
        x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for offset in range(10, 101, 10):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y + offset}]})
            page.wait_for_timeout(16)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        wait_for_settle(trigger)
        assert trigger.bounding_box()["y"] > b["y"] + 60
        assert trigger.get_attribute("aria-expanded") == "false", "Dragging opened the menu"

        open_menu()
        wheel = dialog.locator("div").first
        b = wheel.bounding_box()
        cx, cy, radius = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2, b["width"] * 0.35
        original_url = page.url
        original_rotation = wheel.evaluate("el => getComputedStyle(el).transform")
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": cx, "y": cy - radius}]})
        for step in range(1, 21):
            angle = -math.pi / 2 + step * math.pi / 40
            cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": cx + radius * math.cos(angle), "y": cy + radius * math.sin(angle)}]})
            page.wait_for_timeout(16)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        wait_for_settle(wheel)
        expect(wheel).not_to_have_css("transform", original_rotation)
        assert dialog.is_visible() and page.url == original_url, "Rotating accidentally navigated"
        dialog.get_by_role("link", name="友链", exact=True).tap()
        page.wait_for_url("**/friends")
        dialog.wait_for(state="hidden")
        for name, href in zip(names[1:], hrefs[1:]):
            open_menu()
            dialog.get_by_role("link", name=name, exact=True).tap()
            page.wait_for_url(lambda url: unquote(urlparse(url).path) == unquote(href), timeout=30000)
            dialog.wait_for(state="hidden")
        page.go_back()
        page.wait_for_url("**/friends")
        assert not dialog.is_visible()
        open_menu()
        dialog.get_by_role("link", name="番剧", exact=True).focus()
        page.set_viewport_size({"width": 1280, "height": 900})
        dialog.wait_for(state="hidden")
        # CSS hides the wheel before the resize event releases the body lock.
        page.wait_for_function("document.body.style.overflow !== 'hidden'", timeout=2000)
        wide = page.get_by_role("navigation", name="主导航", exact=True)
        expect(wide.get_by_role("link", name="番剧", exact=True)).to_be_focused()
        page.set_viewport_size({"width": width, "height": 680})
        expect(trigger).to_be_focused()
        expect(trigger).to_have_attribute("aria-expanded", "false")
        context.close()
        print(f"PASS mobile {width}/{reduced}: bounds, focus, close, touch drag/rotate, six links, back, resize", flush=True)
    assert not errors, errors


with sync_playwright() as p:
    if args.check_only:
        # Release the home and project scenes before opening the mobile contexts.
        def run_check(check, *params):
            browser = p.chromium.launch(headless=True, executable_path=args.browser)
            try:
                return check(browser, *params)
            finally:
                browser.close()

        run_check(check_sections)
        hrefs = run_check(check_desktop)
        run_check(check_return_home)
        run_check(check_navigation, hrefs)
        raise SystemExit(0)
    browser = p.chromium.launch(headless=True, executable_path=args.browser)
    for label, width, height in [("desktop", 1440, 900), ("mobile", 390, 844)]:
        mobile = label == "mobile"
        context = browser.new_context(viewport={"width": width, "height": height},
                                      reduced_motion="reduce", is_mobile=mobile, has_touch=mobile,
                                      user_agent=p.devices["iPhone 13"]["user_agent"] if mobile else None)

        page = context.new_page()
        for route in (["/", *routes] if label == "desktop" else routes[1:]):
            visit(page, route)
            try:
                page.wait_for_load_state("networkidle", timeout=10000)
            except PlaywrightTimeoutError:
                # Live music/cover providers can remain busy; do not replace their data.
                pass
            page.evaluate("document.fonts.ready")
            name = "home" if route == "/" else route[1:]
            page.screenshot(path=str(output / f"{name}-{label}.jpg"), type="jpeg", quality=75)
            print(f"Captured {args.stage}/{name}-{label}", flush=True)
        if label == "mobile":
            page.get_by_role("button", name="打开导航", exact=True).click()
            expect(page.get_by_role("dialog", name="移动导航")).to_have_css("opacity", "1")
            page.screenshot(path=str(output / "navigation-mobile.jpg"), type="jpeg", quality=85)
        context.close()
    browser.close()
