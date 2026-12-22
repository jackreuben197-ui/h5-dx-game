import assert from 'node:assert/strict';

export async function assertRaisePosition(page) {
  const raise = page.locator('.mx-operation-raise');
  const before = await raise.boundingBox();
  await raise.click();
  const confirm = await page.locator('.mx-raise-confirm').boundingBox();
  if (await page.locator('.mx-game[data-skin-family="fishbase"] .mx-table[data-orientation="portrait"]').count()) {
    const rail = await page.locator('.mx-raise-track').boundingBox();
    const center = box => box.x + box.width / 2;
    assert.ok(Math.abs(center(rail) - center(before)) < 1, 'rail above raise');
    assert.ok(Math.abs(rail.y + rail.height - before.y - before.height / 2) < 1, 'rail anchored at raise');
    assert.ok(Math.abs(center(confirm) - center(rail)) < 1, 'confirm centered above rail');
    assert.ok(confirm.y >= 0 && confirm.y + confirm.height < rail.y, 'confirm visible above rail');
    assert.ok(await raise.isDisabled(), 'original button cannot resubmit');
  } else {
    for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(before[key] - confirm[key]) < .2, 'confirmation follows raise');
  }
}
