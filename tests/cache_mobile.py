"""Simule une mise à jour après stockage d'une ancienne version de l'app."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from subprocess import run
from threading import Thread
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
run(['node','workers/plus/prepare-migration-preview.mjs','--production'],cwd=root,check=True)
site = root / 'workers/plus/.account-production-assets'

class App(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(site),**kwargs)
    def log_message(self,*args):
        pass
    def do_GET(self):
        if self.path == '/seed':
            self.send_response(200)
            self.send_header('Content-Type','text/html')
            self.end_headers()
            self.wfile.write(b'<script src="/france/plus.js"></script>')
        elif self.path == '/france/plus.js':
            self.send_response(200)
            self.send_header('Cache-Control','max-age=600')
            self.send_header('Content-Type','application/javascript')
            self.end_headers()
            self.wfile.write(b'window.oldCredits=true;')
        else:
            super().do_GET()

with ThreadingHTTPServer(('127.0.0.1',0),App) as server, sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}'
    browser = pw.chromium.launch(executable_path=which('chromium'),args=['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    context = browser.new_context(**pw.devices['Pixel 7'])
    page = context.new_page()
    page.goto(url+'/seed')
    assert page.evaluate('window.oldCredits')
    page.evaluate("""async () => {
      localStorage.setItem('testPreference','saved');
      const old = await caches.open('carburant-radar-v3.0.0');
      await old.put('/france/',new Response('old app'));
      await navigator.serviceWorker.register('/service-worker.js');
      await navigator.serviceWorker.ready;
    }""")
    page.wait_for_function('!!navigator.serviceWorker.controller')
    for offline in (False,True,False):
        context.set_offline(offline)
        page.goto(url+'/france/')
        page.wait_for_function('!!window.crPlusAccess',timeout=5000)
        assert page.evaluate('window.CR_FREE_ACCESS && !window.oldCredits')
        assert page.evaluate("localStorage.testPreference==='saved'")
        assert not page.locator('#crHeaderCredits:visible,#crRadarCost:visible,#crRadarNote:visible').count()
        print('offline',offline,'OK')
    browser.close()
    server.shutdown()
