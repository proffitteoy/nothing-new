"""Check the paper library with locally compiled weekly reports, or capture both layouts.

Requires Python Playwright. Only --compare needs Pillow.
Captures stay in the ignored .sync/tmp-paper-monitor/.
"""

import argparse
import json
import re
import subprocess
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--url", default="http://127.0.0.1:3110")
parser.add_argument("--stage", choices=["before", "after"], required=True)
parser.add_argument("--browser", help="Optional Chromium executable")
parser.add_argument("--check-only", action="store_true", help="Run checks without writing files")
parser.add_argument("--check-updates", action="store_true", help="Run only delayed archive and failure checks")
parser.add_argument("--compare", action="store_true", help="Build two compact review sheets from both stages")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
output = root / ".sync/tmp-paper-monitor" / args.stage
observed_errors = []
motions = ["no-preference", "reduce"]
entry_selector = 'ol button[aria-controls="paper-library-preview"]'
issues = 'nav[aria-label="周报期数"]'
issue = '[aria-label="本期周报"]'
reader_id = "#paper-library-preview"


def local_reports():
    return json.loads(subprocess.check_output([
        "node", "--import", "tsx", "--input-type=module", "-e", """
        import {readFileSync} from 'node:fs'
        import {compilePaperReports} from './lib/papers.ts'
        const source = JSON.parse(readFileSync('./data/tda-reports.json', 'utf8'))
        process.stdout.write(JSON.stringify(await compilePaperReports(source)))
        """,
    ], cwd=root, encoding="utf-8"))


def check_dates(page, snapshot, current):
    expect(page.locator(issues + " time")).to_have_text([report["date"] for report in snapshot])
    expect(page.locator(issues + ' [aria-pressed="true"] time')).to_have_text(current)


def visit(browser, width, motion="reduce", intercept=None):
    context = browser.new_context(
        viewport={"width": width, "height": 900 if width >= 768 else 844},
        device_scale_factor=1, reduced_motion=motion,
        is_mobile=width < 768, has_touch=width < 768,
    )
    context.route("**/api/music?*", lambda r: r.fulfill(json=[]))
    context.route("**/anime/latest.json", lambda r: r.fulfill(json={"snapshot": "/__anime.json"}))
    context.route("**/__anime.json", lambda r: r.fulfill(json={"version": 1, "username": "test", "items": []}))
    context.route("**/api/papers?latest=1", lambda r: r.fulfill(json={"reports": reports[:1]}))
    context.route("**/api/papers", intercept or (lambda r: r.fulfill(json={"reports": reports})))
    page = context.new_page()
    page.on("pageerror", lambda error: observed_errors.append(str(error)))
    with page.expect_request("**/api/papers", timeout=60000):
        response = page.goto(args.url.rstrip("/") + "/papers", wait_until="domcontentloaded", timeout=60000)
        assert response and response.ok, "Paper library did not load"
    page.wait_for_function("document.documentElement.classList.contains('splash-seen')")
    expect(page.get_by_role("button", name="TDA 周报", exact=True)).to_have_attribute("aria-pressed", "true")
    if intercept is None:
        check_dates(page, reports, reports[0]["date"])
    return context, page, page.locator(reader_id)


def fits(page, container):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Page overflow"
    assert container.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), "Reading column overflow"


def same_html(locator, html):
    return locator.evaluate("""(el, html) => {
        const expected = document.createElement('div'); expected.innerHTML = html;
        if (el.closest('dialog')) {
            expected.querySelectorAll('a[href]:not([href^="#"])').forEach(a => {
                a.target = '_blank'; a.rel = 'noopener noreferrer';
            });
        }
        return el.innerHTML === expected.innerHTML;
    }""", html)


def check_contents(page, reader):
    buttons = page.locator(entry_selector)
    overview = page.locator(issue)
    for report in reports:
        day, papers = report["date"], report["papers"]
        page.locator(issues).get_by_text(day, exact=True).click()
        expect(overview).to_contain_text(f"{day} · {len(papers)} 篇选读")
        sections = list(filter(None, [report["introduction"], report["conclusion"]]))
        expect(overview.locator("details")).to_have_count(int(bool(sections)))
        if sections:
            assert overview.locator("details").get_attribute("open") is None
            overview.locator("summary").click()
            actual = overview.locator("details > div > div")
            expect(actual).to_have_count(len(sections))
            for index, html in enumerate(sections):
                assert same_html(actual.nth(index), html), "Overview content changed"
            overview.locator("summary").click()
        for index, paper in enumerate(papers):
            if index == buttons.count():
                page.get_by_role("button", name=f"再看 {min(30, len(papers) - index)} 篇").click()
            button = buttons.nth(index)
            expect(button.get_by_text(paper["title"], exact=True)).to_be_visible()
            button.click()
            expect(reader.locator("#library-paper-title")).to_have_text(paper["title"])
            priority = f" · 阅读优先级 {paper['priority']}" if paper["priority"] else ""
            expect(reader.locator("details[open] summary")).to_have_text(day + priority)
            assert same_html(reader.locator("details[open] > div > div"), paper["html"]), "Paper HTML changed"
            source = reader.get_by_role("link", name="阅读原文", exact=True)
            if paper["url"]:
                expect(source).to_have_attribute("href", paper["url"])
                expect(source).to_have_attribute("target", "_blank")
                expect(source).to_have_attribute("rel", "noopener noreferrer")
            else:
                expect(source).to_have_count(0)
            reader.get_by_role("button", name="关闭论文预览").click()
            expect(button).to_be_focused()
            check_dates(page, reports, day)
        expect(buttons).to_have_count(len(papers))
        print(f"PASS {day}: {len(papers)} titles, priorities, HTML, sources, overview and return context", flush=True)
    search = page.get_by_role("searchbox", name="搜索论文")
    title = reports[-1]["papers"][0]["title"]
    search.fill("___unmatched_weekly_paper___")
    expect(buttons).to_have_count(0)
    expect(page.get_by_text("没有找到论文", exact=True)).to_be_visible()
    page.get_by_role("button", name="清空搜索", exact=True).click()
    expect(search).to_be_focused()
    expect(search).to_have_value("")
    search.fill(title)
    expect(buttons.first.get_by_text(title, exact=True)).to_be_visible()
    search.clear()
    expect(page.get_by_text("没有找到论文", exact=True)).to_have_count(0)


