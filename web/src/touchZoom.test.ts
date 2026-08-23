import { describe, expect, it } from "vitest";
import { calculatePinchRanges, dateBounds, rangesEqual, type ZoomBounds } from "./touchZoom";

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
