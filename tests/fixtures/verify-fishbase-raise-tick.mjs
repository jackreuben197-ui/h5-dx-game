import assert from 'node:assert/strict';
const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:4180';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--mute-audio','--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width:390, height:844 } });
  page.setDefaultTimeout(12000);
  const touch = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    // Observe real Web Audio playback without sending sound to the speaker.
    const state = window.tickAudit = { decoded: 0, times: [] };
    const decode = AudioContext.prototype.decodeAudioData;
    const start = AudioBufferSourceNode.prototype.start;
    AudioContext.prototype.decodeAudioData = function(...args) {
      const task = decode.apply(this,args);
      task.then(buffer => {
        if (Math.abs(buffer.duration - .028) < .0001) {
          state.decoded++;
          state.sample = buffer;
        }
      }, () => {});
      return task;
    };
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.buffer === state.sample) state.times.push(performance.now());
      return start.apply(this,args);
    };
  });
  const toggle = () => page.locator('.mx-sound-toggle').evaluate(button => button.click());
  const count = () => page.evaluate(() => window.tickAudit.times.length);
  for (const betting of ['original','round','mixed']) {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const delayTick = async route => { await gate; await route.continue(); };
    await page.route('**/raise-tick.wav*', delayTick);
    await page.goto(base+'/tests/fixtures/home-screen-audit.html?skin=fishbase&scene=actions&betting='+betting+'&submit=confirm');
    await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
    await toggle();
    await page.locator('.mx-operation-raise').click();
    const slider = page.locator('.mx-raise-range');
    const r = await slider.boundingBox();
    const move = fraction => page.mouse.move(r.x+r.width/2, r.y+r.height*fraction);
    await move(.8);
    await page.mouse.down();
    await move(.4);
    await page.mouse.up();
    release();
    await page.waitForFunction(() => window.tickAudit.decoded === 1);
    await page.waitForTimeout(80);
    assert.equal(await count(),0,'no stale ticks after decoding');
    await page.unroute('**/raise-tick.wav*',delayTick);
    await move(.8);
    await page.mouse.down();
    assert.equal(await count(),0,'press alone');
    await move(.5);
    assert.equal(await count(),1,'move up');
    await page.waitForTimeout(65);
    await move(.5);
    assert.equal(await count(),1,'same index');
    await move(.7);
    assert.equal(await count(),2,'reverse');
    await page.waitForTimeout(65);
    // Synchronous pointer burst must not queue sounds for skipped steps.
    const burst = await slider.evaluate(input => {
      const {x,y,width,height}=input.getBoundingClientRect();
      const start=performance.now();
      for(let i=0;i<12;i++) input.dispatchEvent(new PointerEvent('pointermove',{
        pointerId:1, clientX:x+width/2, clientY:y+height*(i % 2 ? .7 : .3)
      }));
      return performance.now()-start;
    });
    await page.mouse.up();
    const total = await count();
    assert.ok(total>=3 && total<=3+Math.floor(burst/30),'throttle');
    await page.waitForTimeout(100);
    assert.equal(await count(),total,'no release tick or trailing playback');
    await toggle();
    await page.mouse.down();
    await move(.4);
    await page.mouse.up();
    assert.equal(await count(),total,'mute');
    await toggle();
    await page.mouse.down();
    await move(.65);
    await page.mouse.up();
    assert.equal(await count(),total+1,'resume sound');
    const point = fraction => ({ x:r.x+r.width/2, y:r.y+r.height*fraction, id:7 });
    await page.waitForTimeout(65);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(.8)]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(.4)]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await page.waitForTimeout(80);
    assert.equal(await count(),total+2,'one touch move tick, no late tick after cancel');
    assert.equal(await page.locator('.mx-raise-dragging').count(),0);
    assert.equal(await page.locator('#audit-log li').filter({hasText:'本地操作成功'}).count(),0);
    assert.equal(await page.evaluate(() => window.tickAudit.decoded),1,'decoded once');
    console.log(betting,'tick playback, rate limit, mute, reuse and late load passed');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
