import { expect, test, type CDPSession, type Page } from "@playwright/test";

test.beforeEach(()=>test.setTimeout(120000));

interface Point {
  x: number;
  y: number;
  id: number;
}

interface AxisRanges {
  x: [number, number];
  y: [number, number];
}

async function dispatchTouch(
  client: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd",
  points: Point[],
): Promise<void> {
  await client.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((point) => ({
      x: point.x,
      y: point.y,
      id: point.id,
      radiusX: 2,
      radiusY: 2,
      force: 1,
    })),
  });
}

async function ranges(page: Page, chartId = "wealth-chart"): Promise<AxisRanges> {
  return page.locator(`[data-chart-id="${chartId}"] .js-plotly-plot`).evaluate((element) => {
    const layout = (element as HTMLElement & {
      _fullLayout: { xaxis: { range: Array<number | string> }; yaxis: { range: number[] } };
    })._fullLayout;
    return {
      x: layout.xaxis.range.map((value) => typeof value === "number" ? value : Date.parse(value)) as [number, number],
      y: [...layout.yaxis.range] as [number, number],
    };
  });
}

const apps = [
  { name: "React", baseUrl: "?lang=" },
  ...(process.env.TEST_DASH_TOUCH === "1" ? [{ name: "Dash", baseUrl: "http://127.0.0.1:8050/?lang=" }] : []),
];
const implementations = apps.flatMap((app) => ["en", "pt-BR"].map((locale) => ({
  name: `${app.name} ${locale}`,
  artifactName: `${app.name.toLowerCase()}-${locale.toLowerCase()}`,
  url: `${app.baseUrl}${locale}`,
})));
const visualViewports = [
  { name: "1920x1080", width: 1920, height: 1080 },
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1366x768", width: 1366, height: 768 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "1366x768 at 125%", width: 1093, height: 614 },
  { name: "1366x768 at 150%", width: 911, height: 512 },
];

