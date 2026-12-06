import { writeFile } from 'node:fs/promises';
const outputDirectory = process.env.SCREENSHOT_DIR || '/tmp';
const tabs = await (await fetch('http://localhost:9227/json')).json();
const socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
socket.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
  }
});
function c(method, params = {}) { return new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); }); }
async function evaluate(expression) { return (await c('Runtime.evaluate', { expression, returnByValue: true })).result.value; }
async function shot(name) { const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(`${outputDirectory}/${name}.png`, Buffer.from(data, 'base64')); }
await c('Page.enable');
await c('Runtime.enable');
for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 320, 800]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await c('Page.navigate', { url: 'http://localhost:5173' });
  await new Promise(r => setTimeout(r, 1500));
  for (const page of ['Overview', 'Source Inspector', 'Alerts']) {
    await evaluate(`Array.from(document.querySelectorAll('nav button')).find(b => b.textContent.includes(${JSON.stringify(page)})).click()`);
    await new Promise(r => setTimeout(r, 250));
    await shot(`${name}-${page.replaceAll(' ', '-')}`);
    console.log(JSON.stringify({ viewport: name, page, h1: await evaluate('document.querySelector("h1").textContent'), overflow: await evaluate('document.documentElement.scrollWidth > innerWidth'), fixture: await evaluate('document.body.textContent.includes("DEVELOPMENT FIXTURES")') }));
  }
}
await c('Page.navigate', { url: 'http://localhost:5173' });
await new Promise(r => setTimeout(r, 1000));
for (let i = 0; i < 5; i++) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  console.log('focus', await evaluate('JSON.stringify({text:document.activeElement.textContent.trim(),outline:getComputedStyle(document.activeElement).outlineStyle,visible:document.activeElement.matches(":focus-visible")})'));
}
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await new Promise(r => setTimeout(r, 250));
console.log('keyboard activation', await evaluate('document.querySelector("h1").textContent'));
console.log('fixture network', JSON.stringify(await evaluate('performance.getEntriesByType("resource").map(e => e.name).filter(n => !n.startsWith(location.origin))')));
socket.close();
