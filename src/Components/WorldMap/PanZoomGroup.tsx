import {
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { select } from "d3-selection";
import { zoom, zoomIdentity } from "d3-zoom";
import type { D3ZoomEvent, ZoomBehavior } from "d3-zoom";

import {
  Extent,
  Insets,
  MAX_ZOOM,
  MIN_ZOOM,
  MapViewport,
  View,
  clampView,
  glideScreens,
  glideView,
  keepView,
  viewShowing,
} from "../../map/viewport";
import { allowZoomGesture } from "../../map/zoomFilter";

// A glide's length in ms: a nudge is quick, a crossing gets time to be followed.
const GLIDE_MIN_MS = 450;
const GLIDE_MAX_MS = 1100;
const GLIDE_MS_PER_SCREEN = 350;

// How near the edge of the clear area a country may be and still count as seen,
// in px. Half a distance chip, roughly.
const SEEN_MARGIN = 24;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

interface PanZoomGroupProps {
  viewport: MapViewport;
  /** Told when the zoom changes, and not when the map only pans. */
  onZoom: (zoom: number) => void;
  /**
   * A point the player should be able to see, in the viewBox at zoom 1. When
   * `key` changes and the point is out of sight, the map glides to it; when it
   * is already in sight nothing moves. What it is on mount moves nothing.
   */
  focus?: { key: string; point: [number, number] };
  /** The parts of the map that floating chrome covers. */
  insets: Insets;
  children?: ReactNode;
}

/**
 * Pan and zoom, and the only thing that ever moves the map.
 *
 * It stands in for react-simple-maps' `<ZoomableGroup>`, which sends the map back
 * to 0°, 0° at zoom 1 whenever its size changes after a pan. The portrait tray
 * changes the map's size every time a guess adds a row to it, so every first
 * guess threw the player to the Atlantic. Its `center` prop cannot repair that:
 * it is a longitude and latitude, and the map pans past the edge of the world,
 * where there is neither.
 */
const PanZoomGroup = ({
  viewport,
  onZoom,
  focus,
  insets,
  children,
}: PanZoomGroupProps) => {
  const surfaceRef = useRef<SVGGElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const behaviorRef = useRef<ZoomBehavior<SVGGElement, unknown> | null>(null);
  const viewRef = useRef<View>({ x: 0, y: 0, k: 1 });
  // What the view is expressed in, which lags `viewport` until it is converted.
  const viewportRef = useRef(viewport);
  const latest = useRef({ onZoom, focus, insets });
  useLayoutEffect(() => {
    latest.current = { onZoom, focus, insets };
  });
  const frameRef = useRef<number | null>(null);

  const stopGlide = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  }, []);

  // Through d3-zoom rather than around it, so the next gesture starts from here.
  const moveTo = useCallback(({ x, y, k }: View) => {
    if (!surfaceRef.current || !behaviorRef.current) return;
    behaviorRef.current.transform(
      select<SVGGElement, unknown>(surfaceRef.current),
      zoomIdentity.translate(x, y).scale(k),
    );
  }, []);

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    const behavior = zoom<SVGGElement, unknown>()
      .filter(allowZoomGesture)
      .scaleExtent([MIN_ZOOM, MAX_ZOOM])
      .extent((): Extent => [
        [0, 0],
        [viewportRef.current.width, viewportRef.current.height],
      ])
      .constrain((transform) => {
        const { x, y, k } = clampView(transform, viewportRef.current);
        return zoomIdentity.translate(x, y).scale(k);
      })
      // The player's hand always wins over a glide.
      .on("start", (event: D3ZoomEvent<SVGGElement, unknown>) => {
        if (event.sourceEvent) stopGlide();
      })
      .on("zoom", (event: D3ZoomEvent<SVGGElement, unknown>) => {
        const { x, y, k } = event.transform;
        const zoomed = k !== viewRef.current.k;
        viewRef.current = { x, y, k };
        // Written straight to the node: a pan re-renders nothing.
        worldRef.current?.setAttribute("transform", event.transform.toString());
        if (zoomed) latest.current.onZoom(k);
      });
    behaviorRef.current = behavior;
    const selection = select<SVGGElement, unknown>(surface);
    selection.call(behavior);
    return () => {
      stopGlide();
      selection.on(".zoom", null);
    };
  }, [stopGlide]);

  /** Whether a point is on screen and clear of the floating chrome. */
  const isSeen = useCallback((point: [number, number]) => {
    const { width, height, unit } = viewportRef.current;
    const { x, y, k } = viewRef.current;
    const { insets } = latest.current;
    const left = (x + point[0] * k) * unit;
    const top = (y + point[1] * k) * unit;
    return (
      left >= insets.left + SEEN_MARGIN &&
      left <= width * unit - insets.right - SEEN_MARGIN &&
      top >= insets.top + SEEN_MARGIN &&
      top <= height * unit - insets.bottom - SEEN_MARGIN
    );
  }, []);

  const glideTo = useCallback(
    (point: [number, number]) => {
      stopGlide();
      if (isSeen(point)) return;
      const from = viewRef.current;
      const to = viewShowing(
        from,
        point,
        viewportRef.current,
        latest.current.insets,
      );
      if (window.matchMedia?.(REDUCED_MOTION).matches) {
        moveTo(to);
        return;
      }

      const duration = Math.min(
        GLIDE_MAX_MS,
        GLIDE_MIN_MS +
          GLIDE_MS_PER_SCREEN * glideScreens(from, to, viewportRef.current),
      );
      let startedAt: number | null = null;
      const step = (now: number) => {
        startedAt ??= now;
        const t = Math.min(1, (now - startedAt) / duration);
        frameRef.current = t < 1 ? requestAnimationFrame(step) : null;
        moveTo(glideView(from, to, viewportRef.current, t));
      };
      frameRef.current = requestAnimationFrame(step);
    },
    [isSeen, moveTo, stopGlide],
  );

  // Before paint, so the player never sees the land in the wrong place.
  useLayoutEffect(() => {
    const from = viewportRef.current;
    if (from === viewport) return;
    viewportRef.current = viewport;
    const gliding = frameRef.current !== null;
    stopGlide();
    moveTo(keepView(viewRef.current, from, viewport));
    // The glide was aimed in the old box's units: aim it again.
    if (gliding && latest.current.focus) glideTo(latest.current.focus.point);
  }, [viewport, moveTo, stopGlide, glideTo]);

  const focusKey = focus?.key;
  const focusedRef = useRef(focusKey);
  useEffect(() => {
    if (focusedRef.current === focusKey) return;
    focusedRef.current = focusKey;
    stopGlide();
    if (focusKey === undefined) return;
    // A guess that needs a glide usually grows the tray too. The resize is
    // reported within the next frame, so this looks after it.
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null;
        if (latest.current.focus) glideTo(latest.current.focus.point);
      });
    });
  }, [focusKey, glideTo, stopGlide]);

  return (
    <g ref={surfaceRef}>
      {/* Open sea takes a drag as well as land does. */}
      <rect
        width={viewport.width}
        height={viewport.height}
        fill="transparent"
      />
      <g ref={worldRef} className="rsm-zoomable-group">
        {children}
      </g>
    </g>
  );
};

export default PanZoomGroup;
