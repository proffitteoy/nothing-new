"""Optional real-browser checks; writes only the requested evidence directory."""
import argparse
import json
from pathlib import Path
from time import perf_counter

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description="Check the running isolated lake preview with headless Chrome.")
    parser.add_argument("--url", default="http://127.0.0.1:3187")
    parser.add_argument("--output", default=".sync/tmp-home-lake-webgpu-evidence")
    parser.add_argument("--browser", default="C:/Program Files/Google/Chrome/Application/chrome.exe")
    parser.add_argument("--export-assets", action="store_true", help="Export the reviewed scene as a local authoring GLB instead of running checks")
    args = parser.parse_args()
    output = Path(args.output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    report = {"url": args.url, "cases": [], "failures": [], "scope": "Headless desktop Chrome. Not Safari, phone, OS minimization, power measurement or production integration."}

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.browser, headless=True)
        report["browser"] = browser.version
        if args.export_assets:
            page = browser.new_page()
            page.on("pageerror", lambda error: print(str(error), flush=True))
            with page.expect_download(timeout=120000) as pending:
                page.goto(args.url + "?export=river", wait_until="networkidle")
            pending.value.save_as(str(output / "river.raw.glb"))
            browser.close()
            print(str(output / "river.raw.glb"), flush=True)
            return

        def run(name, check, *, reduced=False, query="", init=None, broken_image=False, video=False):
            context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1,
                                          reduced_motion="reduce" if reduced else "no-preference",
                                          **({"record_video_dir": str(output / "videos"), "record_video_size": {"width": 1440, "height": 900}} if video else {}))
            if init:
                context.add_init_script(init)
            if broken_image:
                context.route(broken_image if isinstance(broken_image, str) else "**/lake-periphery-v1.webp", lambda route: route.abort())
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
            case = {"name": name}
            started = perf_counter()
            try:
                page.goto(args.url + query, wait_until="networkidle")
                page.wait_for_function("document.querySelector('main').dataset.state !== 'loading'", timeout=60000)
                case["ready_seconds"] = round(perf_counter() - started, 3)
                check(page, case)
                case["diagnostics"] = page.locator("main").evaluate("el => ({...el.dataset})")
                if not broken_image and name not in ["no-graphics", "device-loss"]:
                    assert not errors, errors
                case["status"] = "passed"
            except Exception as error:
                case["status"] = "failed"
                case["error"] = str(error)
                report["failures"].append(name)
                page.screenshot(path=str(output / (name + "-failed.png")))
            finally:
                case["console_errors"] = errors
                recording = page.video
                context.close()
                if recording:
                    recording.save_as(str(output / (name + ".webm")))
                    recording.delete()
                report["cases"].append(case)
                (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
                print(json.dumps({"case": name, "status": case["status"], "error": case.get("error")}, ensure_ascii=False), flush=True)

        def ready(page):
            assert page.locator("main").get_attribute("data-ready") == "true"
            page.wait_for_function("Number(document.querySelector('main').dataset.frames)>0")

        def position(page, name, value):
            page.get_by_role("button", name=name, exact=True).click()
            page.wait_for_function("value => Math.abs(Number(document.querySelector('main').dataset.progress)-value)<(1/Math.max(1,document.documentElement.scrollHeight-innerHeight)+.00001)", arg=value)

        def native(page, case):
            ready(page)
            assert page.locator("main").get_attribute("data-backend") == "webgpu", "A WebGL fallback is not a native WebGPU pass"
            case["adapter"] = json.loads(page.locator("main").get_attribute("data-adapter") or "{}")
            page.screenshot(path=str(output / "window.png"))
            # Browser-native wheel input traverses the aperture and keeps one canvas.
            page.mouse.move(700, 450)
            page.mouse.wheel(0, 4500)
            page.wait_for_function("Number(document.querySelector('main').dataset.progress)>.36")
            position(page, "近岸", 5/14)
            page.screenshot(path=str(output / "shore.png"))
            case["locations"] = []
            object_count = page.locator('main').get_attribute('data-scene-objects')
            resources = page.locator('main').get_attribute('data-live-resources')
            for name, value, filename in [('林谷', 9/14, 'forest-valley'), ('峡口', 11/14, 'gorge'), ('上游', 1, 'headwaters')]:
                position(page, name, value)
                page.screenshot(path=str(output / (filename + '.png')))
                state = page.locator('main').evaluate('el=>({...el.dataset})')
                case['locations'].append({'name':name,'camera':state['camera'],'orientation':state['orientation'],'region':state['region']})
                assert state['sceneObjects'] == object_count and state['liveResources'] == resources
            morphology=page.locator('main').evaluate('el=>({...el.dataset})')
            assert morphology['terrainMethod'] == 'abyssal-surface-nets-density-field'
            assert int(morphology['densityVertices']) > 30000
            assert morphology['treeAtlas'] == 'model-derived-two-fixed-views'
            assert int(morphology['treeInstances']) >= 10000
            assert int(morphology['treeCountLeft']) >= 4500 and int(morphology['treeCountRight']) >= 4500
            assert float(morphology['firstTreeZ']) <= 20
            assert max(json.loads(morphology['riverWidths']).values()) < 50
            assert min(json.loads(morphology['bankRiseAt20'])) > 5
            assert float(morphology['riverSlope']) > 0
            assert float(page.locator('main').get_attribute('data-route-length')) > 1000
            assert float(page.locator('main').get_attribute('data-route-clearance')) > 2
            assert float(case['locations'][-1]['camera'].split(',')[2]) >= 999
            difference = ImageChops.difference(Image.open(output/'forest-valley.png').convert('RGB'), Image.open(output/'headwaters.png').convert('RGB')).crop((60,80,1380,780))
            case['distant_view_mean_pixel_difference'] = sum(ImageStat.Stat(difference).mean)/3
            assert case['distant_view_mean_pixel_difference'] > 5
            assert page.locator("canvas").count() == 1
            assert page.locator("audio").count() == 0
            # Count actual rendered frames, not requestAnimationFrame callbacks.
            case["performance"] = page.evaluate("""async () => {
                const stage=document.querySelector('main'), samples=[], began=performance.now();
                const first=Number(stage.dataset.frames); let last=first, before=began;
                await new Promise(resolve=>{function tick(now){
                    const frame=Number(stage.dataset.frames);
                    if(frame!==last){samples.push(now-before);before=now;last=frame}
                    if(now-began>=5000) resolve(); else requestAnimationFrame(tick)
                }requestAnimationFrame(tick)});
                samples.sort((a,b)=>a-b);
                return {renderedFrames:Number(stage.dataset.frames)-first,seconds:(performance.now()-began)/1000,
                    frameIntervalP50:samples[Math.floor(samples.length*.5)],frameIntervalP95:samples[Math.floor(samples.length*.95)],
                    buffer:stage.dataset.buffer,cpuSubmitMs:Number(stage.dataset.cpuSubmitMs)};
            }""")
            assert case['performance']['renderedFrames'] / case['performance']['seconds'] <= 46.5, 'Rendered frame rate exceeded the 45fps budget'
            position(page, "窗前", 0)
            page.get_by_role("button", name="往返预览", exact=True).click()
            tour_start = perf_counter()
            samples = []
            while page.locator('#tour').get_attribute('aria-pressed') == 'true':
                assert perf_counter()-tour_start < 70, 'Round trip did not finish'
                samples.append(float(page.locator('main').get_attribute('data-progress')))
                page.wait_for_timeout(500)
            assert max(samples) > .995
            page.wait_for_function("Number(document.querySelector('main').dataset.progress)<.00001")
            case["round_trip"] = "60 second real-time tour completed over a 1km route; no virtual time or accelerated clock"

        run("webgpu-round-trip", native, video=True)

        def frozen(page, case):
            ready(page)
            before = page.locator("main").get_attribute("data-frames")
            page.wait_for_timeout(350)
            assert page.locator("main").get_attribute("data-frames") == before
            assert float(page.locator("main").get_attribute("data-environment-time")) == 0
            page.screenshot(path=str(output / "frozen-start.png"))
            position(page, "上游", 1)
            position(page, "窗前", 0)
            page.screenshot(path=str(output / "frozen-return.png"))
            difference = ImageChops.difference(Image.open(output / "frozen-start.png").convert("RGB"), Image.open(output / "frozen-return.png").convert("RGB"))
            case["return_max_channel_difference"] = max(high for low, high in difference.getextrema())
            assert case["return_max_channel_difference"] == 0
            for width, height in [(3440, 1440), (1920, 1080), (1024, 768), (390, 844), (1440, 900)]:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(300)
                assert page.locator("main").get_attribute("data-buffer") == f"{width}x{height}"
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            # Genuine visibility transitions need an OS test. This is explicitly synthetic.
            page.emulate_media(reduced_motion="no-preference")
            page.wait_for_timeout(400)
            page.evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'))")
            hidden = page.locator("main").get_attribute("data-frames")
            page.wait_for_timeout(400)
            assert page.locator("main").get_attribute("data-frames") == hidden
            page.evaluate("delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_function("before => Number(document.querySelector('main').dataset.frames)>Number(before)", arg=hidden)
            assert page.locator("main").get_attribute("data-buffer") == "1440x900", "Idle/static time must not cause adaptive resolution to drop"
            case["visibility"] = "Synthetic visibilitychange: pause and resume passed"
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
            assert page.locator("main").get_attribute("data-state") == "disposed"
            assert page.locator("main").get_attribute("data-live-resources") == "0"
            assert page.locator("canvas").evaluate("el=>el.width===0 && el.height===0")

        run("reduced-resize-lifecycle", frozen, reduced=True)

        def comparison(page, case):
            ready(page)
            assert page.locator("main").get_attribute("data-backend") == "webgl"
            position(page, "上游", 1)
            page.screenshot(path=str(output / "webgl-headwaters.png"))
            case["label"] = page.locator(".status").inner_text()
            assert "对照" in case["label"]

        run("webgl-comparison", comparison, query="?backend=webgl", reduced=True)

        def fallback(page, case):
            ready(page)
            assert page.locator("main").get_attribute("data-backend") == "webgl"
            assert "回退" in page.locator(".status").inner_text()

        run("webgpu-unavailable", fallback, reduced=True,
            init="Object.defineProperty(navigator,'gpu',{configurable:true,value:undefined})")

        def failed(page, case):
            assert page.locator("main").get_attribute("data-state") == "error"
            assert page.locator(".error").is_visible()
            assert page.locator("main").get_attribute("data-live-resources") == "0"
            assert page.locator("canvas").evaluate("el=>el.width===0 && el.height===0")

        run("texture-failure", failed, broken_image=True)
        run("nature-model-failure", failed, broken_image="**/nature/fir_sapling_medium/model.bin")
        run("no-graphics", failed, init="""Object.defineProperty(navigator,'gpu',{configurable:true,value:undefined});
            const getContext=HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext=function(type,...args){return type.includes('webgl')?null:getContext.call(this,type,...args)}""")

        def device_lost(page, case):
            ready(page)
            page.evaluate("window.testGPUDevice.destroy()")
            page.wait_for_function("document.querySelector('main').dataset.state === 'error'")
            failed(page, case)

        run("device-loss", device_lost, init="""const request=GPUAdapter.prototype.requestDevice;
            GPUAdapter.prototype.requestDevice=async function(...args){const device=await request.apply(this,args);window.testGPUDevice=device;return device}""")
        browser.close()
    print(str(output / "report.json"), flush=True)
    if report["failures"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