def wait_for_paint(page):
    page.evaluate("() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")


def check_layout(browser):
    for motion in motions:
        context, page, reader = visit(browser, 1440, motion)
        buttons = page.locator(entry_selector)
        close = reader.get_by_role("button", name="关闭论文预览")
        scroll_root = page.locator("#app-scroll-root")
        for width in [1440, 1280, 768, 390, 320]:
            page.set_viewport_size({"width": width, "height": 900 if width >= 768 else 844})
            wait_for_paint(page)
            fits(page, page.locator('[aria-label="论文目录"]'))
            # Read every button in the same frame while the layout reacts to a resize.
            bounds = buttons.evaluate_all("""els => els.map(el => {
                const {x, y} = el.getBoundingClientRect()
                return {x, y}
            })""")
            assert len({round(b["x"]) for b in bounds}) == 1, "Contents must be one column"
            assert all(a["y"] < b["y"] for a, b in zip(bounds, bounds[1:]))
            expect(buttons.first.get_by_text(reports[0]["papers"][0]["title"], exact=True)).to_be_visible()
            page.keyboard.press("Tab")
            buttons.first.focus()
            assert buttons.first.evaluate("el => getComputedStyle(el).outlineStyle") != "none"
            page.keyboard.press("Enter")
            expect(close).to_be_focused()
            fits(page, reader.locator("article"))
            expect(page.locator("dialog[open]")).to_have_count(1)
            expect(scroll_root).to_have_css("overflow-y", "hidden")
            if motion == "reduce":
                expect(close).to_have_css("transition-property", "none")
                expect(buttons.first).to_have_css("transition-property", "none")
            page.keyboard.press("Shift+Tab")
            # Native dialogs may traverse browser chrome (activeElement becomes body).
            assert reader.evaluate("el => el.contains(document.activeElement) || document.activeElement === document.body")
            assert buttons.first.evaluate("el => { el.focus(); return el !== document.activeElement; }")
            close.focus()
            page.keyboard.press("Escape")
            expect(reader).to_be_hidden()
            expect(buttons.first).to_be_focused()
            expect(scroll_root).not_to_have_css("overflow-y", "hidden")
            print(f"PASS {width}/{motion}: single column, reader bounds, focus, scroll lock and Escape", flush=True)
        if motion == motions[0]:
            check_contents(page, reader)
            summary = page.locator(issue + " summary")
            summary.press("Enter")
            body = page.locator(issue + " details > div")
            body.evaluate("el => el.scrollIntoView({block: 'center', behavior: 'instant'})")
            before = body.bounding_box()["y"]
            page.keyboard.press("Control+k")
            page.locator('dialog[open] nav a[href="/about"]').first.click()
            expect(page.locator("#about-title")).to_be_visible()
            page.go_back()
            expect(body).to_be_visible()
            expect(summary).to_be_focused()
            assert abs(body.bounding_box()["y"] - before) < 5
        context.close()


