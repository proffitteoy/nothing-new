"""Opt-in 40-second production scroll profile; writes only local evidence."""
import argparse
import json
import re
from pathlib import Path
from time import perf_counter
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--label', default='current')
parser.add_argument('--url', default='http://127.0.0.1:3191')
parser.add_argument('--valley-only', action='store_true', help='Profile only the fully entered river, excluding the longer lake approach')
parser.add_argument('--no-gpu-timers', action='store_true', help='Measure frame cadence without synchronous GPU-query diagnostics')
parser.add_argument('--no-snapshots', action='store_true', help='Exclude screenshot readback and encoding from the timing run')
args = parser.parse_args()
output = Path('.sync/tmp-home-river-profile') / args.label
output.mkdir(parents=True, exist_ok=True)
init = r'''(() => {
  const data = window.riverProfile = {frames:[],longTasks:[],gpu:[],programLinks:[]};
  new PerformanceObserver(list => data.longTasks.push(...list.getEntries().map(e=>({at:e.startTime,ms:e.duration})))).observe({type:'longtask',buffered:true});
  const original = HTMLCanvasElement.prototype.getContext;
  let gl, ext, active=null, queries=[];
  HTMLCanvasElement.prototype.getContext = function(...args) {
    const result=original.apply(this,args);
    if(result && args[0]==='webgl2' && this.hasAttribute('data-world-canvas') && !gl) {
      gl=result;ext=window.profileGpuTimers===false?null:gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const debug=gl.getExtension('WEBGL_debug_renderer_info');
      data.renderer=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
      const link=gl.linkProgram.bind(gl);
      gl.linkProgram=(...params)=>{data.programLinks.push(performance.now());return link(...params);};
      for(const name of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']) {
        const draw=gl[name].bind(gl);
        gl[name]=(...params)=>{
          if(active) {
            active.calls++;
            const count=name.includes('Elements')?params[1]:params[2];
            const instances=name.endsWith('Instanced')?params[name.includes('Elements')?4:3]:1;
            active.triangles+=count*instances/3;
            if(ext && active.query===undefined && data.frames.length%8===0){
              active.query=gl.createQuery();gl.beginQuery(ext.TIME_ELAPSED_EXT,active.query);
            }
          }
          return draw(...params);
        };
      }
    }
    return result;
  };
  const raf=requestAnimationFrame;
  window.requestAnimationFrame=callback=>raf(now=>{
    const frame={at:now,calls:0,triangles:0};const started=performance.now();active=frame;
    try {callback(now);} finally {
      active=null;
      if(frame.query){gl.endQuery(ext.TIME_ELAPSED_EXT);queries.push({query:frame.query,at:now});delete frame.query;}
      if(frame.calls) {
        frame.cpuMs=performance.now()-started;
        const c=document.querySelector('[data-world-canvas]');
        Object.assign(frame,{progress:Number(document.querySelector('#app-scroll-root')?.dataset.homeProjectProgress),reveal:Number(c?.dataset.riverReveal),scale:c?.dataset.renderScale});
        data.frames.push(frame);
      }
      if(gl && ext) queries=queries.filter(p=>{
        if(!gl.getQueryParameter(p.query,gl.QUERY_RESULT_AVAILABLE))return true;
        if(!gl.getParameter(ext.GPU_DISJOINT_EXT))data.gpu.push({at:p.at,ms:gl.getQueryParameter(p.query,gl.QUERY_RESULT)/1e6});
        gl.deleteQuery(p.query);return false;
      });
    }
  });
})()'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='C:/Program Files/Google/Chrome/Application/chrome.exe',headless=True)
    context=browser.new_context(viewport={'width':1440,'height':900},device_scale_factor=1,reduced_motion='no-preference')
    context.add_init_script(('window.profileGpuTimers=false;' if args.no_gpu_timers else '')+init)
    context.route('**/api/music**',lambda r:r.fulfill(json=[]))
    context.route('**/api/papers**',lambda r:r.fulfill(json={'reports':[],'latest':None,'issues':[]}))
    context.route(re.compile(r'.*/(?:anime/latest\.json|api/anime)$'),lambda r:r.fulfill(status=503,json={}))
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:errors.append(m.text) if m.type=='error' and re.search(r'WebGL|Shader Error|VALIDATE_STATUS|GL_INVALID',m.text,re.I) else None)
    page.goto(args.url,wait_until='networkidle')
    page.locator('[data-enter-scene]').click()
    page.wait_for_selector('[data-world-canvas][data-home-artwork=ready]',state='attached',timeout=60000)
    page.wait_for_function("document.documentElement.dataset.startupPhase==='ready'")
    page.locator('#app-scroll-root').dispatch_event('home-river-request')
    page.wait_for_selector('[data-world-canvas][data-river-state=ready]',state='attached',timeout=60000)
    page.mouse.move(720,450)
    page.wait_for_timeout(1000)
    if args.valley_only:
        page.locator('#app-scroll-root').evaluate('e=>e.scrollTop=(2+(e.scrollHeight/e.clientHeight-3)*.83)*e.clientHeight')
        page.wait_for_function("document.querySelector('[data-world-canvas]').dataset.riverReveal==='1.000000'")
        page.wait_for_timeout(1000)
    started=perf_counter()
    begin=page.evaluate('performance.now()')
    shots=set()
    while True:
        elapsed=perf_counter()-started
        progress=min(1,elapsed/20) if elapsed<=20 else max(0,2-elapsed/20)
        if args.valley_only: progress=.83+.17*progress
        delta=page.locator('#app-scroll-root').evaluate('(e,p)=>(2+(e.scrollHeight/e.clientHeight-3)*p)*e.clientHeight-e.scrollTop',progress)
        page.mouse.wheel(0,delta)
        if elapsed<=20 and not args.no_snapshots:
            for target in ([.83,.88,.93,1] if args.valley_only else [0,.2,.3,.4,.5,.6,.75,1]):
                if progress>=target and target not in shots:
                    page.screenshot(path=str(output/(str(target)+'.png')))
                    shots.add(target)
        if elapsed>=40:break
        page.wait_for_timeout(35)
    page.wait_for_timeout(1000)
    data=page.evaluate('window.riverProfile')
    data.update({'begin':begin,'browser':browser.version,'errors':errors,'valleyOnly':args.valley_only,'gpuTimers':not args.no_gpu_timers,'snapshots':not args.no_snapshots})
    (output/'raw.json').write_text(json.dumps(data),encoding='utf-8')
    frames=[f for f in data['frames'] if f['at']>=begin and f.get('progress',0)>.23]
    gaps=[b['at']-a['at'] for a,b in zip(frames,frames[1:])]
    def pct(values,p):return sorted(values)[min(len(values)-1,int(len(values)*p))] if values else None
    report={'samples':len(frames),'fps':round(1000*len(gaps)/sum(gaps),2),'frameMsP50':pct(gaps,.5),'frameMsP95':pct(gaps,.95),
      'cpuMsP95':pct([f['cpuMs'] for f in frames],.95),'drawCallsP50':pct([f['calls'] for f in frames],.5),
      'trianglesP50':pct([f['triangles'] for f in frames],.5),'gpuMsP95':pct([f['ms'] for f in data['gpu'] if f['at']>=begin],.95),
      'longFramesOver100ms':sum(g>100 for g in gaps),'maxFrameMs':max(gaps),'programLinksDuringMotion':sum(at>=begin for at in data['programLinks']),
      'renderer':data.get('renderer'),'errors':errors,'valleyOnly':args.valley_only,'gpuTimers':not args.no_gpu_timers,'snapshots':not args.no_snapshots}
    (output/'report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    print(json.dumps(report),flush=True)
    context.close();browser.close()
    assert not errors, errors
