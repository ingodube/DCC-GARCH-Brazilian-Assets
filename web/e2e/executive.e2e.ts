import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const apps=[{name:'react',url:'http://127.0.0.1:4173/DCC-GARCH-Brazilian-Assets/'},...(process.env.TEST_DASH_TOUCH==='1'?[{name:'dash',url:'http://127.0.0.1:8050/'}]:[])];
const widths=[[1920,1080],[1440,900],[1366,768],[768,1024],[390,844],[1093,614],[911,512]];
const directory='../dashboard/artifacts/configuration-flow';
for(const app of apps)for(const language of ['en','pt-BR']){
 const nav=language==='en'?['Home','Settings','Results','Allocation','Risk','Methodology']:['Início','Configurações','Resultados','Alocação','Risco','Metodologia'];
 test(`${app.name} ${language}: configuration-first flow and visual matrix`,async({page,context})=>{
  test.setTimeout(240000);const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.goto(`${app.url}?lang=${language}`);await expect(page.locator('.start-card')).toBeVisible();await expect(page.locator('.kpi-matrix')).toHaveCount(0);await expect(page.locator('.main-nav button').nth(2)).toBeDisabled();
  await page.locator('.start-card').click();const amount=page.locator('#simulation-amount');await expect(amount).toHaveValue(language==='en'?'100,000.00':'100.000,00');await amount.fill(language==='en'?'123,456.78':'123.456,78');await amount.blur();
  await page.locator('#apply-comparison,#apply-scenario').click();await expect(page.locator('.kpi-matrix table:visible tbody td')).toHaveCount(20,{timeout:90000});await expect(page.locator('.simulation table tbody tr')).toHaveCount(4);await expect(page.locator('.executive-summary,.period-note,#simulation-start')).toHaveCount(0);
  for(const [width,height]of widths){await page.setViewportSize({width,height});for(let i=0;i<nav.length;i++){
   await page.locator('.main-nav').getByRole('button',{name:nav[i],exact:true}).click();
   if(i===0)await expect(page.locator('.start-card')).toBeVisible();if(i===1)await expect(amount).toBeVisible();if(i===2)await expect(page.locator('[data-chart-id="wealth-chart"] .js-plotly-plot')).toBeVisible();
   if(i===3)await expect(page.locator('.pielayer:visible')).toHaveCount(4);if(i===4)await expect(page.locator('.heatmaplayer')).toHaveCount(1);if(i===5){await expect(page.locator('.model-math section')).toHaveCount(4);await expect(page.locator('.katex-mathml').first()).toBeAttached();}
   await page.waitForTimeout(150);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await page.screenshot({path:`${directory}/${app.name}-${language}-${width}-${i}.png`,fullPage:true});
  }}
  await page.setViewportSize({width:390,height:844});await page.locator('.main-nav button').last().click();for(const summary of await page.locator('.model-math summary').all())await summary.click();await page.locator('summary').filter({hasText:language==='en'?'Expected returns, optimization and costs':'Retornos esperados, otimização e custos'}).click();await page.screenshot({path:`${directory}/${app.name}-${language}-equations-expanded.png`,fullPage:true});expect(await page.locator('.katex-error').count()).toBe(0);
  await page.locator('.main-nav button').nth(2).click();const [pdf]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:language==='en'?'Download one-page PDF':'Baixar PDF de uma página',exact:true}).click()]);expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);await pdf.saveAs(`${directory}/${app.name}-${language}.pdf`);expect((await readFile(`${directory}/${app.name}-${language}.pdf`)).subarray(0,5).toString()).toBe('%PDF-');
  await page.locator('.main-nav button').nth(1).click();await expect(amount).toHaveValue(language==='en'?'123,456.78':'123.456,78');await amount.fill('200000');await amount.blur();await page.getByRole('button',{name:language==='en'?'Português':'English',exact:true}).click();await expect(amount).toHaveValue(language==='en'?'200.000,00':'200,000.00');
  await page.locator('.main-nav button').nth(2).click();await page.getByRole('button',{name:language==='en'?'Copiar link com filtros':'Copy filtered link',exact:true}).click();await expect(page.getByRole('status').filter({hasText:language==='en'?'Link copiado':'Link copied'})).toBeVisible();const link=await page.evaluate(()=>navigator.clipboard.readText());expect(JSON.parse(new URL(link).searchParams.get('view')!).amount).toBe(123456.78);expect(errors).toEqual([]);
 });
 test(`${app.name} ${language}: shared settings require review`,async({page})=>{
  test.setTimeout(120000);const config={frequency:'Mensal',mean_id:'BL_moderado_liquidez',cost_scenario:'base',asset_cap:.25,class_caps:{Acao:.6,'ETF bolsa':.3,FII:.25,'ETF renda fixa':.25,Cambio:.2,Cripto:0}};
  const view={amount:123456.78,start:'2025-06-02',model:'aDCC-GJR-GARCH',assets:['Vale','Ibovespa','BTG Logistica','IMAB11','Dolar','Bitcoin'],step:6};const query=new URLSearchParams({v:'1',lang:language,page:'risk',config:JSON.stringify(config),view:JSON.stringify(view)});
  await page.goto(`${app.url}?${query}`);await expect(page.locator('#simulation-amount')).toHaveValue(language==='en'?'123,456.78':'123.456,78');await expect(page.locator('.main-nav button').nth(1)).toHaveClass(/active/);await expect(page.locator('.kpi-matrix')).toHaveCount(0);
  await page.locator('#apply-comparison,#apply-scenario').click();await expect(page.locator('.kpi-matrix table:visible tbody td')).toHaveCount(20,{timeout:90000});const original=await page.locator('.kpi-matrix').textContent();await page.locator('.main-nav button').nth(4).click();await expect(page.locator('.inline-controls output')).toHaveAttribute('data-date','2025-07-01');
  await page.locator('.main-nav button').nth(1).click();await page.locator('#simulation-amount').fill('0');await page.locator('#apply-comparison,#apply-scenario').click();await expect(page.locator('.scenario-message')).not.toBeEmpty({timeout:30000});await page.locator('.main-nav button').nth(2).click();await expect(page.locator('.kpi-matrix')).toHaveText(original);
 });
}