def check_search(browser):
    shared = dict(reports[0]["papers"][0], title="Shared cover", url="https://arxiv.org/abs/2610.99991")
    other = dict(shared, title="Other cover", url=None)
    latest = dict(reports[0], papers=[shared])
    paragraphs = "".join(f'<p data-order="{i}">' + "跟随正在阅读的这一段文字。" * 12 + "</p>" for i in range(15))
    paragraphs += "<table><tr>" + "<td>Column</td>" * 8 + "</tr></table>"
    paragraphs += "<pre><code>" + "wide_code_" * 20 + "</code></pre><pre><code>short</code></pre>"
    older = dict(reports[-1], papers=[other, dict(shared, html=paragraphs)])
    pending = []
    context, page, reader = visit(browser, 320, intercept=pending.append)
    search = page.get_by_role("searchbox", name="搜索论文")
    buttons = page.locator(entry_selector)
    nav = page.locator(issues)
    search.fill("other cover")
    expect(page.get_by_text("正在加载往期", exact=False)).to_be_visible()
    expect(page.get_by_text("没有找到论文")).to_have_count(0)
    search.press("Enter")
    pending.pop().fulfill(json={"reports": [latest, older]})
    expect(buttons).to_have_count(1)
    expect(buttons.first).to_contain_text(older["date"])
    expect(buttons.first).to_be_focused()
    buttons.first.press("Escape")
    search.dispatch_event("keydown", {"key": "Enter", "keyCode": 229, "isComposing": False})
    expect(search).to_be_focused()
    search.press("Enter")
    expect(buttons.first).to_be_focused()
    buttons.first.press("Escape")
    expect(search).to_be_focused()
    expect(search).to_have_value("other cover")
    search.fill("cover")
    expect(buttons).to_have_count(2)
    expect(nav.locator("small")).to_have_text(["2 篇", "1 篇", "2 篇"])
    expect(buttons.first).to_contain_text("共 2 期")
    fits(page, page.locator('[aria-label="论文目录"]'))
    buttons.first.tap()
    expect(reader.locator("details[open] summary")).to_contain_text(latest["date"])
    expect(reader.get_by_role("button", name="上一篇论文")).to_be_disabled()
    expect(reader.locator("dd a")).to_have_attribute("href", shared["url"])
    article = reader.locator("article")
    close = reader.get_by_role("button", name="关闭论文预览")
    close.press("PageDown")
    assert article.evaluate("el => el.scrollTop > 0 && el.scrollTop < el.clientHeight")
    page.keyboard.press("End")
    assert article.evaluate("el => Math.abs(el.scrollTop + el.clientHeight - el.scrollHeight) <= 1")
    page.keyboard.press("Home")
    assert article.evaluate("el => el.scrollTop === 0")
    expect(close).to_be_focused()
    article.evaluate("el => el.scrollTop = 160")
    offset = article.evaluate("el => el.scrollTop")
    assert offset > 0
    reader.get_by_role("button", name="下一篇论文").tap()
    assert article.evaluate("el => el.scrollTop") == 0
    reader.get_by_role("button", name="上一篇论文").tap()
    assert article.evaluate("el => el.scrollTop") == offset
    # Switch before the browser has delivered the scroll and toggle events.
    article.evaluate("""el => {
        el.querySelectorAll('summary')[1].click()
        el.scrollTop = 372
        el.closest('dialog').querySelector('[aria-label="下一篇论文"]').click()
    }""")
    expect(reader.locator("#library-paper-title")).to_have_text(other["title"])
    reader.get_by_role("button", name="上一篇论文").tap()
    expect(article.locator("details[open]")).to_have_count(2)
    assert article.evaluate("el => el.scrollTop") == 372
    article.locator("details").last.locator("summary").tap()
    # Opening another issue is part of the reading position. Keep it across
    # papers, even if the window was rotated while viewing the second one.
    previous_issue = reader.locator("details").last
    previous_issue.locator("summary").tap()
    for wide in (previous_issue.locator("table"), previous_issue.locator("pre").first):
        expect(wide).to_have_attribute("tabindex", "0")
        wide.press("ArrowRight")
        page.wait_for_function("el => el.scrollLeft > 0", arg=wide.element_handle())
        expect(reader.locator("#library-paper-title")).to_have_text(shared["title"])
    assert previous_issue.locator("pre").last.get_attribute("tabindex") is None
    paragraph = previous_issue.locator('[data-order="7"]')
    expect(paragraph).to_be_visible()
    code = previous_issue.locator("pre").first
    # Set and capture the offset in the same frame. The previous ArrowRight
    # may still be animating between a position change and Playwright's tap.
    code.evaluate("""el => {
        el.scrollLeft = 140
        el.closest('dialog').querySelector('[aria-label="下一篇论文"]').click()
    }""")
    expect(reader.locator("#library-paper-title")).to_have_text(other["title"])
    reader.get_by_role("button", name="上一篇论文").tap()
    assert abs(code.evaluate("el => el.scrollLeft") - 140) <= 1
    paragraph.evaluate("""p => {
        const article = p.closest("article")
        article.scrollTop += p.getBoundingClientRect().top - article.getBoundingClientRect().top - 12
    }""")
    reader.get_by_role("button", name="下一篇论文").tap()
    page.set_viewport_size({"width": 844, "height": 390})
    reader.get_by_role("button", name="上一篇论文").tap()
    for width, height in [(844, 390), (320, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(paragraph).to_be_visible()
        page.wait_for_function("""() => {
            const p = document.querySelector('#paper-library-preview [data-order="7"]')
            const y = p.closest('article').getBoundingClientRect().top + 40
            const rect = p.getBoundingClientRect()
            return rect.top <= y && rect.bottom > y
        }""", timeout=4000)
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: async text => { window.citation = text }
    }, configurable: true})""")
    reader.get_by_role("button", name="复制引用").tap()
    expect(reader.get_by_role("button", name="引用已复制")).to_be_visible()
    assert shared["url"] in page.evaluate("window.citation")
    page.keyboard.press("ArrowRight")
    expect(reader.locator("#library-paper-title")).to_have_text(other["title"])
    expect(reader.get_by_role("button", name="下一篇论文")).to_be_disabled()
    page.evaluate("Object.defineProperty(navigator, 'clipboard', {value: undefined})")
    # A temporary copy field above the text disappears when changing papers.
    reader.get_by_role("button", name="上一篇论文").tap()
    reader.get_by_role("button", name="复制引用").tap()
    expect(reader.locator("textarea")).to_be_focused()
    paragraph.evaluate("""p => {
        const a = p.closest('article')
        a.scrollTop += p.getBoundingClientRect().top - a.getBoundingClientRect().top - 32
    }""")
    reader.get_by_role("button", name="下一篇论文").tap()
    reader.get_by_role("button", name="上一篇论文").tap()
    expect(reader.locator("textarea")).to_have_count(0)
    assert paragraph.evaluate("""p => Math.abs(p.getBoundingClientRect().top -
        p.closest('article').getBoundingClientRect().top - 32) <= 2""")
    reader.get_by_role("button", name="下一篇论文").tap()
    reader.get_by_role("button", name="复制引用").tap()
    manual = reader.locator("textarea")
    expect(manual).to_be_focused()
    assert manual.evaluate("el => el.selectionStart === 0 && el.selectionEnd === el.value.length")
    copy_link = reader.get_by_role("button", name="复制站内链接")
    copy_link.tap()
    expect(manual).to_have_count(1)
    expect(manual).to_be_focused()
    assert "/papers#paper=" in manual.input_value()
    manual.press("Escape")
    expect(copy_link).to_be_focused()
    reader.get_by_role("button", name="复制引用").tap()
    manual.press("ArrowLeft")
    expect(reader.locator("#library-paper-title")).to_have_text(other["title"])
    manual.press("Escape")
    expect(reader).to_be_visible()
    expect(manual).to_have_count(0)
    expect(reader.get_by_role("button", name="复制引用")).to_be_focused()
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {value: {
        writeText: () => new Promise((resolve, reject) => window.denyCopy = reject)
    }})""")
    reader.get_by_role("button", name="复制引用").tap()
    close = reader.get_by_role("button", name="关闭论文预览")
    close.focus()
    page.evaluate("() => window.denyCopy(Error('denied'))")
    expect(reader.get_by_role("button", name="复制引用")).to_be_visible()
    expect(close).to_be_focused()
    expect(manual).to_have_count(0)
    reader.get_by_role("button", name="上一篇论文").tap()
    expect(reader.locator("#library-paper-title")).to_have_text(shared["title"])
    expect(manual).to_have_count(0)
    page.keyboard.press("Escape")
    expect(buttons.first).to_be_focused()
    nav.get_by_text(older["date"], exact=True).tap()
    expect(buttons.first).to_contain_text(other["title"])
    search.fill("https://arxiv.org/pdf/2610.99991v2.pdf")
    expect(buttons).to_have_count(1)
    expect(buttons.locator("mark")).to_have_text("2610.99991")
    buttons.first.tap()
    expect(reader.locator("details[open] summary")).to_contain_text(older["date"])
    page.keyboard.press("Escape")
    nav.get_by_role("button", name="全部期数").tap()
    expect(buttons.first).to_contain_text(latest["date"])
    nav.locator("button").last.tap()
    search.evaluate("""el => {
        const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        el.dispatchEvent(new CompositionEvent('compositionstart', {bubbles: true}))
        for (const value of ['', 'cover']) {
            write.call(el, value)
            el.dispatchEvent(new InputEvent('input', {bubbles: true, isComposing: true, data: value}))
        }
        el.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true, data: 'cover'}))
    }""")
    expect(nav.locator("button").last).to_have_attribute("aria-pressed", "true")
    expect(buttons).to_have_count(2)
    search.clear()
    check_dates(page, [latest, older], older["date"])
    nav.locator("button").last.press("Home")
    expect(nav.locator("button").first).to_be_focused()
    page.keyboard.press("ArrowRight")
    expect(nav.locator("button").last).to_be_focused()
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    expect(buttons).to_have_count(2)
    books = json.loads((root / "data/paper-library.json").read_text(encoding="utf-8"))["papers"]
    arxiv = next(p["arxiv"] for p in books if p["readingStatus"] == "read" and p["arxiv"])
    page.get_by_role("button", name="读过的论文").tap()
    toggle = page.get_by_role("button", name="文件夹关系图", exact=True)
    expect(toggle).to_have_attribute("aria-expanded", "false")
    expect(page.locator("[data-kg-canvas]")).to_be_hidden()
    directory = page.locator('[aria-label="按文件夹浏览已读论文"] summary')
    expect(page.locator('[aria-label="文件夹内论文"] button').first).to_be_in_viewport()
    toggle.tap()
    expect(page.locator('[data-kg-surface]')).to_have_attribute("data-state", "ready")
    canvas = page.locator("[data-kg-canvas]")
    canvas.focus()
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(toggle).to_have_attribute("aria-expanded", "true")
    expect(canvas).to_be_focused()
    expect(canvas).to_be_in_viewport()
    toggle.tap()
    results = page.locator('[aria-label="文件夹内论文"] button')
    search.fill("Henry Adams Ziegelmeier")
    byline = results.filter(has_text="Persistence Images: A Stable Vector").locator("small")
    expect(byline.locator("mark").last).to_have_text("Ziegelmeier")
    assert byline.evaluate("""el => Array.from(el.querySelectorAll("mark")).every(
        mark => mark.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1)""")
    for query in [f"https://arxiv.org/pdf/{arxiv}v2.pdf", f"/papers#paper=doi:10.48550/arXiv.{arxiv}",
                  f"arXiv:{arxiv}v2 [math.AT]  4 Jan 2024", f"/papers#paper=arxiv%3A{arxiv}v2"]:
        search.fill(query)
        expect(results).to_have_count(1)
        expect(results.locator("small mark")).to_have_text(arxiv)
    search.press("Enter")
    expect(results.first).to_be_focused()
    results.first.press("Escape")
    expect(search).to_be_focused()
    directory.tap()
    expect(page.get_by_role("button", name="全部文件夹")).to_have_text("全部文件夹 1")
    directory.tap()
    results.first.tap()
    expect(reader).to_contain_text(arxiv)
    page.keyboard.press("Escape")
    expect(results.first).to_be_focused()
    search.fill("other cover")
    across = page.get_by_role("button", name="在周报中查看 1 篇")
    expect(across).to_be_in_viewport(ratio=1)
    across.tap()
    expect(search).to_be_focused()
    expect(search).to_have_value("other cover")
    expect(buttons).to_have_count(1)
    expect(buttons).to_contain_text(other["title"])
    page.get_by_role("button", name="读过的论文").tap()
    search.fill("Durham")
    affiliation = results.filter(has_text="Multiple hypothesis testing with persistent homology")
    expect(affiliation.locator("small")).to_have_text(re.compile("^…Durham, NC"))
    expect(affiliation.locator("mark").first).to_have_text("Durham")
    search.fill("___unmatched___")
    expect(across).to_have_count(0)
    search.press("ArrowDown")
    expect(page.get_by_role("button", name="清空搜索")).to_be_focused()
    page.keyboard.press("Escape")
    expect(search).to_be_focused()
    expect(search).to_have_value("___unmatched___")
    page.get_by_role("button", name="清空搜索").tap()
    expect(search).to_be_focused()
    expect(search).to_have_value("")
    expect(results.first).to_be_visible()
    all_ids = results.evaluate_all("els => els.map(el => el.dataset.paperId)")
    directory.tap()
    page.locator('[aria-label="按文件夹浏览已读论文"] ul button[aria-pressed]').first.tap()
    visible = results.evaluate_all("els => els.map(el => el.dataset.paperId)")
    outside = next(key for key in all_ids if key not in visible)
    page.evaluate("id => location.hash = 'paper=' + encodeURIComponent(id)", outside)
    reader.get_by_role("button", name="关闭论文预览").tap()
    returned = page.locator("button[data-paper-id]:focus")
    expect(returned).to_have_attribute("data-paper-id", outside)
    expect(returned).to_be_in_viewport()
    page.get_by_role("button", name="年份索引").tap()
    search.clear()
    years = page.get_by_role("combobox", name="选择发表年份")
    years.select_option(index=1)
    expect(page.get_by_role("heading", name=years.input_value(), exact=True)).to_be_visible()
    selected_year = years.input_value()
    search.fill("___no_year_matches___")
    expect(years).to_have_value(selected_year)
    expect(years.locator("option:checked")).to_contain_text("0 篇")
    page.set_viewport_size({"width": 568, "height": 320})
    page.evaluate("scrollTo(0, 0)")
    expect(page.get_by_role("button", name="清空搜索", exact=True)).to_be_in_viewport(ratio=1)
    page.set_viewport_size({"width": 320, "height": 568})
    page.get_by_role("button", name="清空搜索", exact=True).tap()
    expect(search).to_be_focused()
    expect(years).to_have_value(selected_year)
    years.select_option("2002")
    search.focus()
    page.set_viewport_size({"width": 1200, "height": 600})
    selected = page.locator('nav[aria-label="发表年份"] button[aria-pressed="true"]')
    expect(selected).to_contain_text("2002")
    expect(selected).to_be_in_viewport(ratio=0.99)
    expect(search).to_be_focused()
    selected.focus()
    page.set_viewport_size({"width": 320, "height": 568})
    expect(years).to_be_focused()
    page.set_viewport_size({"width": 1200, "height": 600})
    expect(selected).to_be_focused()
    page.set_viewport_size({"width": 320, "height": 568})
    expect(years).to_be_focused()
    years.select_option(value="")
    expect(page.locator(entry_selector)).to_have_count(30)
    rows = page.locator(entry_selector)
    search.press("ArrowDown")
    expect(rows.first).to_be_focused()
    rows.first.press("ArrowDown")
    expect(rows.nth(1)).to_be_focused()
    page.keyboard.press("Home")
    expect(rows.first).to_be_focused()
    page.get_by_role("button", name="再看 30 篇").tap()
    expect(page.locator(entry_selector).nth(30)).to_be_focused()
    title_left = rows.first.evaluate("el => el.children[1].getBoundingClientRect().left")
    page.keyboard.press("End")
    expect(rows.last).to_be_focused()
    assert rows.evaluate_all("""(buttons, left) => buttons.every(el => {
        const number = document.createRange()
        number.selectNodeContents(el.firstElementChild)
        const title = el.children[1].getBoundingClientRect()
        return Math.abs(title.left - left) <= 1 && title.left - number.getBoundingClientRect().right >= 7
    })""", title_left)
    page.evaluate("location.hash='paper=___missing___'")
    page.get_by_role("button", name="搜索其他论文").tap()
    expect(search).to_be_focused()
    assert "#" not in page.url
    page.evaluate("id => location.hash = 'paper=' + encodeURIComponent('arxiv:' + id + 'v2')", arxiv)
    expect(reader).to_be_visible()
    expect(reader).to_contain_text(arxiv)
    assert "#paper=" in page.url
    page.keyboard.press("Escape")
    expect(reader).to_be_hidden()
    # Back restores the selected nested folder as well as its filtered papers.
    page.get_by_role("button", name="读过的论文").tap()
    directory.tap()
    tree = page.locator('[aria-label="按文件夹浏览已读论文"] details')
    folders = tree.locator("button[aria-pressed]")
    folders.first.press("End")
    expect(folders.last).to_be_focused()
    page.keyboard.press("Home")
    expect(folders.first).to_be_focused()
    page.keyboard.press("Escape")
    expect(directory).to_be_focused()
    expect(folders.first).to_be_hidden()
    directory.press("Enter")
    tree.get_by_role("button", name="展开2026 第三届").first.tap()
    names = tree.locator("button[aria-pressed] > span")
    expect(names.filter(has_text="段海豹")).to_be_visible()
    assert names.evaluate_all("rows => rows.every(row => row.scrollWidth <= row.clientWidth + 1)")
    tree.get_by_role("button", name="收起2026 第三届").first.tap()
    for folder in ("同调投影算子", "写作选文"):
        tree.get_by_role("button", name="展开" + folder, exact=True).tap()
    selected = tree.locator("button[aria-pressed]").filter(has_text="本稿引用")
    selected.focus()
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(selected).to_be_focused()
    expect(selected).to_have_attribute("aria-pressed", "false")
    expect(folders.first).to_have_attribute("aria-pressed", "true")
    expect(selected).to_be_in_viewport(ratio=0.95)
    selected.tap()
    results.first.focus()
    paper = results.first.get_attribute("data-paper-id")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.go_back()
    expect(results.first).to_have_attribute("data-paper-id", paper)
    expect(results.first).to_be_focused()
    directory.tap()
    expect(selected).to_have_attribute("aria-pressed", "true")
    expect(selected).to_be_in_viewport(ratio=0.95)
    page.set_viewport_size({"width": 1120, "height": 700})
    expect(page.locator("[data-kg-canvas]")).to_be_visible()
    selected.focus()
    page.set_viewport_size({"width": 390, "height": 844})
    expect(toggle).to_be_visible()
    expect(selected).to_be_focused()
    expect(selected).to_be_in_viewport(ratio=0.95)
    context.close()
    print("PASS paper search: delayed archive, issue scope, deduplication, folder counts and focus", flush=True)


