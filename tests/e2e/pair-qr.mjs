import assert from 'node:assert/strict';

// Synthetic test QR. The worker decodes real pixels from a simulated camera.
// Payload is https://demo.example.ts.net:10443 followed by a space and 64 "a"s.
const matrix = 'MQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+oiV6P4BBCds1kEAuhzjPi6AXVfivRdALqYxXougEF/qSSQQD+qqqqv4AAbeOeAAAi5FehfyABkbUrR5AMrpTxzggEJUepPaQC/td6U0AAwE5h9FkAjprXlPKAfqP+nwBAO7LzoWQAByc8L0/wB/jq+UtYAAtMKfOsAQxMYhYUAOLqxnT9AMeNLZZkgFbRIo8agADwVQFxAA0P9C5XUAYu7HlOCADlk209pAPevV5TQAHC3HL0XQAbDE+U1IAEyrKfKEA+0/ehfgAAH/SvcfAP7ryZWsgEEfcZ/GQC6xTqF/QBdGoK/S0AulqJlkSAQR2zn3rAP7IVoX9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
export async function testPairCamera(page, url) {
  const outbound = [];
  await page.route('https://**.ts.net:10443/**', async route => {
    outbound.push(route.request().url());
    await route.abort();
  });
  await page.goto(url);
  await page.locator('[data-tab=settings]').click();
  await page.click('[data-pref=sync]');
  const scan = page.locator('[data-sync=scan]');
  await scan.waitFor({ timeout: 7000 });
  await page.evaluate(bits => {
    window.qrTest = { mode: 'deny', calls: 0 };
    navigator.mediaDevices.getUserMedia = async options => {
      const test = window.qrTest;
      test.calls++;
      test.options = options;
      if (test.mode === 'deny') throw new DOMException('test', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 480;
      const ctx = canvas.getContext('2d');
      const bytes = atob(bits), size = bytes.charCodeAt(0);
      const stream = canvas.captureStream(10);
      test.track = stream.getVideoTracks()[0];
      const draw = () => {
        if (test.track.readyState === 'ended') return;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, 640, 480);
        if (test.mode === 'scan') {
          ctx.fillStyle = 'black';
          for (let i = 0; i < size * size; i++) {
            if (bytes.charCodeAt(1 + (i >> 3)) & (128 >> (i % 8))) {
              ctx.fillRect(320 - size*4 + (i%size)*8, 240 - size*4 + Math.floor(i/size)*8, 8, 8);
            }
          }
        }
        requestAnimationFrame(draw);
      };
      draw();
      return stream;
    };
  }, matrix);
  await scan.click();
  await page.locator('dialog.pair-camera').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => qrTest.calls), 1);
  assert(await page.locator('[data-sync-key]').isVisible());
  await page.evaluate(() => { qrTest.mode = 'blank'; });
  await scan.click();
  await page.locator('.pair-camera .ghost').click();
  await page.waitForFunction(() => qrTest.track.readyState === 'ended');
  await page.evaluate(() => { qrTest.mode = 'scan'; });
  await scan.click();
  await page.locator('.pair-camera p').filter({ hasText: 'demo.example.ts.net' }).waitFor({ timeout: 7000 });
  assert.equal(await page.evaluate(() => qrTest.track.readyState), 'ended');
  assert.equal(await page.evaluate(() => qrTest.options.audio), false);
  assert.equal((await page.locator('dialog.pair-camera').innerText()).includes('a'.repeat(64)), false);
  assert.deepEqual(outbound, []);
  await page.locator('.pair-camera .ghost').click();
  assert.deepEqual(outbound, []);
}
