import assert from 'node:assert/strict';

// A separate browser profile keeps the dummy link out of the main audio and migration checks.
export async function testSettings(browser, url, out) {
  const page = await browser.newPage({ viewport:{width:320,height:640}, serviceWorkers:'block' });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**.ts.net:10443/**', r => r.abort());
  const index = page.locator('[data-pref-search]');
  const click = selector => page.click('['+selector+']');
  const back = () => click('data-pref-back');
  const checked = name => page.getAttribute('[data-sync='+name+']', 'aria-checked');
  const screenshot = name => page.screenshot({path:out+'/'+name+'.png'});
  const jump = async target => {
    await page.evaluate(target => { location.hash = 'ajustes/'+target; }, target);
    await page.waitForFunction(() => !location.hash);
  };
  try {
    await page.goto(url+'#ajustes/devices');
    await page.waitForSelector('[data-sync=scan]');
    assert.equal(await page.locator('#view').evaluate(e => e.scrollTop), 0);
    // Exercise the iPhone safe area, mini-player clearance and a real scroll range.
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--st','47px');
      document.body.classList.add('has-mini');
    });
    const geometry = () => page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const back = rect('[data-pref-back]'), title = rect('#pref-header h1');
      return { back:back.top, bottom:back.bottom, title:title.top, end:title.bottom, content:rect('#view').top };
    });
    const start = await geometry();
    assert.equal(start.back,47);
    assert(start.bottom <= start.title && start.end <= start.content);
    const scroller = page.locator('#view');
    assert(await scroller.evaluate(e => { e.scrollTop=e.scrollHeight; return e.scrollTop>0; }));
    assert.deepEqual(await geometry(), start);
    await scroller.evaluate(e => e.scrollTop=0);
    assert.deepEqual(await geometry(), start);
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--st');
      document.body.classList.remove('has-mini');
    });
    await back();
    assert(await page.isHidden('#pref-header'));
    await index.fill('codigo');
    assert.deepEqual(await page.locator('.pref-link:visible b').allTextContents(), ['Mis dispositivos']);
    await click('data-pref=sync');
    await back();
    assert.equal(await index.inputValue(), 'codigo');
    await index.fill('diagnostico');
    assert.deepEqual(await page.locator('.pref-link:visible b').allTextContents(), ['Opciones avanzadas']);
    await index.fill('xxzz');
    assert(await page.isVisible('.pref-empty'));
    await index.fill('');
    const entries = await page.locator('.pref-link').evaluateAll(list => list.map(e => e.dataset.pref));
    assert.equal(entries.length, 10);
    for (const key of entries) {
      await click('data-pref='+key);
      await page.waitForSelector('[data-pref-page='+key+']');
      assert.equal(await page.isVisible('[data-ipa-entry]'), key==='advanced', key);
      assert(await page.locator('#view').evaluate(e => e.scrollWidth<=e.clientWidth+1), key);
      if (key==='playback') {
        await click('data-repeat=one');
        await page.waitForSelector('[data-repeat=one][aria-pressed=true]');
        await click('data-order');
        await page.waitForSelector('[data-order][aria-checked=true]');
      }
      await back();
    }
    await page.setViewportSize({width:390,height:844});
    await page.waitForSelector('#toast',{state:'hidden'});
    await page.locator('#view').evaluate(e => e.scrollTop=0);
    await screenshot('settings-index');
    await jump('control');
    await click('data-pref=sync');
    await page.fill('[data-sync-key]', 'https://demo.example.ts.net:10443 '+'a'.repeat(64));
    await click('data-sync=connect');
    await page.waitForSelector('[data-sync=disconnect]');
    await back();
    assert.equal(await checked('control'),'false');
    await jump('write');
    await page.waitForSelector('.pref-target[data-sync=extended]');
    assert.equal(await checked('extended'),'false');
    await click('data-sync=extended');
    await page.waitForSelector('[data-sync=write]');
    assert.equal(await checked('write'),'false');
    await page.mouse.move(0,0);
    await screenshot('settings-assistant');
    await click('data-sync=write');
    await page.waitForSelector('[data-sync=write][aria-checked=true]');
    await click('data-sync=extended');
    await page.waitForSelector('[data-sync=write]',{state:'detached'});
    await click('data-sync=extended');
    assert.equal(await checked('write'),'false');
    await jump('imports');
    assert.equal(await checked('imports'),'false');
    await screenshot('settings-downloads');
    await jump('control');
    assert.equal(await checked('control'),'false');
    await page.keyboard.press('Escape');
    await index.waitFor();
    assert.deepEqual(errors,[]);
  } finally { await page.close(); }
}