def check_graph(browser):
    context, page, reader = visit(browser, 1440)
    page.get_by_role("button", name="读过的论文").click()
    expect(page.locator("[data-kg-surface]")).to_have_attribute("data-state", "ready")
    canvas = page.locator("[data-kg-canvas]")
    canvas.scroll_into_view_if_needed()
    # Locate a real paper by its tooltip so the test does not depend on fixed graph coordinates.
    x, y, title = canvas.evaluate("""canvas => {
        const root = canvas.parentElement, rect = canvas.getBoundingClientRect()
        for (let y = rect.top + 45; y < Math.min(rect.bottom - 40, innerHeight - 15); y += 12) {
            for (let x = rect.left + 35; x < rect.right - 35; x += 12) {
                canvas.dispatchEvent(new PointerEvent('pointermove', {clientX: x, clientY: y}))
                if (!root.querySelector('[data-kg-tooltip]').hidden &&
                    root.querySelector('[data-kg-tip-meta]').textContent.startsWith('论文 ·'))
                    return [x, y, root.querySelector('[data-kg-tip-title]').textContent]
            }
        }
        throw Error("No visible paper in graph")
    }""")
    page.mouse.move(x, y)
    page.mouse.down()
    canvas.dispatch_event("pointercancel", {"pointerId": 1, "clientX": x, "clientY": y})
    page.mouse.up()
    wait_for_paint(page)
    expect(reader).to_be_hidden()
    page.mouse.click(x, y)
    expect(reader.locator("#library-paper-title")).to_have_text(title)
    page.keyboard.press("Escape")
    expect(canvas).to_be_focused()
    # Dispatch a synthetic event so no system print dialog opens in the test.
    assert canvas.evaluate("""el => ['p', '0', 'Enter', 'Escape'].every(key =>
        [{ctrlKey: true}, {metaKey: true}, {isComposing: true}, {keyCode: 229}].every(props =>
            el.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true, ...props}))))""")
    expect(reader).to_be_hidden()
    canvas.press("Enter")
    expect(reader.locator("#library-paper-title")).to_have_text(title)
    context.close()
    print("PASS graph: cancelled pointer, paper selection, focus and keyboard reopen", flush=True)


