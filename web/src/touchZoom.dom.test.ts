// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { attachPinchZoom, type ZoomBounds } from "./touchZoom";

class TestPointerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly pointerType: string;

  constructor(type: string, init: MouseEventInit & { pointerId: number; pointerType: string }) {
    super(type, init);
    this.pointerId = init.pointerId;
    this.pointerType = init.pointerType;
  }
}

const bounds: ZoomBounds = {
  x: { min: 0, max: 100 }, y: { min: 0, max: 100 }, xMinSpan: 1, yMinSpan: 1,
};

describe("attachPinchZoom", () => {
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
    const detach = attachPinchZoom({
      container,
      bounds,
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

  it("changes both axes only after a two-finger movement", () => {
    const container = document.createElement("div");
    const applyRanges = vi.fn();
    const detach = attachPinchZoom({
      container,
      bounds,
      getRanges: () => ({ x: bounds.x, y: bounds.y }),
      plotArea: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      applyRanges,
      setDragMode: vi.fn(),
    });
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 1, pointerType: "touch", clientX: 25, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointerdown", { pointerId: 2, pointerType: "touch", clientX: 75, clientY: 50, bubbles: true }));
    container.dispatchEvent(new TestPointerEvent("pointermove", { pointerId: 1, pointerType: "touch", clientX: 0, clientY: 50, bubbles: true, cancelable: true }));
    animationCallback?.(0);
    expect(applyRanges).toHaveBeenCalledTimes(1);
    const ranges = applyRanges.mock.calls[0][0];
    expect(ranges.x.max - ranges.x.min).toBeLessThan(100);
    expect(ranges.y.max - ranges.y.min).toBeLessThan(100);
    detach();
  });
});
