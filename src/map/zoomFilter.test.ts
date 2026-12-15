import { allowZoomGesture } from "./zoomFilter";

describe("allowZoomGesture", () => {
  it("refuses a double-click, so a second tap chooses rather than zooms", () => {
    expect(
      allowZoomGesture({ type: "dblclick", ctrlKey: false, button: 0 }),
    ).toBe(false);
  });

  it("refuses the touchend d3-zoom reroutes a double-tap through", () => {
    expect(allowZoomGesture({ type: "touchend", ctrlKey: false })).toBe(false);
  });

  it("allows a drag, a touch and a wheel", () => {
    expect(
      allowZoomGesture({ type: "mousedown", ctrlKey: false, button: 0 }),
    ).toBe(true);
    expect(allowZoomGesture({ type: "touchstart", ctrlKey: false })).toBe(true);
    expect(allowZoomGesture({ type: "wheel", ctrlKey: false, button: 0 })).toBe(
      true,
    );
  });

  it("keeps the library's refusals: other buttons and ctrl", () => {
    expect(
      allowZoomGesture({ type: "mousedown", ctrlKey: false, button: 2 }),
    ).toBe(false);
    expect(allowZoomGesture({ type: "wheel", ctrlKey: true, button: 0 })).toBe(
      false,
    );
  });
});
