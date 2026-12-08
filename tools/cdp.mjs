// Minimal CDP driver: launches headless chromium, runs a JS snippet on the page,
// collects console errors, screenshots to /tmp/shot.png.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const PORT = 9400 + Math.floor(Math.random()*100);
const args = process.argv.slice(2);
const url = args[0] || 'about:blank';
const waitMs = Number(args[1] || 6000);
let evalCode = args[2] || '';
if (evalCode.startsWith('@')) evalCode = fs.readFileSync(evalCode.slice(1), 'utf8');
const shot = args[3];

const p = spawn('/tmp/chrome-bin', ['--headless','--no-sandbox','--disable-dev-shm-usage',
  '--remote-debugging-port='+PORT, '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',
  '--disable-vulkan-surface','--in-process-gpu',
  '--disable-gpu-sandbox','--window-size=1280,720','--hide-scrollbars','--mute-audio','about:blank'],
  { env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al23/lib' }, stdio: ['ignore','pipe','pipe'] });
let errLog = '';
p.stderr.on('data', d => { errLog += d; });

const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(3500);
const list = JSON.parse(await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).text());
const ws = new WebSocket(list[0].webSocketDebuggerUrl);
let id = 0; const pend = new Map(); const logs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled') {
    logs.push({ type: m.params.type, text: m.params.args.map(a => a.value ?? a.description ?? a.type).join(' ') });
  }
  if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    logs.push({ type: 'exception', text: (d.exception?.description || d.text) + (d.url ? ' @ ' + d.url + ':' + d.lineNumber : '') });
  }
  if (m.method === 'Log.entryAdded') logs.push({ type: m.params.entry.level, text: m.params.entry.text });
};
await new Promise(r => ws.onopen = r);
const send = (method, params={}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({id:i, method, params})); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.navigate', { url });
await sleep(waitMs);
if (evalCode) {
  const r = await send('Runtime.evaluate', { expression: evalCode, awaitPromise: true, returnByValue: true, timeout: 60000 });
  const val = r.result?.result;
  const exc = r.result?.exceptionDetails;
  if (val?.value !== undefined) console.log('EVAL:', String(val.value).slice(0, 2500));
  else if (exc) console.log('EVAL EXC:', (exc.exception?.description || exc.text || '').slice(0, 1500));
  else console.log('EVAL RAW:', JSON.stringify(r).slice(0, 1200));
}
if (shot) {
  const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  if (r.result?.data) fs.writeFileSync(shot, Buffer.from(r.result.data, 'base64'));
}
console.log('--- console ---');
for (const l of logs.slice(0, 40)) console.log(`[${l.type}] ${l.text}`);
const bad = logs.filter(l => l.type === 'error' || l.type === 'exception');
console.log(`--- ${bad.length} errors ---`);
p.kill('SIGKILL'); process.exit(bad.length ? 1 : 0);
