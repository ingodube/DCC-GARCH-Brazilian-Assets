import { describe, expect, it } from "vitest";
import {
  calculateHorizontalPanRanges,
  calculatePinchRanges,
  dateBounds,
  hoverPointsAtX,
  nearestSeriesXValue,
  plotlyRangeUpdate,
  rangesEqual,
  xValueAtScreenPoint,
  type ZoomBounds,
} from "./touchZoom";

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

  it("returns exactly to the captured initial view when fingers close", () => {
    const initialView: ZoomBounds = {
      x: { min: 10, max: 110 },
      y: { min: -0.04, max: 0.26 },
      xMinSpan: 1,
      yMinSpan: 0.003,
    };
    const zoomed = calculatePinchRanges(
      start,
      { first: { x: 0, y: 50 }, second: { x: 100, y: 50 } },
      { x: initialView.x, y: initialView.y },
      initialView,
      area,
    );
    const restored = calculatePinchRanges(
      { first: { x: 20, y: 50 }, second: { x: 80, y: 50 } },
      { first: { x: 47, y: 50 }, second: { x: 53, y: 50 } },
      zoomed,
      initialView,
      area,
    );
    expect(restored).toEqual({ x: initialView.x, y: initialView.y });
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

describe("calculateHorizontalPanRanges", () => {
  const zoomed = { x: { min: 25, max: 75 }, y: { min: 20, max: 80 } };

  it("uses direct manipulation and changes only the horizontal range", () => {
    const left = calculateHorizontalPanRanges({ x: 50, y: 50 }, { x: 30, y: 65 }, zoomed, bounds, area);
    expect(left.x).toEqual({ min: 35, max: 85 });
    expect(left.y).toEqual(zoomed.y);

    const right = calculateHorizontalPanRanges({ x: 50, y: 50 }, { x: 70, y: 35 }, zoomed, bounds, area);
    expect(right.x).toEqual({ min: 15, max: 65 });
    expect(right.y).toEqual(zoomed.y);
  });

  it("stops at the complete data bounds without changing the visible span", () => {
    const result = calculateHorizontalPanRanges({ x: 50, y: 50 }, { x: -100, y: 50 }, zoomed, bounds, area);
    expect(result.x).toEqual({ min: 50, max: 100 });
    expect(result.x.max - result.x.min).toBe(50);
  });

  it("does not move when the complete range is already visible", () => {
    const result = calculateHorizontalPanRanges({ x: 50, y: 50 }, { x: 10, y: 50 }, bounds, bounds, area);
    expect(rangesEqual(result, bounds)).toBe(true);
  });
});

describe("time-series inspection helpers", () => {
  const dates = ["2025-01-02", "2025-01-03", "2025-01-06"];

  it("converts the finger position to the visible horizontal domain", () => {
    expect(xValueAtScreenPoint({ x: 75, y: 10 }, { min: 100, max: 200 }, area)).toBe(175);
  });

  it("selects the nearest observed date and one point from every series", () => {
    const target = Date.parse("2025-01-04");
    const selected = nearestSeriesXValue({ x: dates }, target, "date");
    expect(selected).toBe(Date.parse("2025-01-03"));
    expect(hoverPointsAtX([{ x: dates }, { x: dates }], selected!, "date")).toEqual([
      { curveNumber: 0, pointNumber: 1 },
      { curveNumber: 1, pointNumber: 1 },
    ]);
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