def check_updates(browser):
    latest = reports[0]
    next_day = (date.fromisoformat(latest["date"]) + timedelta(days=7)).isoformat()
    next_issue = dict(latest, date=next_day, introduction="", conclusion="",
                      papers=[dict(latest["papers"][0], priority="", url=None, html="<p>Sample</p>")])
    # Change the selected paper in the archive to catch accidental replacement mid-read.
    updated = dict(latest, papers=[dict(latest["papers"][0], html="<p>Updated</p>"), *latest["papers"][1:]])
    snapshot = [next_issue, updated, *reports[1:]]
    # When returning to a back issue, the latest-only response cannot replace it.
    context, page, _ = visit(browser, 390)
    page.locator(issues + " button").last.tap()
    selected = page.locator(entry_selector).first
    selected.focus()
    saved_id = selected.get_attribute("data-paper-id")
    page.keyboard.press("Control+k")
    page.locator('dialog[open] nav a[href="/about"]').tap()
    expect(page.locator("#about-title")).to_be_visible()
    page.evaluate("() => { const now = Date.now; Date.now = () => now() + 90000 }")
    pending = []
    page.route("**/api/papers", pending.append)
    with page.expect_request("**/api/papers"):
        page.go_back()
    expect(selected).to_be_focused()
    expect(selected).to_have_attribute("data-paper-id", saved_id)
    pending.pop().fulfill(status=503)
    expect(page.get_by_text("周报更新暂不可用", exact=False)).to_be_visible()
    check_dates(page, reports, reports[-1]["date"])
    expect(selected).to_be_focused()
    context.close()
    print("PASS archive return: stale cache, latest response, refresh failure and focus", flush=True)

    for close in [None, "button", "Escape", "backdrop"]:
        pending = []
        context, page, reader = visit(browser, 320 if close is None else 1440, intercept=pending.append)
        check_dates(page, reports[:1], latest["date"])
        button = page.locator(entry_selector).first
        if close:
            button.click()
            article = reader.locator("article").inner_html()
        pending.pop().fulfill(json={"reports": snapshot})
        check_dates(page, snapshot, latest["date"] if close else next_day)
        if close:
            assert reader.locator("article").inner_html() == article, "Update interrupted an article"
            if close == "button":
                reader.get_by_role("button", name="关闭论文预览").click()
            elif close == "Escape":
                page.keyboard.press("Escape")
            else:
                page.mouse.click(2, 2)
            expect(reader).to_be_hidden()
            expect(button).to_be_focused()
            check_dates(page, snapshot, latest["date"])
            button.press("Space")
            expect(reader.locator("details[open] > div > div")).to_have_text("Updated")
            if close == "backdrop":
                # Reopen before the native close event for the old preview is delivered.
                next_index = 1 if len(latest["papers"]) > 1 else 0
                page.locator(entry_selector).nth(next_index).evaluate("""next => {
                    document.querySelector('#paper-library-preview').click()
                    next.click()
                }""")
                wait_for_paint(page)
                expect(reader).to_be_visible()
                expect(reader.locator("#library-paper-title")).to_have_text(latest["papers"][next_index]["title"])
        else:
            expect(page.locator(issue + " details")).to_have_count(0)
            expect(page.locator(entry_selector)).to_have_count(1)
            button.tap()
            expect(reader.locator("details[open] summary")).to_have_text(next_day)
            expect(reader.get_by_role("link", name="阅读原文")).to_have_count(0)
            check_rich_text(page, reader)
            page.touchscreen.tap(2, 2)
            expect(reader).to_be_hidden()
        context.close()
        print(f"PASS delayed archive / {close or 'catalogue'}: issue selection, preview and updates", flush=True)

    context, page, reader = visit(browser, 390, intercept=lambda r: r.fulfill(status=503, body="Unavailable"))
    status = page.locator('[aria-label="论文目录"] [role="status"]')
    expect(status).to_contain_text("往期周报暂不可用")
    check_dates(page, reports[:1], latest["date"])
    page.locator(entry_selector).first.tap()
    expect(reader.locator("#library-paper-title")).to_have_text(latest["papers"][0]["title"])
    page.touchscreen.tap(2, 2)
    expect(reader).to_be_hidden()
    page.route("**/api/papers", lambda r: r.fulfill(json={"reports": snapshot}))
    page.reload(wait_until="domcontentloaded")
    check_dates(page, snapshot, next_day)
    expect(status).to_have_count(0)
    context.close()
    print("PASS failed archive: latest readable, status shown and reload recovers", flush=True)

    context, page, _ = visit(browser, 390, intercept=lambda r: r.fulfill(status=503))
    search = page.get_by_role("searchbox", name="搜索论文")
    search.fill("retry test")
    retry = page.get_by_role("button", name="重试加载周报")
    expect(retry).to_be_visible()
    recovered = dict(next_issue, papers=[dict(next_issue["papers"][0], title="Retry test")])
    pending = []
    page.route("**/api/papers", pending.append)
    with page.expect_request("**/api/papers"):
        retry.tap()
    expect(search).to_be_focused()
    search.press("Enter")
    search.dispatch_event("compositionstart")
    pending.pop().fulfill(json={"reports": [recovered, *reports]})
    expect(page.locator(entry_selector)).to_have_count(1)
    expect(page.locator(entry_selector)).to_contain_text("Retry test")
    expect(search).to_be_focused()
    search.dispatch_event("compositionend")
    expect(search).to_have_value("retry test")
    expect(retry).to_have_count(0)
    context.close()
    print("PASS failed archive: in-page retry preserves the search", flush=True)


