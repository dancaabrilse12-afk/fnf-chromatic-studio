// Prueba de extremo a extremo en Chromium (requiere Playwright): node tests/browser.test.cjs
const { chromium } = require('playwright'); const { spawn } = require('child_process'); const fs = require('fs'); const path = require('path'); const assert = require('assert');
const root = path.join(__dirname, '..'), out = process.env.OUT || '/tmp/fnfcs-test';
function wav(f0) { const sr = 44100, n = sr*0.4|0, b = Buffer.alloc(44 + n*2);
  b.write('RIFF'); b.writeUInt32LE(36+n*2,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(sr,24); b.writeUInt32LE(sr*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(n*2,40);
  for (let i = 0; i < n; i++) { let s = 0; for (let h = 1; h < 9000/f0; h++) s += Math.sin(2*Math.PI*f0*h*i/sr)/h; b.writeInt16LE(Math.round(s*0.25*Math.min(1,i/400,(n-i)/400)*32767), 44+i*2); }
  return b; }
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const srv = spawn('node', ['server.mjs', '8765'], { cwd: root }); await new Promise(r => srv.stdout.once('data', r));
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1300, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text())); page.on('dialog', d => d.accept());
  const dl = async sel => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]); const p = path.join(out, d.suggestedFilename()); await d.saveAs(p); return p; };
  try {
    await page.goto('http://localhost:8765'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload();
    await ctx.setOffline(true); await page.reload(); // todo lo siguiente, sin red
    await page.setInputFiles('#multi', [180,200,220,190,210].map((f,i) => ({ name: 'AEIOU'[i]+'.wav', mimeType: 'audio/wav', buffer: wav(f) })));
    await page.waitForSelector('#generate:not([disabled])'); await page.fill('#range', '60'); await page.click('#generate');
    await page.waitForSelector('#result:not([hidden])', { timeout: 120000 });
    assert.equal(await page.locator('#noteList tr').count(), 61); assert.equal(await page.locator('#piano .key').count(), 60);
    await page.locator('#piano .key').first().click(); await page.keyboard.press('z'); await page.click('#playChrom'); await page.click('#stopAll');
    await page.selectOption('#voice', 'utau'); await page.click('#generate'); await page.waitForTimeout(500);
    await page.waitForSelector('#cancel', { state: 'hidden', timeout: 120000 });
    assert.equal(await page.locator('#noteList tr').count(), 61); assert.equal(await page.inputValue('#fixedLength'), '1');
    await page.screenshot({ path: path.join(out, 'generator.png') });
    const chrom = await dl('#dlMarked'); await dl('#dlPlain'); await dl('#dlZip');
    await page.click('[data-tab=ext]'); await page.setInputFiles('#extFile', chrom); await page.waitForSelector('#extList tr:nth-child(61)');
    await dl('#extZip');
    await page.selectOption('#extMethod', 'silence'); await page.click('#extRun'); await page.waitForTimeout(3000);
    const silenceRows = await page.locator('#extList tr').count() - 1; console.log('regiones por silencios:', silenceRows);
    await page.selectOption('#extMethod', 'markers'); await page.click('#extRun'); await page.waitForSelector('#extList tr:nth-child(61)');
    await page.click('#extEdit'); await page.waitForSelector('#edMarkers tr:nth-child(61)');
    const box = await page.locator('#edWave').boundingBox();
    await page.mouse.move(box.x+100, box.y+100); await page.mouse.down(); await page.mouse.move(box.x+300, box.y+100); await page.mouse.up();
    for (const op of ['fadeIn','fadeOut','normalize','addMarker','regionMarker','cut']) await page.click(`[data-op=${op}]`);
    await page.click('#undo'); await page.click('#redo'); await page.click('#zoomSel'); await page.click('#zoomAll'); await page.click('#edPlay'); await page.click('#stopAll');
    await page.click('[data-op=trim]').catch(()=>{}); await page.click('#undo'); await dl('#edSave');
    await page.screenshot({ path: path.join(out, 'editor.png') });
    await page.click('[data-tab=gen]'); await page.click('#result [data-send=dwp]'); await dl('#dwpExport');
    await page.click('[data-tab=proj]'); await page.click('#projSave'); await page.waitForSelector('#projList tr:nth-child(2)');
    const proj = await dl('#projExport');
    await page.reload(); await page.click('[data-tab=proj]'); await page.click('#projList >> text=Abrir'); await page.waitForTimeout(1500);
    assert.equal(await page.locator('#noteList tr').count(), 61);
    await page.setInputFiles('#projImport', proj); await page.waitForTimeout(2000); assert.equal(await page.locator('#piano .key').count(), 60);
    await page.click('[data-tab=dwp]'); await page.screenshot({ path: path.join(out, 'dwp.png') });
    assert.deepEqual(errors.filter(e => !/SW:|Selecciona primero/.test(e)), []);
    console.log('OK navegador (sin red)');
  } finally { if (errors.length) console.log(errors); await browser.close(); srv.kill(); }
})().catch(e => { console.error(e); process.exit(1); });
