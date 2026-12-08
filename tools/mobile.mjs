import { spawn } from 'node:child_process';
import fs from 'node:fs';
const PORT = 9700 + Math.floor(Math.random()*80);
const p = spawn('/tmp/chrome-bin', ['--headless','--no-sandbox','--disable-dev-shm-usage',
  '--remote-debugging-port='+PORT, '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-gpu-sandbox','--window-size=390,844','--hide-scrollbars','--mute-audio','about:blank'],
  { env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al23/lib' }, stdio: ['ignore','pipe','pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(3000);
const list = JSON.parse(await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).text());
const ws = new WebSocket(list[0].webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
await new Promise(r => ws.onopen = r);
const send = (method, params={}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({id:i, method, params})); });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:5173/' });
await sleep(6000);
let r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/mobile_menu.jpg', Buffer.from(r.result.data, 'base64'));
await send('Runtime.evaluate', { expression: `(()=>{const g=window.__game;g.audio.init();g.startMatch('rifle');g.input.locked=true;document.querySelector('#banner').classList.add('hidden');return 'ok';})()`, returnByValue: true });
await sleep(2500);
r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
fs.writeFileSync('/tmp/mobile_game.jpg', Buffer.from(r.result.data, 'base64'));
const chk = await send('Runtime.evaluate', { expression: `JSON.stringify({w:innerWidth,h:innerHeight,touchVisible: !document.querySelector('#touch').classList.contains('hidden'), stick: !!document.querySelector('#stick-base').offsetParent})`, returnByValue: true });
console.log('mobile:', chk.result.result.value);
p.kill('SIGKILL'); process.exit(0);