def check_rich_text(page, reader):
    prose = reader.locator("details[open] > div > div")
    # Synthetic DOM additions stress CSS only; no report/parser/source file is edited.
    formula = r"\sum_{i=1}^{N}\frac{\rho_i(V)+\varepsilon_i(\Sigma)}{1+\dim H_i(X)}"
    math_html = subprocess.check_output([
        "node", "-e", "process.stdout.write(require('katex').renderToString(process.argv[1], {displayMode:true,throwOnError:true}))",
        " + ".join([formula] * 8),
    ], cwd=root, encoding="utf-8")
    inline_html = subprocess.check_output([
        "node", "-e", "process.stdout.write(require('katex').renderToString(process.argv[1]))",
        r"\frac{" + "abcdefghij" * 10 + "}{2}",
    ], cwd=root, encoding="utf-8")
    prose.evaluate("""(el, math) => {
        el.insertAdjacentHTML('afterbegin', math);
        el.insertAdjacentHTML('beforeend', '<h2>Level two</h2><h3>Level three</h3><h4>Level four</h4>' +
            '<pre><code>' + 'wide_code_'.repeat(100) + '</code></pre>' +
            '<table><tr>' + '<td>Cell</td>'.repeat(12) + '</tr></table>' +
            '<p><a href="https://example.com/">https://example.com/' + 'longurl'.repeat(100) + '</a></p>');
    }""", math_html + '<p data-inline>' + inline_html + '</p>')
    for selector in [".katex-display", "[data-inline] .katex", "pre", "table"]:
        scroller = prose.locator(selector).first
        assert scroller.evaluate("el => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX === 'auto'"), selector
        assert scroller.evaluate("el => { el.scrollLeft = 500; return el.scrollLeft > 0; }"), selector
        scroller.evaluate("el => { el.tabIndex = 0; el.scrollLeft = 0 }")
        title = reader.locator("#library-paper-title").inner_text()
        scroller.press("ArrowRight")
        page.wait_for_function("el => el.scrollLeft > 0", arg=scroller.element_handle(), timeout=2000)
        expect(reader.locator("#library-paper-title")).to_have_text(title)
    fits(page, reader.locator("article"))
    sizes = prose.evaluate("el => ['h2','h3','h4'].map(s => parseFloat(getComputedStyle(el.querySelector(s)).fontSize))")
    assert sizes[0] > sizes[1] > sizes[2], sizes
    print("PASS 320px: wide formula/code/table local scroll, heading hierarchy", flush=True)


