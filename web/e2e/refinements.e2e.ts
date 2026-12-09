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
    await expect(page.locator('.start-card')).toHaveCSS('background-color', 'rgb(15, 111, 120)');
    await page.locator('.start-card').click();
    await expect(page.locator('#investment-label,#fixed-period')).toHaveCount(0);
    const outputs = page.locator('.range-control output,.control-heading output');
    await expect(outputs).toHaveText(Array(7).fill('50%'));
    const sliders = () => app.name === 'react' ? page.locator('.scenario-panel input[type=range]') : page.locator('.scenario-slider [role=slider]');
    const current = async (i: number) => app.name === 'react' ? Number(await sliders().nth(i).inputValue()) : Number(await sliders().nth(i).getAttribute('aria-valuenow'));
    const set = async (i: number, value: number) => {
      const control = sliders().nth(i); await control.focus();
      if (app.name === 'react') await control.fill(String(value));
      else {
        const min = Number(await control.getAttribute('aria-valuemin'));
        await control.press('Home');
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
    await expect(page.locator('.kpi-matrix tbody tr')).toHaveCount(4, {timeout:90000});
    for (const button of await page.locator('.kpi-matrix .info-icon').all()) {
      await button.focus(); await expect(page.locator('.context-help')).toBeVisible(); await page.keyboard.press('Escape');
    }
    for (const [width,height] of widths) {
      await page.setViewportSize({width,height});
      for (const section of [0,1,2,5]) {
        await page.locator('.main-nav button').nth(section).click();
        if (section === 0) await expect(page.locator('.start-card')).toBeVisible();
        if (section === 1) await expect(page.locator('#simulation-amount')).toBeVisible();
        if (section === 2) await expect(page.locator('.kpi-matrix')).toBeVisible();
        if (section === 1 && app.name === 'dash') { const box=await page.locator('#scenario-panel').boundingBox();expect(box!.x).toBeGreaterThanOrEqual(17);expect(box!.x+box!.width).toBeLessThanOrEqual(width-17); }
        if (section === 5) { await expect(page.locator('.katex').first()).toBeVisible(); await expect(page.locator('.glossary')).toHaveCount(0); }
        await page.screenshot({path:`../dashboard/artifacts/refinements/final-${app.name}-${lang}-${width}-${section}.png`,fullPage:true});
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1)).toBe(true);
      }
      await page.locator('.main-nav button').nth(2).click();
      const icon=page.locator('.kpi-matrix .info-icon').first(); await icon.hover();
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
