import assert from 'node:assert/strict';

const { chromium } = await import(process.env.MX_PLAYWRIGHT_MODULE || 'playwright-core');
const base = process.env.MX_AUDIT_BASE || 'http://127.0.0.1:5183';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const single = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  for (const layout of ['original', 'classic', 'balanced', 'oval']) {
    for (const [betting, width, height, scale = 100] of [
      ['original', 320, 568], ['mixed', 390, 844], ['round', 375, 667], ['original', 1366, 660],
      ...(layout === 'classic' ? [['mixed', 375, 600, 110], ['round', 375, 500, 110]] : []),
    ]) {
      const name = `${layout} ${betting} ${width}x${height}`;
      const params = new URLSearchParams({ skin: 'fishbase', scene: 'single-pot', layout, betting,
        orientation: 'auto', width, height, seats: 8, scale });
      await single.goto(base + '/tests/fixtures/layout-audit.html?' + params, { waitUntil: 'domcontentloaded' });
      await single.locator('#audit-stage[data-ready=true]').waitFor();
      const main = single.locator('.mx-pool-main');
      assert.equal(await single.locator('.mx-pot-value').textContent(), '18', name);
      assert.equal(await main.textContent(), '12', name);
      assert.equal(await main.locator('.mx-pot-chip').count(), 0, name);
      const top = await single.locator('.mx-pot').boundingBox(), sub = await main.boundingBox();
      assert.ok(top && sub && sub.y > top.y + top.height, name + ' main below total');
      assert.ok(Math.abs(top.x + top.width / 2 - sub.x - sub.width / 2) < 1, name + ' centered');
      for (const box of await single.locator('.mx-board:visible,.mx-room-info:visible,.mx-quick-bet:visible')
        .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))) {
        assert.ok(sub.y >= box.bottom || sub.y + sub.height <= box.top ||
          sub.x >= box.right || sub.x + sub.width <= box.left, name + ' main pot clearance');
      }
      params.set('scene', 'preflop-ante');
      await single.goto(base + '/tests/fixtures/layout-audit.html?' + params, { waitUntil: 'domcontentloaded' });
      await single.locator('#audit-stage[data-ready=true]').waitFor();
      const total = single.locator('.mx-pot-value');
      const next = single.getByRole('button', {name:'下一步', exact:true});
      assert.equal(await total.textContent(), '30', name);
      assert.equal(await main.textContent(), '16', name);
      assert.ok(await main.isVisible(), name);
      await next.click();
      assert.equal(await total.textContent(), '38', name);
      assert.equal(await main.textContent(), '16', name);
      await next.click();
      await single.locator('.mx-pool-main').getByText('38', {exact:true}).waitFor({timeout:4000});
      await single.locator('.mx-collecting-chip:visible').first().waitFor({state:'hidden', timeout:4000});
      assert.equal(await total.textContent(), '38', name);
    }
  }
  await single.close();
  console.log('OK single main pot and preflop ante, including short screens and landscape');
  for (const [layout, width, height] of [
    ['oval', 398, 698], ['balanced', 320, 568], ['oval', 390, 844], ['balanced', 440, 782],
    ['original', 390, 844], ['classic', 375, 812],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    for (const style of ['classic', 'professional']) {
      const bb = style === 'professional' ? 1 : 0;
      const params = new URLSearchParams({ skin: 'fishbase', scene: 'actions', layout, width, height,
        seats: 8, dealer: 5, bb, scale: bb ? 110 : 100 });
      await page.goto(base + '/tests/fixtures/layout-audit.html?' + params, { waitUntil: 'domcontentloaded' });
      await page.locator('#audit-stage[data-ready=true]').waitFor();
      if (await page.locator('.mx-table').getAttribute('data-chip-style') !== style) {
        await page.evaluate(chipStyle => {
          const key = 'moyu_TABLE_APPEARANCE';
          localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), chipStyle }));
        }, style);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.locator('#audit-stage[data-ready=true]').waitFor();
      }
      const pot = page.locator('.mx-pot');
      const icon = pot.locator(':scope > .mx-pot-chip');
      const label = pot.locator('.mx-pot-value');
      const name = layout + ' ' + width + ' ' + style;
      await icon.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await icon.locator('svg').count(), bb, name);
      if (!bb) assert.equal(await icon.getAttribute('data-sprite'), 'raw/ui/chip.png', name);
      assert.equal((await label.textContent()).includes('BB'), !!bb, name);
      const i = await icon.boundingBox(), v = await label.boundingBox();
      assert.ok(i.width > 0 && i.x + i.width < v.x, name);
      if (layout === 'oval' || layout === 'balanced') {
        const seat = page.locator('.mx-seat[data-edge="top"]');
        const bet = seat.locator('.mx-seat-bet[data-fish-top-offset]');
        await bet.waitFor({ state: 'visible', timeout: 5000 });
        const a = await seat.locator('.mx-avatar-hit').boundingBox();
        const b = await bet.boundingBox(), c = await bet.locator('.mx-seat-bet-chip').boundingBox();
        const d = await seat.locator('.mx-dealer').boundingBox();
        assert.ok(Math.min(b.x, c.x) > a.x + a.width * 1.25, name + ' timer clearance');
        assert.ok(Math.abs(b.y + b.height / 2 - a.y - a.height / 2) < 2, name + ' center');
        assert.ok(Math.max(b.y + b.height, c.y + c.height) < Math.min(d.y, (await pot.boundingBox()).y), name);
      } else assert.equal(await page.locator('[data-fish-top-offset]').count(), 0, name);
      console.log('OK', name);
    }
    await page.close();
  }
  // DX opponents have different avatar dimensions from the shared betting layout.
  const page = await browser.newPage({ isMobile: true, hasTouch: true });
  for (const [layout, betting, seats, dealer, width, height, scene = 'squid-active'] of [
    ['original', 'original', 8, 1, 398, 694, 'settlement-observer'],
    ['original', 'original', 8, 7, 398, 694, 'settlement-observer'],
    ['original', 'original', 8, 2, 440, 782], ['original', 'original', 8, 3, 440, 782],
    ['original', 'original', 8, 8, 440, 782], ['original', 'original', 8, 7, 398, 694],
    ['original', 'original', 8, 1, 375, 667], ['original', 'original', 8, 5, 398, 694],
    ['original', 'original', 7, 4, 390, 844], ['original', 'mixed', 8, 5, 375, 600],
    ['original', 'round', 9, 1, 390, 844], ['original', 'mixed', 8, 1, 375, 600],
    ['original', 'round', 9, 5, 390, 844], ['original', 'mixed', 9, 6, 390, 844],
    ['original', 'round', 8, 3, 440, 782], ['original', 'mixed', 9, 8, 390, 844],
    ['classic', 'round', 8, 5, 398, 694], ['classic', 'mixed', 8, 3, 440, 782],
    ['classic', 'original', 8, 1, 398, 694], ['classic', 'original', 8, 2, 440, 782],
    ['classic', 'original', 8, 7, 390, 844], ['classic', 'original', 8, 8, 367, 640],
    ['classic', 'original', 8, 5, 440, 782], ['classic', 'original', 9, 5, 375, 667],
    ['classic', 'original', 9, 6, 375, 667], ['classic', 'original', 6, 3, 320, 568],
    ['oval', 'round', 8, 3, 440, 782], ['oval', 'mixed', 8, 7, 320, 568],
    ['balanced', 'mixed', 8, 3, 440, 782], ['balanced', 'round', 9, 8, 390, 844],
    ['balanced', 'original', 8, 4, 398, 698], ['oval', 'original', 6, 5, 390, 844],
    ['balanced', 'original', 8, 3, 440, 782], ['balanced', 'original', 9, 8, 390, 844],
    ['oval', 'original', 9, 3, 320, 568], ['oval', 'original', 8, 7, 440, 782],
  ]) {
    const params = new URLSearchParams({ skin: 'fishbase', scene, layout, betting,
      width, height, seats, hero: 1, dealer, quick: 5 });
    await page.setViewportSize({ width, height });
    await page.goto(base + '/tests/fixtures/home-screen-audit.html?' + params, { waitUntil: 'domcontentloaded' });
    await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
    const badge = page.locator(`.mx-seat[data-seat="${dealer}"] > .mx-dealer:not([hidden])`);
    await badge.waitFor({ state: 'visible' });
    const name = [layout, betting, seats, dealer, width, scene].join(' ');
    await badge.evaluate(async el => {
      await Promise.allSettled(el.parentElement.getAnimations().map(a => a.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await page.locator('.mx-table').getAttribute('data-betting-layout'), betting, name);
    const errors = await badge.evaluate((el, besideBoard) => {
      const seat = el.parentElement, table = seat.closest('.mx-table'), d = el.getBoundingClientRect();
      const avatar = seat.querySelector('.mx-avatar-fallback').getBoundingClientRect();
      const info = seat.querySelector('.mx-player-info').getBoundingClientRect();
      const failures = [];
      if (table.dataset.tableLayout === 'original') {
        const nav = table.querySelector('.mx-navigation')?.getBoundingClientRect();
        const bounds = table.getBoundingClientRect();
        if (avatar.top < bounds.top + bounds.height * .15) {
          if (d.top < bounds.top || d.bottom > avatar.top - 2 ||
              Math.abs(d.left + d.width/2 - avatar.left - avatar.width/2) > 1) failures.push('above avatar');
        } else if (d.top < info.bottom + 2 || Math.abs(d.left + d.width/2 - info.left - info.width/2) > 1) {
          failures.push('below balance');
        }
        if (d.bottom > (nav?.top ?? table.getBoundingClientRect().bottom)) failures.push('bottom navigation');
      } else if (table.dataset.bettingLayout === 'original') {
        // Fixed anchors in avatar-width units. Classic splits the top pair outwards.
        const bounds = table.getBoundingClientRect();
        const center = avatar.left + avatar.width/2 - bounds.left - bounds.width/2;
        const classicTop = !seat.classList.contains('mx-seat-mine') && Math.abs(center) < bounds.width * .2;
        const [x,y] = {
          classic: seat.classList.contains('mx-seat-mine') ? [-50 / 55, 8 / 55]
            : classicTop ? [(center < -1 ? -54 : 54) / 60, 12 / 60] : [0, 73 / 60],
          balanced: besideBoard ? [center < 0 ? 29 / 70 : -29 / 70, 0] : [51.5 / 70, 50.2 / 70],
          oval: besideBoard ? [center < 0 ? 32 / 70 : -32 / 70, 0] : [-51.5 / 70, 50.2 / 70],
        }[table.dataset.tableLayout];
        const dx = d.left + d.width/2 - avatar.left - avatar.width/2;
        const dy = d.top + d.height/2 - avatar.top - avatar.height/2;
        if (Math.hypot(dx - x * avatar.width, dy - y * avatar.width) > 1) failures.push('original dealer anchor');
        if (table.dataset.tableLayout === 'classic' && !classicTop && !seat.classList.contains('mx-seat-mine') &&
            d.top < info.bottom + 2) failures.push('classic dealer below balance');
      } else if (table.dataset.tableLayout === 'classic') {
        if (d.top < info.bottom + 2 || Math.abs(d.left + d.width/2 - info.left - info.width/2) > 1) failures.push('below balance');
        if (d.bottom > table.getBoundingClientRect().bottom) failures.push('outside table');
      } else {
        if (d.left < avatar.left-1 || d.right > avatar.right+1 || d.top < avatar.top + avatar.height/2 || d.bottom > avatar.bottom+1) failures.push('outside lower avatar');
      }
      if (['balanced','oval'].includes(table.dataset.tableLayout)) {
        const pot = table.querySelector('.mx-pot').getBoundingClientRect();
        for (const box of table.querySelectorAll('.mx-seat:not(.mx-seat-mine) .mx-player-info')) {
          const b = box.getBoundingClientRect();
          if (b.width && b.left < pot.right && b.right > pot.left && b.top < pot.top &&
              pot.top - b.bottom < (table.dataset.bettingLayout === 'original' ? 0 : 5.95)) failures.push('pot clearance');
        }
      }
      for (const node of table.querySelectorAll('.mx-seat-bet,.mx-seat-bet-chip,.mx-seat-squid,.mx-seat-squid span,.mx-card-slot,.mx-player-info,.mx-player-action,.mx-pot,.mx-operation-button,.mx-seat-hand-type,.mx-table-safety')) {
        const b = node.getBoundingClientRect();
        if (b.width && b.height && getComputedStyle(node).visibility === 'visible' &&
            b.left < d.right && b.right > d.left && b.top < d.bottom && b.bottom > d.top) failures.push(node.className);
      }
      return failures;
    }, seats >= 8 && (dealer === 3 || dealer === seats - 1));
    assert.deepEqual(errors, [], name);
    if (betting === 'original' || layout === 'original') {
      // Force settlement bounds over D and re-run the same placement hook used by TableView.
      const drift = await badge.evaluate(async (el, count) => {
        const { positionDealer } = await import('/src/assets/fishbase/dealer.ts');
        const table = el.closest('.mx-table'), before = el.getBoundingClientRect();
        const loss = document.createElement('span');
        loss.className = 'fish-seat-loss';
        loss.getBoundingClientRect = () => before;
        table.append(loss);
        try {
          positionDealer(table, count, 1, false, 0);
          const after = el.getBoundingClientRect();
          return Math.hypot(after.left - before.left, after.top - before.top);
        } finally {
          loss.remove();
        }
      }, seats);
      assert.ok(drift < 0.5, name + ' dealer moved during settlement');
    }
    console.log('OK', name);
  }
  // Short screens put the classic lower pair next to the hero and the five quick bets.
  for (const [betting, scene, width, height, scale, chipStyle] of [
    ['round', 'squid-active', 398, 694, 100, 'professional'],
    ['round', 'actions', 367, 640, 100, 'professional'],
    ['mixed', 'actions', 375, 600, 110, 'classic'],
  ]) {
    const params = new URLSearchParams({ skin: 'fishbase', layout: 'classic', betting, scene,
      width, height, scale, seats: 8, hero: 1, dealer: 3, quick: 5 });
    await page.evaluate(style => {
      const key = 'moyu_TABLE_APPEARANCE';
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), chipStyle: style }));
    }, chipStyle);
    await page.setViewportSize({ width, height });
    await page.goto(base + '/tests/fixtures/home-screen-audit.html?' + params, { waitUntil: 'domcontentloaded' });
    await page.locator('#audit-stage[data-ready=true][data-phase=table]').waitFor();
    await page.locator('.mx-seat-bets[data-seat="2"] [data-fish-lower-offset]').waitFor({ state: 'visible' });
    const errors = await page.evaluate(() => {
      const boxes = selector => [...document.querySelectorAll(selector)]
        .filter(n => n.getBoundingClientRect().width && getComputedStyle(n).visibility === 'visible');
      const failures = [];
      const bets = boxes('.mx-seat-bet[data-lower-side]');
      if (bets.length !== 2) failures.push('missing bets');
      const obstacles = boxes('.mx-avatar-fallback,.mx-player-action,.mx-seat-squid,.mx-player-name,.mx-dealer,.mx-quick-bet,.mx-quick-value-bg,.mx-seat-bet-mine,.mx-card-slot,.mx-player-info');
      for (const bet of bets) for (const node of [bet,bet.querySelector('.mx-seat-bet-chip')]) {
        const a = node.getBoundingClientRect();
        for (const other of obstacles) {
          const b = other.getBoundingClientRect();
          if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) failures.push(other.className);
        }
      }
      const hand = Math.max(...boxes('.mx-seat-mine .mx-card-slot').map(n => n.getBoundingClientRect().right));
      const balance = document.querySelector('.mx-seat[data-seat="8"] .mx-player-info').getBoundingClientRect();
      const mine = document.querySelector('.mx-seat-bet-mine');
      for (const node of [mine,mine.querySelector('.mx-seat-bet-chip')]) {
        const b = node.getBoundingClientRect();
        if (!b.width || b.left < hand+3 || b.right > balance.left-3) failures.push('hero bet spacing');
      }
      return failures;
    });
    assert.deepEqual(errors, [], [betting, scene, width, chipStyle].join(' '));
    console.log('OK classic lower bets', betting, width, chipStyle);
  }
  await page.close();
} finally {
  await browser.close();
}
