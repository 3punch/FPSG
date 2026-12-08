import { spawn } from 'node:child_process';
import fs from 'node:fs';
const PORT = 9600 + Math.floor(Math.random()*80);
const p = spawn('/tmp/chrome-bin', ['--headless','--no-sandbox','--disable-dev-shm-usage',
  '--remote-debugging-port='+PORT, '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox','--window-size=1600,900','--hide-scrollbars','--mute-audio','about:blank'],
  { env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al23/lib' }, stdio: ['ignore','pipe','pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(3000);
const list = JSON.parse(await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).text());
const ws = new WebSocket(list[0].webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params={}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({id:i, method, params})); });
await send('Runtime.enable'); await send('Page.enable');
const ev = (code) => send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
await send('Page.navigate', { url: 'http://127.0.0.1:5173/' });
await sleep(6000);

// menu shot
let r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/ui_menu.jpg', Buffer.from(r.result.data, 'base64'));

// loadout panel
await ev("document.querySelector('#btn-loadout').click()");
await sleep(700);
r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/ui_loadout.jpg', Buffer.from(r.result.data, 'base64'));

// settings panel
await ev("document.querySelector('[data-close]').click(); document.querySelector('#btn-settings').click()");
await sleep(700);
r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/ui_settings.jpg', Buffer.from(r.result.data, 'base64'));

// briefing
await ev("document.querySelector('[data-close]').click(); document.querySelector('#btn-howto').click()");
await sleep(600);
r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/ui_briefing.jpg', Buffer.from(r.result.data, 'base64'));

p.kill('SIGKILL'); process.exit(0);
