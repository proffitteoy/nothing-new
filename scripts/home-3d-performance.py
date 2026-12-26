"""Measure the production UnifiedScene, without replacing its 3D assets.

Requires Python Playwright and an installed Chrome. Build/start each revision
separately, then pass --before-url and --url for alternating paired runs.
Only /api/music is a local empty fixture; model, textures and shaders stay real.
GPU profiling belongs in a separate run: this benchmark does not wrap WebGL.
"""

import argparse
import json
import math
import statistics
import time
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:3164")
    parser.add_argument("--before-url")
    parser.add_argument("--output", type=Path, default=Path(".audit/home-3d-performance"))
    parser.add_argument("--browser", default="C:/Program Files/Google/Chrome/Application/chrome.exe")
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--seconds", type=float, default=3)
    parser.add_argument("--cpu", type=float, default=1)
    parser.add_argument("--dpr", type=float, default=1)
    parser.add_argument("--width", type=int, default=1440)
    parser.add_argument("--height", type=int, default=900)
    args = parser.parse_args()
    if args.runs < 1 or args.seconds < 1 or args.cpu < 1 or args.dpr <= 0:
        parser.error("runs, seconds and CPU rate must be at least 1; DPR must be positive")
    args.output.mkdir(parents=True, exist_ok=True)
    report = {"configuration": {**vars(args), "output": str(args.output)}, "samples": [], "errors": []}
    sources = [("before", args.before_url), ("after", args.url)] if args.before_url else [("current", args.url)]

    def metrics(cdp):
        return {item["name"]: item["value"] for item in cdp.send("Performance.getMetrics")["metrics"]}

    def pause(page, hidden):
        # Synthetic application visibility, not a physical OS minimization test.
        # The other revision must stop drawing while its partner is measured.
        page.evaluate("""hidden => {
            Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
            Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
            document.dispatchEvent(new Event('visibilitychange'));
        }""", hidden)

    def save():
        (args.output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, executable_path=args.browser, args=["--mute-audio"])
        report["browser"] = browser.version
        sessions = []
        try:
            for name, url in sources:
                context = browser.new_context(viewport={"width": args.width, "height": args.height}, device_scale_factor=args.dpr)
                context.route("**/api/music?*", lambda route: route.fulfill(json=[]))
                page = context.new_page()
                page.on("pageerror", lambda error, name=name: report["errors"].append({"revision": name, "error": str(error)}))
                def shader_error(message, revision=name):
                    if message.type == "error" and any(marker in message.text for marker in ["THREE.WebGLProgram", "VALIDATE_STATUS", "GL_INVALID", "Error compiling"]):
                        report["errors"].append({"revision": revision, "shaderError": message.text})
                page.on("console", shader_error)
                cdp = context.new_cdp_session(page)
                cdp.send("Performance.enable")
                cdp.send("Emulation.setCPUThrottlingRate", {"rate": args.cpu})
                page.goto(url, wait_until="domcontentloaded", timeout=60000)
                page.wait_for_function("document.documentElement.dataset.startupPhase==='ready'", timeout=30000)
                if page.locator("[data-enter-scene]").count():
                    page.locator("[data-enter-scene]").click()
                    page.wait_for_selector("[data-world-canvas][data-home-artwork=ready]", state="attached", timeout=60000)
                    page.locator("#app-scroll-root").dispatch_event("home-river-request")
                page.wait_for_function("document.querySelector('[data-world-canvas]')?.dataset.riverState==='ready'", timeout=60000)
                assert page.locator("[data-world-canvas]").count() == 1
                manifest = context.request.get(url.rstrip("/") + "/home-river/manifest.json")
                assert manifest.ok
                sessions.append({"name": name, "page": page, "context": context, "cdp": cdp, "manifest": manifest.json()})
                pause(page, True)
            if len(sessions) == 2:
                assert sessions[0]["manifest"] == sessions[1]["manifest"], "3D asset revisions differ"
            report["assets"] = sessions[0]["manifest"]
            for phase, progress in [("window", 0), ("pointer", 0), ("room", -1), ("valley", 0.9), ("headwaters", 1)]:
                for session in sessions:
                    page = session["page"]
                    pause(page, False)
                    page.evaluate("""p=>{const root=document.getElementById('app-scroll-root');
                        root.scrollTop=(2+(p<0?2:root.scrollHeight/root.clientHeight-3)*p)*root.clientHeight;root.dispatchEvent(new Event('scroll'))}
                    """, progress)
                    page.wait_for_function("p=>Math.abs(Number(document.getElementById('app-scroll-root').dataset.homeProjectProgress)-p)<.00002", arg=progress, timeout=30000)
                    if progress > 0.8:
                        page.wait_for_function("Number(document.querySelector('[data-world-canvas]').dataset.riverReveal)===1")
                    page.wait_for_timeout(1500)
                    pause(page, True)
                for run in range(args.runs):
                    order = sessions if run % 2 == 0 else list(reversed(sessions))
                    for session in order:
                        page, cdp = session["page"], session["cdp"]
                        pause(page, False)
                        page.wait_for_timeout(250)
                        # Some frames reuse a reflection. Count all submissions rather than
                        # extrapolating from whichever frame happens to end the sample.
                        page.evaluate("""()=>{const canvas=document.querySelector('[data-world-canvas]');
                            const state=window.__frameSample={start:performance.now(),first:Number(canvas.dataset.renderFrames),last:performance.now(),gaps:[],triangles:0,calls:0};
                            state.observer=new MutationObserver(()=>{
                                const now=performance.now();state.gaps.push(now-state.last);state.last=now;
                                state.triangles+=Number(canvas.dataset.triangles);
                                state.calls+=Number(canvas.dataset.drawCalls);
                            });
                            state.observer.observe(canvas,{attributes:true,attributeFilter:['data-render-frames']});}
                        """)
                        before = metrics(cdp)
                        started = time.monotonic()
                        while time.monotonic() - started < args.seconds:
                            if phase == "pointer":
                                t = time.monotonic() - started
                                page.mouse.move(args.width * 0.5 + args.width * 0.125 * math.sin(t * 2), args.height * 0.4 + args.height * 0.1 * math.cos(t * 2))
                            page.wait_for_timeout(16 if phase == "pointer" else 100)
                        after = metrics(cdp)
                        sample = page.evaluate("""()=>{const s=window.__frameSample,canvas=document.querySelector('[data-world-canvas]');s.observer.disconnect();
                            const seconds=(performance.now()-s.start)/1000,frames=Number(canvas.dataset.renderFrames)-s.first;s.gaps.sort((a,b)=>a-b);
                            return {seconds,frames,fps:frames/seconds,frameP95Ms:s.gaps[Math.floor(s.gaps.length*.95)]??null,
                                trianglesPerSecond:s.triangles/seconds,drawCallsPerSecond:s.calls/seconds,state:{...canvas.dataset}};}
                        """)
                        assert sample["frames"] > 0, "the real renderer did not draw"
                        assert sample["state"]["riverState"] == "ready"
                        sample.update({"revision": session["name"], "phase": phase, "run": run + 1,
                                       "taskMs": (after["TaskDuration"] - before["TaskDuration"]) * 1000,
                                       "scriptMs": (after["ScriptDuration"] - before["ScriptDuration"]) * 1000})
                        report["samples"].append(sample)
                        pause(page, True)
                        print(json.dumps({k: sample[k] for k in ["revision", "phase", "run", "fps", "frameP95Ms", "trianglesPerSecond", "drawCallsPerSecond"]}), flush=True)
                        save()
                for session in sessions:
                    page = session["page"]
                    pause(page, False)
                    page.screenshot(path=str(args.output / f"{session['name']}-{phase}.png"))
                    pause(page, True)
            report["summary"] = []
            for name, _ in sources:
                for phase in ["window", "pointer", "room", "valley", "headwaters"]:
                    samples = [s for s in report["samples"] if s["revision"] == name and s["phase"] == phase]
                    values = [s["fps"] for s in samples]
                    report["summary"].append({"revision": name, "phase": phase, "runs": len(values),
                                              "medianTrianglesPerSecond": statistics.median(s["trianglesPerSecond"] for s in samples),
                                              "medianDrawCallsPerSecond": statistics.median(s["drawCallsPerSecond"] for s in samples),
                                              "medianFps": statistics.median(values), "minFps": min(values), "maxFps": max(values)})
            assert not report["errors"], report["errors"]
            save()
        except Exception as error:
            report["failure"] = str(error)
            raise
        finally:
            for session in sessions:
                session["context"].close()
            browser.close()
            save()


if __name__ == "__main__":
    main()
