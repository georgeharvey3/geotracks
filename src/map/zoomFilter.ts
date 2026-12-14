/**
 * Which pointer events d3-zoom may turn into a pan or a zoom.
 *
 * This is react-simple-maps' own filter — no right button, no ctrl-wheel — with
 * the double-click zoom taken out. d3-zoom reads two taps inside 500ms as a
 * double-tap, zooms, and cancels the second tap's click. On touch the first tap
 * only arms a country and the second commits it, so that second tap is exactly
 * a double-tap: it zoomed in instead of choosing, and a third tap was needed to
 * choose. Pinch and wheel still zoom.
 *
 * d3-zoom runs its double-click handler for a double-tap too, and asks this
 * filter first with the `touchend` that finished it, which is the only time the
 * filter sees a `touchend`. Both types are refused.
 */
export const allowZoomGesture = (
  event: Pick<MouseEvent, "type" | "ctrlKey"> & { button?: number },
): boolean => {
  if (event.type === "dblclick" || event.type === "touchend") return false;
  return !event.ctrlKey && !event.button;
};