for (const implementation of implementations) {
  test(`${implementation.name}: one-finger vertical movement remains native page scrolling`, async ({ page, context }) => {
    await page.goto(implementation.url);
    await page.locator(".start-card").click();
    await page.locator("#apply-comparison, #apply-scenario").click();
    await expect(page.locator(".kpi-matrix")).toBeVisible({timeout:30000});
    const plot = page.locator('[data-chart-id="wealth-chart"] .nsewdrag');
    await expect(plot).toBeVisible();
    await plot.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    const scrollBox = await plot.boundingBox();
    expect(scrollBox).not.toBeNull();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const scrollMaximum = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    const moveDown = scrollBefore > Math.max(50, scrollMaximum * 0.1);
    await dispatchTouch(client, "touchStart", [{ id: 1, x: scrollBox!.x + scrollBox!.width * 0.5, y: scrollBox!.y + scrollBox!.height * 0.45 }]);
    await dispatchTouch(client, "touchMove", [{
      id: 1,
      x: scrollBox!.x + scrollBox!.width * 0.5,
      y: scrollBox!.y + scrollBox!.height * (moveDown ? 0.75 : 0.15),
    }]);
    await dispatchTouch(client, "touchEnd", []);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 3_000 }).not.toBe(scrollBefore);
  });

  test(`${implementation.name}: pinch, horizontal navigation and unified inspection coexist on a real touch stream`, async ({ page, context }) => {
    await page.goto(implementation.url);
    await page.locator(".start-card").click();
    await page.locator("#apply-comparison, #apply-scenario").click();
    await expect(page.locator(".kpi-matrix")).toBeVisible({timeout:30000});
    const plot = page.locator('[data-chart-id="wealth-chart"] .nsewdrag');
    await expect(plot).toBeVisible();
    await plot.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(100);
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  const box = await plot.boundingBox();
  expect(box).not.toBeNull();
  const area = box!;

  const initial = await ranges(page);
  const y = area.y + area.height * 0.5;
  await dispatchTouch(client, "touchStart", [
    { id: 2, x: area.x + area.width * 0.4, y },
    { id: 3, x: area.x + area.width * 0.6, y },
  ]);
  await dispatchTouch(client, "touchMove", [
    { id: 2, x: area.x + area.width * 0.2, y },
    { id: 3, x: area.x + area.width * 0.8, y },
  ]);
  await page.waitForTimeout(50);
  await dispatchTouch(client, "touchEnd", []);
  const resetControl = page.locator('[data-chart-id="wealth-chart"] .zoom-reset');
  await expect(resetControl).toBeVisible();
  const resetBox = await resetControl.boundingBox();
  const viewport = page.viewportSize();
  expect(resetBox).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(resetBox!.x).toBeGreaterThanOrEqual(0);
  expect(resetBox!.x + resetBox!.width).toBeLessThanOrEqual(viewport!.width);

  const zoomed = await ranges(page);
  expect(zoomed.x[1] - zoomed.x[0]).toBeLessThan(initial.x[1] - initial.x[0]);
  expect(zoomed.y[1] - zoomed.y[0]).toBeLessThan(initial.y[1] - initial.y[0]);
  const yTicks = await page.locator('[data-chart-id="wealth-chart"] .ytick text').allTextContents();
  expect(yTicks.length).toBeGreaterThan(2);
  expect(yTicks.every((tick) => tick.endsWith("%"))).toBe(true);
  if (process.env.CAPTURE_GESTURE_ARTIFACTS === "1") {
    await page.screenshot({ path: `../dashboard/artifacts/touch-pinch-${implementation.artifactName}-390x844.png` });
  }

  await page.waitForTimeout(400);
  await dispatchTouch(client, "touchStart", [
    { id: 4, x: area.x + area.width * 0.3, y },
    { id: 5, x: area.x + area.width * 0.7, y },
  ]);
  await dispatchTouch(client, "touchMove", [
    { id: 4, x: area.x + area.width * 0.2, y },
    { id: 5, x: area.x + area.width * 0.6, y },
  ]);
  await page.waitForTimeout(50);
  await dispatchTouch(client, "touchEnd", []);
  const translated = await ranges(page);
  const zoomedSpan = zoomed.x[1] - zoomed.x[0];
  const translatedSpan = translated.x[1] - translated.x[0];
  expect(Math.abs(translatedSpan - zoomedSpan) / zoomedSpan).toBeLessThan(1e-5);
  expect(translated.x[0]).toBeGreaterThan(zoomed.x[0]);
  expect(translated.y[0]).toBeCloseTo(zoomed.y[0]);
  expect(translated.y[1]).toBeCloseTo(zoomed.y[1]);

  await page.waitForTimeout(400);
  await dispatchTouch(client, "touchStart", [
    { id: 6, x: area.x + area.width * 0.2, y },
    { id: 7, x: area.x + area.width * 0.8, y },
  ]);
  await dispatchTouch(client, "touchMove", [
    { id: 6, x: area.x + area.width * 0.35, y },
    { id: 7, x: area.x + area.width * 0.65, y },
  ]);
  await page.waitForTimeout(50);
  await dispatchTouch(client, "touchEnd", []);
  const compressed = await ranges(page);
  expect(compressed.x[1] - compressed.x[0]).toBeGreaterThan(translated.x[1] - translated.x[0]);
  expect(compressed.y[1] - compressed.y[0]).toBeGreaterThan(translated.y[1] - translated.y[0]);

  await page.waitForTimeout(400);
  await dispatchTouch(client, "touchStart", [{ id: 8, x: area.x + area.width * 0.65, y }]);
  await dispatchTouch(client, "touchMove", [{ id: 8, x: area.x + area.width * 0.45, y }]);
  await page.waitForTimeout(50);
  await dispatchTouch(client, "touchEnd", []);
  const panned = await ranges(page);
  expect(panned.x[0]).toBeGreaterThan(compressed.x[0]);
  expect(panned.y[0]).toBeCloseTo(compressed.y[0]);
  expect(panned.y[1]).toBeCloseTo(compressed.y[1]);

  await page.waitForTimeout(400);
  await dispatchTouch(client, "touchStart", [{ id: 9, x: area.x + area.width * 0.5, y }]);
  await dispatchTouch(client, "touchEnd", []);
  await expect(page.locator('[data-chart-id="wealth-chart"] .hoverlayer')).toContainText("Markowitz");
  await expect(page.locator('[data-chart-id="wealth-chart"] .hoverlayer')).toContainText("IPCA+6%");

  await page.waitForTimeout(400);
  // The synthetic mouse event following a touch must not undo the zoom or hide the reading.
  await expect(page.locator('[data-chart-id="wealth-chart"] .hoverlayer')).toContainText("Markowitz");
  const layer = page.locator('[data-chart-id="wealth-chart"] .hoverlayer');
  for (const name of ["Markowitz", "DCC-GARCH", "aDCC-EGARCH", "aDCC-GJR-GARCH", "CDI", "IPCA+6%"]) {
    expect((await layer.textContent())!.split(name)).toHaveLength(2);
  }
  await expect(layer.locator('.hovertext')).toHaveCount(0);
  expect(await ranges(page)).toEqual(panned);
  if (process.env.CAPTURE_GESTURE_ARTIFACTS === "1") {
    await page.screenshot({ path: `../dashboard/artifacts/inspect-${implementation.artifactName}.png`, scale: "css" });
  }
  await dispatchTouch(client, "touchStart", [
    { id: 10, x: area.x + area.width * 0.2, y },
    { id: 11, x: area.x + area.width * 0.8, y },
  ]);
  await dispatchTouch(client, "touchMove", [
    { id: 10, x: area.x + area.width * 0.49, y },
    { id: 11, x: area.x + area.width * 0.51, y },
  ]);
  await page.waitForTimeout(50);
  await dispatchTouch(client, "touchEnd", []);
  const restored = await ranges(page);
  expect(Math.abs(restored.x[0] - initial.x[0])).toBeLessThan(1);
  expect(Math.abs(restored.x[1] - initial.x[1])).toBeLessThan(1);
  expect(restored.y[0]).toBeCloseTo(initial.y[0], 12);
  expect(restored.y[1]).toBeCloseTo(initial.y[1], 12);
  await expect(resetControl).toBeHidden();
  });

  test(`${implementation.name}: other Cartesian charts ignore touchscreen pinch`, async ({ page, context }) => {
    await page.goto(implementation.url);
    await page.locator(".start-card").click();
    await page.locator("#apply-comparison, #apply-scenario").click();
    await expect(page.locator(".kpi-matrix")).toBeVisible({timeout:30000});

    const plot = page.locator('[data-chart-id="performance-chart"] .nsewdrag');
    await expect(plot).toBeVisible();
    await plot.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const box = await plot.boundingBox();
    expect(box).not.toBeNull();
    const area = box!;
    const initial = await ranges(page, "performance-chart");
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
    const y = area.y + area.height * 0.5;
    await dispatchTouch(client, "touchStart", [
      { id: 20, x: area.x + area.width * 0.4, y },
      { id: 21, x: area.x + area.width * 0.6, y },
    ]);
    await dispatchTouch(client, "touchMove", [
      { id: 20, x: area.x + area.width * 0.2, y },
      { id: 21, x: area.x + area.width * 0.8, y },
    ]);
    await page.waitForTimeout(50);
    await dispatchTouch(client, "touchEnd", []);
    const after = await ranges(page, "performance-chart");
    expect(after).toEqual(initial);
    await expect(page.locator('[data-chart-id="performance-chart"] .zoom-reset')).toBeHidden();
  });

  test(`${implementation.name}: cumulative-return layout remains contained across the visual matrix`, async ({ page }) => {
    for (const viewport of visualViewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(implementation.url);
    await page.locator(".start-card").click();
    await page.locator("#apply-comparison, #apply-scenario").click();
    await expect(page.locator(".kpi-matrix")).toBeVisible({timeout:30000});
      const plot = page.locator('[data-chart-id="wealth-chart"] .js-plotly-plot');
      await expect(plot, viewport.name).toBeVisible();
      const containment = await page.evaluate(() => {
        const root = document.documentElement;
        const chart = document.querySelector<HTMLElement>('[data-chart-id="wealth-chart"]');
        const rectangle = chart?.getBoundingClientRect();
        return {
          documentWidth: root.scrollWidth,
          viewportWidth: root.clientWidth,
          chartLeft: rectangle?.left ?? -1,
          chartRight: rectangle?.right ?? Number.POSITIVE_INFINITY,
        };
      });
      expect(containment.documentWidth, viewport.name).toBeLessThanOrEqual(containment.viewportWidth + 1);
      expect(containment.chartLeft, viewport.name).toBeGreaterThanOrEqual(-8);
      expect(containment.chartRight, viewport.name).toBeLessThanOrEqual(containment.viewportWidth + 8);
      const yTicks = await page.locator('[data-chart-id="wealth-chart"] .ytick text').allTextContents();
      expect(yTicks.length, viewport.name).toBeGreaterThan(2);
      expect(yTicks.every((tick) => tick.endsWith("%")), viewport.name).toBe(true);
    }
  });
}
