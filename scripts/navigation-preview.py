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


def check_search(browser):
    context = browser.new_context(viewport={"width": 1280, "height": 800}, reduced_motion="reduce")
    page = test_page(context)
    page.route("**/__anime.json", lambda r: r.fulfill(json={
        "version": 1, "username": "test", "items": [
            {"id": i, "status": "watched", "name": "Example", "cover": None} for i in (42, 420)
        ],
    }))
    visit(page, "/friends")
    page.route("**/api/search-index", lambda r: r.fulfill(status=503), times=1)
    page.keyboard.press("Control+k")
    dialog = page.get_by_role("dialog", name="站内搜索")
    search = dialog.get_by_role("searchbox")
    for query in ["#42", "https://bgm.tv/subject/42?from=search"]:
        search.fill(query)
        expect(dialog.locator('ol a[href^="/anime#subject="]')).to_have_attribute("href", "/anime#subject=42")
    with page.expect_response("**/api/search-index") as response:
        dialog.get_by_role("button", name="重新加载栏目索引").click()
    papers = [row for row in response.value.json() if row["label"] == "论文"]
    assert all(ref.startswith(("doi:", "arxiv:")) for row in papers for ref in row["refs"])
    paper, ref = next((row, ref) for row in papers for ref in row["refs"] if ref.startswith("arxiv:"))
    for query in [ref[6:] + "v2", "arXiv: " + ref[6:], "https://arxiv.org/pdf/" + ref[6:] + "v3.pdf"]:
        search.fill(query)
        expect(dialog.locator('ol a[href^="/papers#paper="]')).to_have_attribute("href", paper["href"])
    dialog.get_by_role("button", name="关闭站内搜索").click()
    expect(dialog).not_to_be_visible()
    field = page.get_by_role("searchbox", name="搜索友链")
    field.fill("___no_match___")
    page.get_by_role("link", name="交换友链", exact=True).click()
    expect(page.locator("#friend-application")).to_be_in_viewport()
    expect(field).to_have_value("___no_match___")
    for name in ["失去理想的獾", "Halfcity"]:
        field.fill("___no_match___")
        expect(page.locator("li[id^='friend-']")).to_have_count(0)
        page.keyboard.press("Control+k")
        search.fill(name)
        dialog.locator('ol a[href^="/friends#friend-"]').click()
        row = page.locator('li[aria-current="location"]')
        expect(row).to_contain_text(name)
        expect(row).to_be_in_viewport()
    context.close()
    print("PASS search: partial failure, retry, exact paper/anime identifiers and encoded friend links", flush=True)


def check_navigation(browser):
    check_search(browser)
    context = browser.new_context(viewport={"width": 1440, "height": 900})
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
    brand.focus()
    page.keyboard.press("Tab")
    assert nav.get_by_role("link", name="项目", exact=True).evaluate("a => a === document.activeElement")
    page.keyboard.press("Enter")
    page.wait_for_url("**/projects")
    brand.click()
    page.wait_for_url(args.url + "/")
    expect(page.locator("[data-home-rail] a[data-edge-trigger]")).to_have_count(len(names))
    context.close()
    print("PASS desktop: bounds, current section, keyboard links and return to window", flush=True)

    # Use a chapter with enough preceding math for typography changes to affect scroll position.
    context = browser.new_context(viewport={"width": 1200, "height": 800}, reduced_motion="reduce")
    page = test_page(context)
    visit(page, "/blog/math/Fubini-Tonelli定理")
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

    for width, reduced in [(320, "reduce"), (390, "no-preference"), (390, "reduce")]:
        context = browser.new_context(viewport={"width": width, "height": 844}, has_touch=True,
                                      user_agent=p.devices["iPhone 13"]["user_agent"],
                                      is_mobile=True, reduced_motion=reduced)
        page = test_page(context)
        expect(page.get_by_title("进入笔记", exact=True)).to_have_attribute("href", hrefs[3])
        finder = page.get_by_role("button", name="站内搜索", exact=True)
        back = page.get_by_role("button", name="返回上一页", exact=True).bounding_box()
        assert back["x"] + back["width"] <= finder.bounding_box()["x"]
        finder.tap()
        search_dialog = page.get_by_role("dialog", name="站内搜索")
        expect(search_dialog.get_by_role("searchbox")).to_be_focused()
        expect(search_dialog.get_by_role("link", name="项目", exact=True)).to_have_count(0)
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
        page.set_viewport_size({"width": 1280, "height": 900})
        dialog.wait_for(state="hidden")
        assert page.evaluate("document.body.style.overflow") != "hidden"
        context.close()
        print(f"PASS mobile {width}/{reduced}: bounds, focus, close, touch drag/rotate, six links, back, resize", flush=True)
    assert not errors, errors


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=args.browser)
    if args.check_only:
        check_navigation(browser)
    for label, width, height in ([] if args.check_only else [("desktop", 1440, 900), ("mobile", 390, 844)]):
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
