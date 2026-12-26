import { test, expect } from '@playwright/test';

for (const app of ['react', ...(process.env.TEST_DASH_TOUCH === '1' ? ['dash'] : [])]) {
  for (const language of ['en', 'pt-BR']) test(`${app} ${language}: fixed tracks stop at feasible limits`, async ({ page, context }) => {
    test.setTimeout(120000);
    const url = app === 'react' ? 'http://127.0.0.1:4173/DCC-GARCH-Brazilian-Assets/' : 'http://127.0.0.1:8050/';
    await page.goto(`${url}?lang=${language}`);
    await page.locator('.start-card').click();
    const sliders = page.locator('.scenario-panel input[type=range]');
    const value = async (i: number) => Number(await sliders.nth(i).inputValue());
    const set = async (i: number, target: number) => {
      if (app === 'react') await sliders.nth(i).fill(String(target));
      else {
        await sliders.nth(i).press('End');
        await expect.poll(() => value(i)).toBe(100);
        for (let n = 100; n > target; n--) await sliders.nth(i).press('ArrowLeft');
      }
      await expect.poll(() => value(i)).toBe(target);
    };
    await expect(sliders).toHaveCount(7);
    await expect(sliders.first()).toBeVisible();
    await expect(page.locator('#minimum-asset,#asset-cap-minimum')).toContainText('4%');
    for (const i of [0, 1, 2]) { await sliders.nth(i).press('Home'); await expect.poll(() => value(i)).toBe(0); }
    await set(3, 39); await set(4, 23);
    for (const control of await sliders.all()) await expect(control).toHaveAttribute('min', '0');
    const allValues = () => Promise.all(Array.from({ length: 7 }, (_, i) => value(i)));
    const expected = [0, 0, 0, 39, 11, 50, 50];
    const fx = sliders.nth(4);
    await fx.scrollIntoViewIfNeeded();
    const track = fx;
    const box = (await track.boundingBox())!;
    const y = box.y + box.height / 2;
    // Drag below the feasible floor, then continue dragging: the value must stay at 11.
    await page.mouse.move(box.x + box.width * .23, y); await page.mouse.down();
    await page.mouse.move(box.x + box.width * .05, y, { steps: 12 });
    await expect.poll(allValues).toEqual(expected);
    await page.mouse.move(box.x + 1, y, { steps: 5 });
    await expect.poll(allValues).toEqual(expected);
    await page.mouse.up();
    await fx.press('Home'); await fx.press('ArrowLeft');
    await expect.poll(allValues).toEqual(expected);
    await set(4, 23);
    // CDP touchscreen drag follows the same fixed track and stops at the same floor.
    await fx.scrollIntoViewIfNeeded();
    const touchBox = (await track.boundingBox())!;
    const session = await context.newCDPSession(page);
    const ty = touchBox.y + touchBox.height / 2;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchBox.x + touchBox.width * .23, y: ty, id: 1 }] });
    for (const fraction of [.2, .15, .1, .05, .01]) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchBox.x + touchBox.width * fraction, y: ty, id: 1 }] });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(allValues).toEqual(expected);
    await session.detach();
    for (const [width, height] of [[1920,1080],[1440,900],[1366,768],[768,1024],[390,844],[1093,614],[911,512]]) {
      await page.setViewportSize({ width, height });
      await fx.scrollIntoViewIfNeeded();
      await expect.poll(allValues).toEqual(expected);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await page.screenshot({ path: `../dashboard/artifacts/fixed-limits/${app}-${language}-${width}.png`, fullPage: true, scale: 'css' });
    }
  });
}
