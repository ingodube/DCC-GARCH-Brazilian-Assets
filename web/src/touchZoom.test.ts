import { describe, expect, it } from "vitest";
import { calculatePinchRanges, dateBounds, plotlyRangeUpdate, rangesEqual, type ZoomBounds } from "./touchZoom";

const bounds: ZoomBounds = {
  x: { min: 0, max: 100 },
  y: { min: 0, max: 100 },
  xMinSpan: 1,
  yMinSpan: 1,
};
const area = { left: 0, top: 0, width: 100, height: 100 };
const start = { first: { x: 25, y: 50 }, second: { x: 75, y: 50 } };

describe("calculatePinchRanges", () => {
  it("zooms both axes around the gesture center when fingers spread", () => {
    const result = calculatePinchRanges(
      start,
      { first: { x: 0, y: 50 }, second: { x: 100, y: 50 } },
      { x: bounds.x, y: bounds.y },
      bounds,
      area,
    );
    expect(result.x.min).toBeCloseTo(25);
    expect(result.x.max).toBeCloseTo(75);
    expect(result.y.min).toBeCloseTo(25);
    expect(result.y.max).toBeCloseTo(75);
  });

  it("zooms out to, but never beyond, the complete data range", () => {
    const result = calculatePinchRanges(
      start,
      { first: { x: 37.5, y: 50 }, second: { x: 62.5, y: 50 } },
      { x: bounds.x, y: bounds.y },
      bounds,
      area,
    );
    expect(rangesEqual(result, bounds)).toBe(true);
  });

  it("uses movement of the two-finger center to reposition the view", () => {
    const result = calculatePinchRanges(
      start,
      { first: { x: 10, y: 50 }, second: { x: 110, y: 50 } },
      { x: bounds.x, y: bounds.y },
      bounds,
      area,
    );
    expect(result.x.min).toBeCloseTo(20);
    expect(result.x.max).toBeCloseTo(70);
  });

  it("limits amplification to one hundred times the full span", () => {
    const result = calculatePinchRanges(
      start,
      { first: { x: -2500, y: 50 }, second: { x: 2500, y: 50 } },
      { x: bounds.x, y: bounds.y },
      bounds,
      area,
    );
    expect(result.x.max - result.x.min).toBeCloseTo(1);
    expect(result.y.max - result.y.min).toBeCloseTo(1);
  });
});

describe("dateBounds", () => {
  it("creates a usable date domain even for a single observation", () => {
    const result = dateBounds(["2025-01-02"]);
    expect(result.max).toBeGreaterThan(result.min);
    expect(result.min).toBeLessThan(Date.parse("2025-01-02"));
    expect(result.max).toBeGreaterThan(Date.parse("2025-01-02"));
  });
});

describe("plotlyRangeUpdate", () => {
  it("updates only range leaves so Plotly keeps percentage tick formatting", () => {
    const update = plotlyRangeUpdate(
      { x: { min: Date.parse("2025-03-01"), max: Date.parse("2025-08-01") }, y: { min: 0.04, max: 0.18 } },
      "date",
    );
    expect(update).toEqual({
      "xaxis.range[0]": "2025-03-01T00:00:00.000Z",
      "xaxis.range[1]": "2025-08-01T00:00:00.000Z",
      "xaxis.autorange": false,
      "yaxis.range[0]": 0.04,
      "yaxis.range[1]": 0.18,
      "yaxis.autorange": false,
    });
    expect(update).not.toHaveProperty("xaxis");
    expect(update).not.toHaveProperty("yaxis");
  });
});