def capture(browser):
    output.mkdir(parents=True, exist_ok=True)
    for label, width in [("desktop", 1440), ("mobile", 390)]:
        for motion in motions:
            context, page, reader = visit(browser, width, motion)
            prefix = f"{label}-{motion}"
            page.screenshot(path=str(output / f"{prefix}-catalogue.jpg"), quality=85)
            summary = page.locator(issue + " summary")
            if summary.count():
                summary.click()
            page.screenshot(path=str(output / f"{prefix}-overview.jpg"), quality=85)
            if summary.count():
                summary.click()
            page.locator(entry_selector).first.click()
            reader.wait_for(state="visible")
            page.screenshot(path=str(output / f"{prefix}-reader.jpg"), quality=85)
            context.close()
            print(f"Captured {args.stage}/{prefix}: catalogue, overview, reader", flush=True)


def compare():
    from PIL import Image, ImageDraw, ImageFont

    destination = root / "docs/images/paper-monitor"
    destination.mkdir(parents=True, exist_ok=True)
    font = ImageFont.load_default(size=18)
    for label, width, height in [("desktop", 720, 450), ("mobile", 390, 844)]:
        gap, caption = 16, 36
        sheet = Image.new("RGB", (width * 2 + gap * 3, (height + caption + gap) * 6 + gap), "#e8e7e3")
        draw = ImageDraw.Draw(sheet)
        for row, (motion, scene) in enumerate((t, s) for t in motions for s in ["catalogue", "overview", "reader"]):
            for column, stage in enumerate(["before", "after"]):
                x, y = gap + column * (width + gap), gap + row * (height + caption + gap)
                draw.text((x, y + 5), f"{stage.upper()} / {motion.upper()} / {scene.upper()}", font=font, fill="#252936")
                source = root / ".sync/tmp-paper-monitor" / stage / f"{label}-{motion}-{scene}.jpg"
                with Image.open(source) as screenshot:
                    sheet.paste(screenshot.resize((width, height), Image.Resampling.LANCZOS), (x, y + caption))
        sheet.save(destination / f"{label}-comparison.jpg", quality=85, optimize=True)
        print(f"Review sheet: docs/images/paper-monitor/{label}-comparison.jpg", flush=True)


if args.compare:
    compare()
else:
    reports = local_reports()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=args.browser)
        if not args.check_only and not args.check_updates:
            capture(browser)
        if args.check_updates:
            check_updates(browser)
        elif args.check_only or args.stage == "after":
            check_layout(browser)
            check_search(browser)
            check_graph(browser)
            check_updates(browser)
        browser.close()
    assert not observed_errors, observed_errors
