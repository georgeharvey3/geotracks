import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render } from "@testing-library/react";

import PanZoomGroup from "./PanZoomGroup";
import { MapViewport, mapViewport } from "../../map/viewport";

// The real thing, driven by d3-zoom. Only a mouse press needs a browser, so
// these move the map with the wheel.
const INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const tall = mapViewport(400, 650, true);
const short = mapViewport(400, 610, true);

type Focus = { key: string; point: [number, number] };

const group = (viewport: MapViewport, focus?: Focus, onZoom = vi.fn()) => (
  <svg>
    <PanZoomGroup
      viewport={viewport}
      onZoom={onZoom}
      insets={INSETS}
      focus={focus}
    >
      <path />
    </PanZoomGroup>
  </svg>
);

const world = (container: HTMLElement) =>
  container.querySelector(".rsm-zoomable-group")!;

const viewOf = (container: HTMLElement) => {
  const [x, y, k] = (
    world(container).getAttribute("transform") ?? "translate(0,0) scale(1)"
  )
    .match(/-?[\d.]+(e-?\d+)?/g)!
    .map(Number);
  return { x: x!, y: y!, k: k! };
};

const wheel = (container: HTMLElement) =>
  act(() => {
    world(container).dispatchEvent(
      new WheelEvent("wheel", {
        deltaY: -500,
        clientX: 300,
        clientY: 100,
        bubbles: true,
        cancelable: true,
      }),
    );
  });

const fakeFrames = () =>
  vi.useFakeTimers({
    toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
  });

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

afterEach(() => vi.useRealTimers());

describe("PanZoomGroup", () => {
  it("does not send the player back to the middle of the world on a resize", () => {
    const onZoom = vi.fn();
    const { container, rerender } = render(group(tall, undefined, onZoom));
    wheel(container);
    const before = viewOf(container);
    expect(before.k).toBeGreaterThan(1);

    rerender(group(short, undefined, onZoom));

    const after = viewOf(container);
    // The same land at the same px, in the shorter box's units.
    expect(after.k * short.scale * short.unit).toBeCloseTo(
      before.k * tall.scale * tall.unit,
    );
    expect(onZoom).toHaveBeenLastCalledWith(expect.closeTo(after.k));
  });

  it("leaves the map alone when the country is already in sight", () => {
    fakeFrames();
    const { container, rerender } = render(group(tall));
    const before = viewOf(container);
    rerender(
      group(tall, { key: "ML", point: [tall.width / 2, tall.height / 2] }),
    );
    advance(3000);
    expect(viewOf(container)).toEqual(before);
  });

  it("glides to a country that is out of sight", () => {
    fakeFrames();
    const { container, rerender } = render(group(tall));
    const point: [number, number] = [tall.width * 1.5, tall.height / 2];
    rerender(group(tall, { key: "JP", point }));
    advance(300);
    const midway = viewOf(container).x;
    expect(midway).toBeLessThan(0);
    advance(3000);

    const { x, k } = viewOf(container);
    expect(x).toBeLessThan(midway);
    expect(x + point[0] * k).toBeLessThan(tall.width);
    expect(x + point[0] * k).toBeGreaterThan(0);
  });

  it("gives the map up to the player's hand in the middle of a glide", () => {
    fakeFrames();
    const { container, rerender } = render(group(tall));
    rerender(
      group(tall, { key: "JP", point: [tall.width * 1.5, tall.height / 2] }),
    );
    advance(300);
    wheel(container);
    const taken = viewOf(container);
    advance(3000);
    expect(viewOf(container)).toEqual(taken);
  });
});
