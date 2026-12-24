#!/usr/bin/env python3
"""La matriz de giro en WebKitGTK (el motor de Safari, versión de escritorio). No es un iPhone.

Uso: xvfb-run -a python3 tests/visual/giro-webkit.py URL CARPETA_CANCIONES SALIDA [ambiente...]
URL sirve web/; CARPETA_CANCIONES es la que deja giro-hojas.mjs (Roja.mp3, Verde.mp3, ...).
"""
import base64, json, os, sys, tempfile
os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE', '1')
os.environ.setdefault('WEBKIT_DISABLE_DMABUF_RENDERER', '1')
import gi
gi.require_version('Gtk', '3.0'); gi.require_version('Gdk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, Gdk, GLib, WebKit2

url, songs, out, *envs = sys.argv[1:]
envs = envs or ['cover_wall', 'liquid_crystal', 'obsidian', 'plasma', 'procedural_smoke', 'deep_space', 'chrome', 'sound_spectrum', 'editorial_minimal']
os.makedirs(out, exist_ok=True)
P, L = (390, 844), (844, 390)
geometry = open(os.path.join(os.path.dirname(__file__), '../e2e/giro.mjs')).read()
geometry = geometry[geometry.index('const GEOMETRY = ') + len('const GEOMETRY = '):geometry.index('\n};\n', geometry.index('const GEOMETRY = ')) + 2]

# Contexto persistente en un temporal: en el efímero WebKitGTK no puede guardar Blob/File
# en IndexedDB («Error preparing Blob/File data») y la importación muere sin canciones.
datos = tempfile.mkdtemp(prefix='giro-webkit-')
dm = WebKit2.WebsiteDataManager(base_data_directory=os.path.join(datos, 'data'), base_cache_directory=os.path.join(datos, 'cache'))
ctx = WebKit2.WebContext.new_with_website_data_manager(dm)
view = WebKit2.WebView(web_context=ctx)
s = view.get_settings()
s.set_enable_webgl(True); s.set_media_playback_requires_user_gesture(False); s.set_enable_write_console_messages_to_stdout(True)
s.set_hardware_acceleration_policy(WebKit2.HardwareAccelerationPolicy.ALWAYS)
win = Gtk.Window(); win.set_decorated(False); win.add(view); win.set_default_size(*P); win.show_all()
loop = GLib.MainLoop()

def wait(ms):
    GLib.timeout_add(ms, lambda: (loop.quit(), False)[1]); loop.run()
def js(body):
    """Ejecuta el cuerpo de una función async y devuelve su JSON."""
    box = {}
    def done(v, res):
        try: box['v'] = v.call_async_javascript_function_finish(res).to_string()
        except Exception as e: box['e'] = str(e)
        loop.quit()
    view.call_async_javascript_function('return JSON.stringify(await (async()=>{%s})() ?? null)' % body, -1, None, None, None, None, done)
    loop.run()
    if 'e' in box: raise RuntimeError(box['e'])
    return json.loads(box['v'])
def shot(name):
    # Captura de la ventana con Gdk: get_snapshot devuelve un cairo.Surface y sin el paquete
    # gi._gi_cairo la conversión truena dentro del callback y el bucle nunca sale.
    js("document.body.classList.add('solo')"); wait(60)
    w = win.get_window()
    pb = Gdk.pixbuf_get_from_window(w, 0, 0, w.get_width(), w.get_height())
    if pb: pb.savev(os.path.join(out, name + '.png'), 'png', [], [])
    js("document.body.classList.remove('solo')")
def turn(size):
    win.resize(*size); wait(50); js("window.dispatchEvent(new Event('orientationchange'))")
def until(cond, ms=30000):
    for _ in range(ms // 200):
        if js('return !!(%s)' % cond): return
        wait(200)
    raise RuntimeError('no llegó: ' + cond)

view.load_uri(url); wait(2500); until("window.ISyMusicDebug && document.querySelector('#splash.out')")
print(js('return navigator.userAgent'), js('return [innerWidth, innerHeight, devicePixelRatio, !!document.createElement("canvas").getContext("webgl")]'), flush=True)
js("localStorage.setItem('isy.vis.quality.v1','dynamic')")
for i, t in enumerate(['Roja', 'Verde', 'Azul', 'Muda']):
    data = base64.b64encode(open(os.path.join(songs, t + '.mp3'), 'rb').read()).decode()
    js("(window.__f??=[]).push(new File([Uint8Array.from(atob('%s'),c=>c.charCodeAt(0))],'%s.mp3',{type:'audio/mpeg'}))" % (data, t))
js("const d=new DataTransfer();for(const f of window.__f)d.items.add(f);const p=document.querySelector('#picker');p.files=d.files;p.dispatchEvent(new Event('change',{bubbles:true}))")
until("ISyMusicDebug.tracks()===4 && !document.querySelector('.importing')", 180000)
js("const {db}=await import('./db.js');const id=Object.fromEntries((await db.all('tracks')).map(t=>[t.title,t.id]));const queue=['Roja','Verde','Azul','Muda'].map(n=>id[n]);await db.put('kv',{queue,qi:0,trackId:queue[0],history:[],repeat:'all'},'state')")
view.reload(); wait(2500); until("window.ISyMusicDebug && document.querySelector('#splash.out')")
js("document.querySelector('#mini .mini-open').click();const s=document.createElement('style');s.textContent='body.solo #player header,body.solo #player .p-main,body.solo #upd,body.solo .toast{visibility:hidden!important}body.solo #player::after,body.solo #player .p-stage-vignette{display:none!important}';document.head.append(s)")
wait(1200)
click = lambda act: js("document.querySelector('#player .controls [data-act=%s]').click()" % act)
click('toggle'); wait(1500)
print('audio', js("const a=document.querySelector('#audio');return {paused:a.paused,t:a.currentTime,err:a.error&&a.error.code}"), flush=True)
title = lambda: js('return ISyMusicDebug.loaded().title')
def nxt():
    b = title(); click('next')
    for _ in range(40):
        wait(150)
        if title() != b: break
rows = []
for env in envs:
    for full in (False, True):
        turn(P)
        js("const p=document.querySelector('#player');if(p.classList.contains('immersive')!==%s)p.querySelector('[data-act=immersive]').click();document.querySelector('[data-vis-env=%s]').click()" % (str(full).lower(), env))
        for _ in range(4):
            if title() == 'Roja': break
            nxt()
        wait(1600); step = 0
        def look(what):
            global step
            step += 1; name = '%s-%s-%d-%s' % (env, 'completa' if full else 'normal', step, what)
            shot(name); row = {'id': name, 'title': title(), 'bad': js('return (%s)()' % geometry)}
            rows.append(row); print(json.dumps(row, ensure_ascii=False), flush=True)
        look('vertical'); turn(L); wait(1300); look('horizontal'); nxt(); wait(1700); look('horizontal-verde')
        turn(P); wait(1300); look('vertical-verde'); nxt(); wait(1700); look('vertical-azul'); turn(L); wait(1300); look('horizontal-azul')
json.dump(rows, open(os.path.join(out, 'giro.json'), 'w'), ensure_ascii=False, indent=1)
