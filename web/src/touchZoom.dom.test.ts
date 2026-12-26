// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachTouchInteractions, type ZoomBounds } from "./touchZoom";

class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;

  constructor(type: string, init: MouseEventInit & { pointerId: number; pointerType: string }) {
    super(type, init);
    this.pointerId = init.pointerId;
    this.pointerType = init.pointerType;
  }
}

interface TestTouchPoint {
  identifier: number;
  clientX: number;
  clientY: number;
}

function dispatchTouch(
  container: HTMLElement,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  touches: TestTouchPoint[],
  changedTouches: TestTouchPoint[] = touches,
): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    touches: { value: touches },
    changedTouches: { value: changedTouches },
  });
  container.dispatchEvent(event);
  return event;
}

const bounds: ZoomBounds = {
  x: { min: 0, max: 100 }, y: { min: 0, max: 100 }, xMinSpan: 1, yMinSpan: 1,
};

describe("attachTouchInteractions", () => {
  let animationCallback: FrameRequestCallback | null;

  beforeEach(() => {
    Object.defineProperty(window, "PointerEvent", { value: TestPointerEvent, configurable: true });
    animationCallback = null;
    window.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      animationCallback = callback;
      return 1;
    });
    window.cancelAnimationFrame = vi.fn();
  });

  it("allows a one-finger movement without changing chart ranges", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 25, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 10, clientY: 50, bubbles: true, cancelable: true }));
    expect(applyRanges).not.toHaveBeenCalled();
    detach();
  });

  it("uses Touch Events for a two-finger pinch when Pointer Events are also supported", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    const start = [
      { identifier: 1, clientX: 25, clientY: 50 },
      { identifier: 2, clientX: 75, clientY: 50 },
    ];
    const touchStart = dispatchTouch(container, "touchstart", start);
    const touchMove = dispatchTouch(container, "touchmove", [
      { identifier: 1, clientX: 0, clientY: 50 },
      { identifier: 2, clientX: 100, clientY: 50 },
    ]);
    animationCallback?.(0);
    expect(touchStart.defaultPrevented).toBe(true);
    expect(touchMove.defaultPrevented).toBe(true);
    expect(applyRanges).toHaveBeenCalledTimes(1);
    const ranges = applyRanges.mock.calls[0][0];
    expect(ranges.x.max - ranges.x.min).toBeLessThan(100);
    expect(ranges.y.max - ranges.y.min).toBeLessThan(100);
    detach();
  });

  it("does not apply duplicate Pointer Event updates during a Touch Event pinch", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 25, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 75, clientY: 50, bubbles: true }));
    dispatchTouch(container, "touchstart", [
      { identifier: 1, clientX: 25, clientY: 50 },
      { identifier: 2, clientX: 75, clientY: 50 },
    ]);
    container.dispatchEvent(new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 0, clientY: 50, bubbles: true, cancelable: true }));
    dispatchTouch(container, "touchmove", [
      { identifier: 1, clientX: 0, clientY: 50 },
      { identifier: 2, clientX: 100, clientY: 50 },
    ]);
    animationCallback?.(0);
    expect(applyRanges).toHaveBeenCalledTimes(1);
    detach();
  });

  it("does not zoom when touchscreen interaction is not explicitly enabled", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "none",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    dispatchTouch(container, "touchstart", [
      { identifier: 1, clientX: 25, clientY: 50 },
      { identifier: 2, clientX: 75, clientY: 50 },
    ]);
    const move = dispatchTouch(container, "touchmove", [
      { identifier: 1, clientX: 0, clientY: 50 },
      { identifier: 2, clientX: 100, clientY: 50 },
    ]);
    animationCallback?.(0);
    expect(move.defaultPrevented).toBe(false);
    expect(applyRanges).not.toHaveBeenCalled();
    detach();
  });

  it("starts a pinch only when both fingers are inside the Cartesian plot area", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 20, top: 20, width: 60, height: 60 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    const start = dispatchTouch(container, "touchstart", [
      { identifier: 1, clientX: 30, clientY: 50 },
      { identifier: 2, clientX: 90, clientY: 50 },
    ]);
    dispatchTouch(container, "touchmove", [
      { identifier: 1, clientX: 20, clientY: 50 },
      { identifier: 2, clientX: 100, clientY: 50 },
    ]);
    animationCallback?.(0);
    expect(start.defaultPrevented).toBe(false);
    expect(applyRanges).not.toHaveBeenCalled();
    detach();
  });

  it("keeps the Touch Event pinch alive after the browser cancels Pointer Events", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 25, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 75, clientY: 50, bubbles: true }));
    dispatchTouch(container, "touchstart", [
      { identifier: 1, clientX: 25, clientY: 50 },
      { identifier: 2, clientX: 75, clientY: 50 },
    ]);
    container.dispatchEvent(new TestPointerEvent("pointercancel", { pointerId: 1, pointerType: "touch", clientX: 25, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointercancel", { pointerId: 2, pointerType: "touch", clientX: 75, clientY: 50, bubbles: true }));
    dispatchTouch(container, "touchmove", [
      { identifier: 1, clientX: 0, clientY: 50 },
      { identifier: 2, clientX: 100, clientY: 50 },
    ]);
    animationCallback?.(0);
    expect(applyRanges).toHaveBeenCalledTimes(1);
    detach();
  });

  it("selects a time-series point after a tap without changing ranges", () => {
    const container = document.createElement("div");
    const inspectAt = vi.fn();
    const applyRanges = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: { min: 25, max: 75 }, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      inspectAt,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 40, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointerup", { pointerId: 1, pointerType: "touch", clientX: 43, clientY: 53, bubbles: true }));
    animationCallback?.(0);
    expect(inspectAt).toHaveBeenCalledWith({ x: 43, y: 53 });
    expect(applyRanges).not.toHaveBeenCalled();
    detach();
  });

  it("suppresses the duplicate mouse click only on the cumulative chart's drag surface", () => {
    const container = document.createElement("div");
    const surface = document.createElement("div");
    surface.className = "nsewdrag";
    const reset = document.createElement("button");
    container.append(surface, reset);
    for (const interactionMode of ["none", "time-series"] as const) {
      const detach = attachTouchInteractions({
        container, bounds, interactionMode,
        getRanges: () => ({ x: bounds.x, y: bounds.y }),
        plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
        applyRanges: vi.fn(), setDragMode: vi.fn(),
      });
      expect(dispatchTouch(surface, "touchend", []).defaultPrevented).toBe(interactionMode === "time-series");
      expect(dispatchTouch(reset, "touchend", []).defaultPrevented).toBe(false);
      expect(dispatchTouch(surface, "touchcancel", []).defaultPrevented).toBe(false);
      detach();
    }
  });

  it("pans only horizontally after an eight-pixel one-finger drag", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const current = { x: { min: 25, max: 75 }, y: { min: 20, max: 80 } };
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => current,
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      inspectAt: vi.fn(),
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 30, clientY: 54, bubbles: true, cancelable: true }));
    animationCallback?.(0);
    expect(applyRanges).toHaveBeenCalledWith({ x: { min: 35, max: 85 }, y: current.y });
    detach();
  });

  it("leaves a predominantly vertical one-finger movement to page scrolling", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const inspectAt = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: { min: 25, max: 75 }, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      inspectAt,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 50, clientY: 50, bubbles: true }));
    const move = new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 54, clientY: 75, bubbles: true, cancelable: true });
    container.dispatchEvent(move);
    container.dispatchEvent(new TestPointerEvent("pointerup", { pointerId: 1, pointerType: "touch", clientX: 54, clientY: 75, bubbles: true }));
    expect(move.defaultPrevented).toBe(false);
    expect(applyRanges).not.toHaveBeenCalled();
    expect(inspectAt).not.toHaveBeenCalled();
    detach();
  });

  it("does not treat the remaining finger of a pinch as a tap", () => {
    const container = document.createElement("div");
    const inspectAt = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges: vi.fn(),
      inspectAt,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 30, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 70, clientY: 50, bubbles: true }));
    dispatchTouch(container, "touchstart", [
      { identifier: 1, clientX: 30, clientY: 50 },
      { identifier: 2, clientX: 70, clientY: 50 },
    ]);
    dispatchTouch(container, "touchend", [{ identifier: 1, clientX: 30, clientY: 50 }], [{ identifier: 2, clientX: 70, clientY: 50 }]);
    container.dispatchEvent(new TestPointerEvent("pointerup", { pointerId: 2, pointerType: "touch", clientX: 70, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 10, clientY: 50, bubbles: true, cancelable: true }));
    dispatchTouch(container, "touchend", [], [{ identifier: 1, clientX: 10, clientY: 50 }]);
    container.dispatchEvent(new TestPointerEvent("pointerup", { pointerId: 1, pointerType: "touch", clientX: 30, clientY: 50, bubbles: true }));
    animationCallback?.(0);
    expect(inspectAt).not.toHaveBeenCalled();
    detach();
  });

  it("clears a persistent inspection after a touch outside the chart", () => {
    const container = document.createElement("div");
    const outside = document.createElement("button");
    document.body.append(container, outside);
    const clearInspection = vi.fn();
    const detach = attachTouchInteractions({
      container,
      bounds,
      interactionMode: "time-series",
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges: vi.fn(),
      clearInspection,
      setDragMode: vi.fn(),
    });
    outside.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 10, clientY: 10, bubbles: true }));
    expect(clearInspection).toHaveBeenCalledTimes(1);
    detach();
    container.remove();
    outside.remove();
  });
});
