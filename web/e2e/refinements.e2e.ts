import { test, expect } from '@playwright/test';
const apps = [{ name: 'react', url: 'http://127.0.0.1:4173/DCC-GARCH-Brazilian-Assets/' },
  ...(process.env.TEST_DASH_TOUCH === '1' ? [{ name: 'dash', url: 'http://127.0.0.1:8050/' }] : [])];
const widths = [[1920,1080],[1440,900],[1366,768],[768,1024],[390,844],[1093,614],[911,512]];
for (const app of apps) for (const lang of ['en','pt-BR']) {
  test(`${app.name} ${lang}: feasible controls and contextual help`, async ({ page, browser }) => {
    test.setTimeout(240000);
    const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${app.url}?lang=${lang}`);
    await expect(page.locator('.start-card span')).toHaveCount(0);
    await expect(page.locator('.start-card')).toHaveCSS('background-color', 'rgb(0, 110, 103)');
    await page.locator('.start-card').click();
    await expect(page.locator('#investment-label,#fixed-period')).toHaveCount(0);
    const outputs = page.locator('.range-control output,.control-heading output');
    await expect(outputs).toHaveText(Array(7).fill('50%'));
    const sliders = () => page.locator('.scenario-panel input[type=range]');
    const current = async (i: number) => Number(await sliders().nth(i).inputValue());
    const set = async (i: number, value: number) => {
      const control = sliders().nth(i); await control.focus();
      if (app.name === 'react') await control.fill(String(value));
      else {
        await control.press('Home');
        await expect.poll(() => current(i)).toBeLessThanOrEqual(value);
        const min = await current(i);
        for (let n = min; n < value; n++) await control.press('ArrowRight');
      }
      await expect.poll(() => current(i)).toBe(value);
    };
    await set(6,4); await sliders().last().press('ArrowLeft'); expect(await current(6)).toBe(4);
    await page.locator('#reset-scenario,.scenario-panel .text-action').first().click();
    await expect(outputs).toHaveText(Array(7).fill('50%'));
    for (const i of [1,3,4,5]) await set(i,0);
    await set(2,70); await set(0,30);
    await sliders().nth(0).press('Home'); await sliders().nth(2).press('Home');
    expect(await current(0)).toBe(30); expect(await current(2)).toBe(70);
    await set(6,10); await sliders().last().press('ArrowLeft'); expect(await current(6)).toBe(10);
    await page.locator('#reset-scenario,.scenario-panel .text-action').first().click();
    // Every live help icon must work by focus and survive overflow containers.
    for (const button of await page.locator('.info-icon:visible').all()) {
      await button.focus(); await expect(page.locator('.context-help')).toBeVisible();
      await expect(page.locator('.context-help')).not.toBeEmpty(); await page.keyboard.press('Escape');
    }
    await page.locator('#apply-comparison,#apply-scenario').click();
    await expect(page.locator('.kpi-matrix table:visible tbody td')).toHaveCount(20, {timeout:90000});
    for (const button of await page.locator('.kpi-matrix .info-icon:visible').all()) {
      await button.focus(); await expect(page.locator('.context-help')).toBeVisible(); await page.keyboard.press('Escape');
    }
    for (const [width,height] of widths) {
      await page.setViewportSize({width,height});
      for (const section of [0,1,2,5]) {
        await page.locator('.main-nav button').nth(section).click();
        if (section === 0) await expect(page.locator('.start-card')).toBeVisible();
        if (section === 1) await expect(page.locator('#simulation-amount')).toBeVisible();
        if (section === 2) {
          const matrix = page.locator('.kpi-matrix');
          await expect(matrix).toBeVisible();
          await expect(matrix.locator('table:visible')).toHaveCount(width < 716 ? 2 : 1);
          await expect(matrix.locator('table:visible tbody td')).toHaveCount(20);
          expect(await matrix.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
          const nav = await page.locator('.main-nav button').evaluateAll(items =>
            items.map(el => Math.round(el.getBoundingClientRect().top)));
          expect(new Set(nav).size).toBe(width < 716 ? 2 : width < 1024 ? 1 : 6);
          const chart = page.locator('.wealth-figure');
          await expect(chart).toBeVisible();
          const area = chart.locator('.nsewdrag');
          await expect(area).toBeVisible();
          await expect.poll(async () => (await area.boundingBox())?.height ?? 0).toBeGreaterThan(140);
          if (width === 390) {
            const labels = chart.locator('.legend .legendtext');
            await expect(labels).toHaveCount(6);
            const rows = await labels.evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().y)));
            expect(new Set(rows).size).toBe(3);
          }
          expect((await matrix.boundingBox())!.y < (await chart.boundingBox())!.y).toBe(width < 716);
        }
        if (section === 1 && app.name === 'dash') { const box=await page.locator('#scenario-panel').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(17);expect(box!.x+box!.width).toBeLessThanOrEqual(width-17); }
        if (section === 5) { await expect(page.locator('.katex').first()).toBeVisible(); await expect(page.locator('.glossary')).toHaveCount(0); }
        await page.screenshot({path:`../dashboard/artifacts/refinements/final-${app.name}-${lang}-${width}-${section}.png`,fullPage:true});
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
      }
      await page.locator('.main-nav button').nth(2).click();
      const icon=page.locator('.kpi-matrix .info-icon:visible').first(); await icon.hover();
      // A queued scroll must not hide help while the same icon is hovered.
      await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
      await expect(page.locator('.context-help')).toBeVisible();
      const box=await page.locator('.context-help').boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(12);expect(box!.x+box!.width).toBeLessThanOrEqual(width-11);
      await page.screenshot({path:`../dashboard/artifacts/refinements/help-${app.name}-${lang}-${width}.png`});
      await page.keyboard.press('Escape');
    }
    const touch=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const mobile=await touch.newPage(); await mobile.goto(`${app.url}?lang=${lang}`);await mobile.locator('.start-card').tap();
    const icon=mobile.locator('.info-icon:visible').first(); await icon.tap(); await expect(mobile.locator('.context-help')).toBeVisible();
    await mobile.screenshot({path:`../dashboard/artifacts/refinements/touch-${app.name}-${lang}.png`});
    await icon.tap(); await expect(mobile.locator('.context-help')).toBeHidden();
    await icon.tap(); await mobile.locator('h1').filter({visible:true}).tap(); await expect(mobile.locator('.context-help')).toBeHidden();
    await touch.close();expect(errors).toEqual([]);
  });
}
