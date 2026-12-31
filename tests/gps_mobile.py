"""Recentrage mobile avec positions synthétiques, sans accès réseau."""
from pathlib import Path
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]

def local(route):
    url = urlparse(route.request.url)
    path = root / url.path.lstrip('/')
    if url.hostname == 'example.test' and path.is_file():
        return route.fulfill(path=path)
    route.abort()

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    for country in ('france','espagne','italie'):
        page = browser.new_page(**pw.devices['Pixel 7'])
        page.route('**/*',local)
        page.goto(f'https://example.test/{country}/index.html')
        page.evaluate("""async () => {
          const check = (v,m) => {if (!v) throw Error(m)};
          const btn = document.querySelector('.cr-map-center');
          let cleared=0, center, radius, label, emit, fail;
          Object.defineProperty(navigator,'geolocation',{value:{
            watchPosition(ok,err,opts) {
              check(opts.maximumAge===0 && opts.enableHighAccuracy,'options');
              emit=(latitude,accuracy,age=0)=>ok({coords:{latitude,longitude:2,accuracy},timestamp:Date.now()-age});
              fail=err;return 0;
            },
            clearWatch(){cleared++}
          }});
          window.map={getZoom:()=>15,setView:p=>center=p};
          window.L={divIcon:()=>({}),circle:(p,o)=>({addTo(){radius=o.radius;return this},remove(){}}),
            marker:(p,o)=>({addTo(){return this},bindPopup(t){label=t;return this},remove(){}})};
          window.pageActuelle=()=>'map';
          window.load=()=>{};
          window.la=44;window.lo=1;
          addUserMarker();
          check(!label,'manual');
          const request=crMapRecenter();
          emit(45,5,120000);emit(46,800);emit(47,12);
          await request;
          check(center[0]===47 && radius===12 && cleared===1 && !btn.disabled,'fresh fix');
          window.la=42;window.lo=3;
          addUserMarker();
          check(label.includes('12 m'),'GPS preserved');
          const second=crMapRecenter();
          emit(48,120);emit(49,700);fail({code:3});
          await second;
          check(center[0]===48 && radius===120 && cleared===2,'best approximate fix');
          const denied=crMapRecenter();
          fail({code:1});await denied;
          check(cleared===3 && !btn.disabled && center[0]===48,'permission denied');
        }""")
        print(country,'OK')
        page.close()
    browser.close()
