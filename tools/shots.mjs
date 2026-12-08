// Renders multiple camera angles of the live game and saves screenshots.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const PORT = 9500 + Math.floor(Math.random()*80);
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
await send('Page.navigate', { url: 'http://127.0.0.1:5173/' });
await sleep(6000);
await send('Runtime.evaluate', { expression: `(async()=>{const g=window.__game;g.audio.init();g.startMatch('rifle');g.input.locked=true;document.querySelector('#banner').classList.add('hidden');await new Promise(r=>setTimeout(r,1500));return 'ok';})()`, awaitPromise: true, returnByValue: true });
await sleep(800);
const shots = JSON.parse(process.argv[2] || '[]');
for (let i = 0; i < shots.length; i++) {
  const s = shots[i];
  await send('Runtime.evaluate', { expression: `
    (async()=>{const g=window.__game;
      g.player.position.set(${s.x},0,${s.z});
      g.player.yaw=${s.yaw}; g.player.pitch=${s.pitch};
      g.player.vel.set(0,0,0);
      g.player.update(0.016,g.input,true,false);
      document.querySelector('#banner').classList.add('hidden');
      await new Promise(r=>setTimeout(r,${s.wait||900}));return 'ok';})()`, awaitPromise: true, returnByValue: true });
  await sleep(2800);
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 78 });
  if (r.result?.data) fs.writeFileSync(`/tmp/shot_${i}.jpg`, Buffer.from(r.result.data, 'base64'));
  console.log('shot', i, s.label);
}
p.kill('SIGKILL'); process.exit(0);
