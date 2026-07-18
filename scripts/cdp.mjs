// Tiny CDP driver for inspecting the running Electron renderer without macOS
// Screen Recording permission. Usage:
//   node scripts/cdp.mjs shot <outfile.png>     — screenshot the renderer
//   node scripts/cdp.mjs text                   — dump document.body.innerText
//   node scripts/cdp.mjs eval "<js expression>" — evaluate JS in the renderer
//   node scripts/cdp.mjs click "<css selector>" — click the first match
// Lab only: launch with KOKINCRYPTO_ENABLE_CDP_SMOKE=1 and
// KOKINCRYPTO_DEBUG_PORT=9222 (see main/index.ts).
import WebSocket from 'ws';
import { writeFileSync } from 'node:fs';

const PORT = process.env.KOKINCRYPTO_DEBUG_PORT || '9222';
const [, , cmd, arg] = process.argv;

async function pickRendererTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  const targets = await res.json();
  // The renderer page is type 'page' and serves our app (localhost:5173 in dev).
  const page = targets.find(
    (t) => t.type === 'page' && !t.url.startsWith('devtools://'),
  );
  if (!page) throw new Error('no renderer page target found; is the app running with KOKINCRYPTO_DEBUG_PORT?');
  return page.webSocketDebuggerUrl;
}

function rpc(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const onMsg = (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.id === id) {
        ws.off('message', onMsg);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

const wsUrl = await pickRendererTarget();
const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
await new Promise((r, e) => { ws.once('open', r); ws.once('error', e); });

let nextId = 1;
const call = (m, p) => rpc(ws, nextId++, m, p);

try {
  if (cmd === 'shot') {
    await call('Page.enable');
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const out = arg || 'shot.png';
    writeFileSync(out, Buffer.from(data, 'base64'));
    console.log(`wrote ${out}`);
  } else if (cmd === 'text') {
    await call('Runtime.enable');
    const r = await call('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
    console.log(r.result.value);
  } else if (cmd === 'eval') {
    await call('Runtime.enable');
    let r;
    try {
      r = await call('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true });
    } catch (err) {
      // Renderer reloads mid-eval GC the pending promise; retry once.
      if (!String(err).includes('Promise was collected')) throw err;
      await new Promise((res) => setTimeout(res, 1500));
      r = await call('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true });
    }
    console.log(JSON.stringify(r.result.value, null, 2));
  } else if (cmd === 'click') {
    await call('Runtime.enable');
    const expr = `(() => { const el = document.querySelector(${JSON.stringify(arg)}); if (!el) return 'no match'; el.click(); return 'clicked: ' + (el.innerText||el.getAttribute('aria-label')||el.tagName); })()`;
    const r = await call('Runtime.evaluate', { expression: expr, returnByValue: true });
    console.log(r.result.value);
  } else {
    console.error('unknown command:', cmd);
    process.exitCode = 1;
  }
} finally {
  ws.close();
}
