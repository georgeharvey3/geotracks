import React, {
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Box } from "@mui/material";
import {
  ComposableMap,
  Geography,
  Marker,
  useMapContext,
} from "react-simple-maps";

import PanZoomGroup from "./PanZoomGroup";
import useHasHover from "../../hooks/useHasHover";
import { MAP_FILLS } from "../../map/fills";
import { COLORS, NIGHT_VEIL_OPACITY } from "../../tokens";
import {
  countryCoordinates,
  countryFeatures,
  countryNameByCode,
  polygonCodes,
  stragglerMarkers,
} from "../../map/geography";
import { Insets, mapViewport, projectionFor } from "../../map/viewport";
import { CHROME_CLEARANCE, safeArea } from "../../layout";

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

// The viewBox, the projection and the pan bounds all follow the box the map is
// drawn in: see `src/map/viewport.ts`. Panning goes on until any edge of the
// world is in the middle of the screen, and no further.

// How far above the pointer the hover tooltip floats, in px.
const TOOLTIP_LIFT = 12;

// Sizes of the map's furniture — country outlines and straggler dots — in
// screen units at zoom 1. Everything inside the zoomable group is
// counter-scaled by 1/zoom so these stay put as the player zooms: otherwise
// neighbouring straggler dots merge and any overlay swells to cover whole
// regions.
const BORDER_WIDTH = 0.3;
const MARK_WIDTH = 0.9;
const STRAGGLER_RADIUS = 3.5;
const STRAGGLER_STROKE = 0.75;
const STRAGGLER_MARK_STROKE = 1.5;

const stragglerCodes = new Set(stragglerMarkers.map((marker) => marker.code));

// Which way the veil moves on mount, if it moves at all. The keyframes are in
// `index.css`, next to the other entrances.
const VEIL_ANIMATIONS = {
  none: undefined,
  night: undefined,
  lift: "veil-lift",
  settle: "veil-settle",
} as const;

type MapGeography = { rsmKey: string; id?: string; svgPath: string | null };

/**
 * The countries, drawn in the map's first render.
 *
 * This is react-simple-maps' `<Geographies>` with the flash taken out of it. The
 * library expands the TopoJSON in an effect, so every map it is mounted in shows
 * an empty world for one commit before the shapes appear — on the way into a
 * screen that reads as the whole world blinking out and coming back. The shapes
 * are already expanded (`countryFeatures`); all that is left is projecting them,
 * and the projection is fixed for as long as a map is mounted, so this happens
 * once per map and never again.
 */
const Countries = ({
  children,
}: {
  children: (geographies: MapGeography[]) => ReactNode;
}) => {
  const { path } = useMapContext();
  const geographies = useMemo(
    () =>
      countryFeatures.map((country, index) => ({
        ...country,
        // The key the library gives them, kept so nothing downstream can tell
        // the difference.
        rsmKey: `geo-${index}`,
        svgPath: path(country as never),
      })),
    [path],
  );

  return <g>{children(geographies)}</g>;
};

interface BaseMapProps {
  /**
   * Fill for one country's shape. `code` is undefined for shapes the app has no
   * country for at all; `previewed` is true while the pointer is over it, or
   * while it is the armed target of a tap.
   */
  fillFor: (code: string | undefined, previewed: boolean) => string;
  /** Whether this country may be chosen right now. */
  selectable: (code: string) => boolean;
  /**
   * What the hover tooltip says for a country, or undefined to show none. The
   * country's accessible name is unaffected — that is geography, not preview.
   */
  labelFor: (code: string) => string | undefined;
  /**
   * Touch rule. With `true`, the first tap only arms a country and a second tap
   * on it commits — the guard an irreversible choice deserves. Surfaces with
   * nothing irreversible to protect pass `false` and commit on one tap.
   */
  armOnTouch: boolean;
  onCommit: (countryName: string) => void;
  /**
   * Whether the straggler point-markers are drawn. They exist so that every
   * *guessable* country has a target big enough to hit; a surface that picks
   * nothing has no targets, and the dots are then the only thing on it that
   * reads as UI — a scatter of cream freckles across open ocean, drawn at a
   * constant screen size and so the loudest thing on the map. Defaults to on:
   * a surface has to opt out of being playable, never into it.
   */
  showStragglers?: boolean;
  /**
   * Whether a country carries an emphasis outline, drawn in place of the
   * ordinary hairline border. Every fill a surface marks with is lighter than
   * 3:1 against the land it sits on — the palette's warm end is 1.3:1 — so a
   * fill on its own cannot be what makes a mark visible. The outline does that;
   * the fill is left to carry the meaning. Like `fillFor`, this says nothing
   * about *what* is marked: that stays with the caller (ADR-0003).
   */
  marked?: (code: string) => boolean;
  /**
   * Extra attributes for one country's shape — the handle a surface marks its
   * own state through.
   */
  countryAttributes?: (code: string) => Record<string, string | undefined>;
  /**
   * Drawn inside the zoomable group, on top of the countries. `fixed` is the
   * 1/zoom counter-scale to apply to anything that should keep its on-screen
   * size.
   */
  overlay?: (fixed: number) => ReactNode;
  /**
   * The black veil over the map, and what it does when the map mounts.
   *
   * `night` holds it at full strength: the map at rest in the dark, which is
   * the ground a content page stands on. `lift` starts it there and takes it
   * off — how a map surface arrives, revealing the same world the page before
   * it was standing on rather than fading a new one up over the cream.
   * `settle` is the way back: it starts at nothing and draws the night on.
   * `none` is a map that was never under anything.
   *
   * It is a parameter and not a fact about the map, like
   * `showStragglers`: this component still knows nothing about which surface is
   * calling it (ADR-0003).
   */
  veil?: "none" | "night" | "lift" | "settle";
  /**
   * The country the player should be looking at. When it changes to one that is
   * out of sight, the map glides to it; one already in sight moves nothing, and
   * neither does one just picked on this map, which was under the player's own
   * finger. Leave it out and the map only ever moves when dragged.
   */
  focusCode?: string;
  /** The edges of the map that floating chrome covers, for `focusCode`. */
  insets?: Insets;
}

/**
 * The world map, surface-neutral: it owns how a country is picked and nothing
 * about what picking one means.
 *
 * Everything device-facing lives here — the Equal Earth projection, panning
 * bounded to the world, the 1/zoom counter-scale that holds furniture at a
 * constant on-screen size, straggler point-markers, the hover tooltip, and
 * commit-on-click. What a country looks like, whether it may be chosen, what
 * the tooltip says and anything drawn over the top come from the caller, so
 * this component never has to know which surface is using it (ADR-0003).
 */
const BaseMap = ({ veil = "none", ...props }: BaseMapProps) => {
  const hasHover = useHasHover();
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const [armedCode, setArmedCode] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);
  const frameBoxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // Measured before paint, so the first frame on screen is already the right
  // shape. Where there is nothing to measure (jsdom), the size stays 0 and the
  // viewport falls back to the 800×400 box every map used to have.
  useLayoutEffect(() => {
    const box = frameBoxRef.current;
    if (!box) return;
    const measure = () => {
      const { width, height } = box.getBoundingClientRect();
      setSize((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // Flushed, because the observer runs before paint and a render scheduled
    // from it does not: left to React, one frame shows the old map squeezed
    // into the new box.
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const viewport = useMemo(
    // Every map covers its box, in portrait too: fitting a tall box left a thin
    // strip of world in a band of sea, and the sides covering crops away are
    // reachable now that panning goes past the world's edges.
    () => mapViewport(size.width, size.height, true),
    [size.width, size.height],
  );
  // One projection per viewport: the countries are projected once per change of
  // shape, never per render.
  const projection = useMemo(() => projectionFor(viewport), [viewport]);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const frameRef = useRef<number | null>(null);

  const { focusCode } = props;
  // The country last chosen on this map, for as long as the round it was in.
  const [pickedCode, setPickedCode] = useState<string | null>(null);
  useEffect(() => {
    if (focusCode === undefined) setPickedCode(null);
  }, [focusCode]);
  const focus = useMemo(() => {
    if (focusCode === undefined || focusCode === pickedCode) return undefined;
    const coordinates = countryCoordinates(focusCode);
    const point = coordinates && projection(coordinates);
    return point ? { key: focusCode, point } : undefined;
  }, [focusCode, pickedCode, projection]);

  // Counter-scale for anything that should keep its size on screen.
  const fixed = 1 / zoom;

  // An armed country that stops being selectable — the round ended under it —
  // is forgotten, so it can't commit on its first tap once it comes back.
  const { selectable } = props;
  const armedSelectable = armedCode !== null && selectable(armedCode);
  useEffect(() => {
    if (!armedSelectable) setArmedCode(null);
  }, [armedSelectable]);

  const armOrCommit = (code: string) => {
    if (!props.selectable(code)) return;

    // Touch, where the choice is worth guarding: the first tap only previews
    // the country under the finger.
    if (props.armOnTouch && !hasHover && armedCode !== code) {
      setArmedCode(code);
      return;
    }

    setArmedCode(null);
    setPickedCode(code);
    const name = countryNameByCode(code);
    if (name) props.onCommit(name);
  };

  const handleMouseEnter = (code: string) => {
    if (hasHover) setHoveredCode(code);
  };

  const handleMouseLeave = () => {
    if (hasHover) setHoveredCode(null);
  };

  // The tooltip is moved by writing to its DOM node rather than through state.
  // The pointer moves more often than anything else on this screen — up to a
  // few hundred times a second — and re-rendering for each one would rebuild
  // every country path on the map, hundreds of them, just to shift one label.
  const placeTooltip = useCallback(() => {
    const tooltip = tooltipRef.current;
    const bounds = containerRef.current?.getBoundingClientRect();
    const at = pointerRef.current;
    if (!tooltip || !bounds || !at) return;
    tooltip.style.left = `${at.x - bounds.left}px`;
    tooltip.style.top = `${at.y - bounds.top - TOOLTIP_LIFT}px`;
  }, []);

  // Coalesced to one write per frame: pointer events outrun paint.
  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      placeTooltip();
    });
  };

  // Place it the moment it appears, before paint — otherwise a tooltip shown on
  // mouseenter sits at the map's origin until the next mousemove.
  useLayoutEffect(placeTooltip, [placeTooltip, hoveredCode]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const previewedCode = hoveredCode ?? (armedSelectable ? armedCode : null);
  const previewedLabel = previewedCode
    ? props.labelFor(previewedCode)
    : undefined;

  // The hovered name follows the cursor (positioned by `placeTooltip`); an armed
  // (tapped) name sits at the top of the map, clear of the finger and of the
  // layout's overlay chrome.
  const followsPointer = hoveredCode !== null;
  const labelPosition = followsPointer
    ? { transform: "translate(-50%, -100%)" }
    : {
        left: "50%",
        // Under the overlay chrome, which is itself pushed down by the notch
        // when the app is running installed.
        top: safeArea("top", CHROME_CLEARANCE + 8),
        transform: "translateX(-50%)",
      };

  const isPreviewed = (code: string) => code === previewedCode;

  // A marked country trades its hairline for the emphasis outline, so the mark
  // reads against land it has too little contrast with on its own.
  const { marked } = props;
  const isMarked = (code: string | undefined) =>
    code !== undefined && (marked?.(code) ?? false);

  const interactionStyle = (code: string) => {
    const cursor = props.selectable(code) ? "pointer" : "default";
    return {
      default: { outline: "none", cursor },
      hover: { outline: "none", cursor },
      pressed: { outline: "none", cursor },
    };
  };

  return (
    <Box
      ref={containerRef}
      onMouseMove={hasHover ? handleMouseMove : undefined}
      sx={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        bgcolor: MAP_FILLS.sea,
        touchAction: "none",
        // A pan is a press that then moves, which is exactly the gesture iOS
        // reads as "select this" — and on a touch surface the first tap only
        // arms a country, so the press that arms it is held for a moment by
        // design. Without these, arming Chad raises the callout menu and paints
        // the shape in selection blue.
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      {/* The inset lives on an inner box rather than as padding on the
          container, so the container's box stays the frame the pointer
          coordinates and the tooltip are both measured against. */}
      <Box
        ref={frameBoxRef}
        sx={{
          position: "absolute",
          inset: 0,
        }}
      >
        <ComposableMap
          // The viewBox has the box's own shape, so nothing is cropped by CSS:
          // what d3-zoom thinks is on screen is what is on screen.
          projection={projection as never}
          width={viewport.width}
          height={viewport.height}
          style={{ width: "100%", height: "100%", display: "block" }}
        >
          <PanZoomGroup
            viewport={viewport}
            onZoom={setZoom}
            focus={focus}
            insets={props.insets ?? NO_INSETS}
          >
            <Countries>
              {(geographies) =>
                geographies.map((geo) => {
                  // Undefined for shapes the app has no country for (disputed
                  // territories, and countries missing from countries.json):
                  // they are drawn as background land, but can't be chosen.
                  const code =
                    geo.id !== undefined && polygonCodes.has(geo.id)
                      ? geo.id
                      : undefined;

                  return (
                    <Geography
                      key={geo.rsmKey}
                      geography={geo}
                      tabIndex={-1}
                      fill={props.fillFor(
                        code,
                        code !== undefined && isPreviewed(code),
                      )}
                      stroke={
                        isMarked(code) ? MAP_FILLS.mark : MAP_FILLS.border
                      }
                      strokeWidth={
                        (isMarked(code) ? MARK_WIDTH : BORDER_WIDTH) * fixed
                      }
                      // A straggler's point-marker is its labelled target; the
                      // polygon underneath stays clickable for players who zoom in.
                      aria-label={
                        code !== undefined && !stragglerCodes.has(code)
                          ? countryNameByCode(code)
                          : undefined
                      }
                      {...(code !== undefined
                        ? props.countryAttributes?.(code)
                        : undefined)}
                      onClick={
                        code !== undefined ? () => armOrCommit(code) : undefined
                      }
                      onMouseEnter={
                        code !== undefined
                          ? () => handleMouseEnter(code)
                          : undefined
                      }
                      onMouseLeave={
                        code !== undefined ? handleMouseLeave : undefined
                      }
                      style={
                        code !== undefined ? interactionStyle(code) : undefined
                      }
                    />
                  );
                })
              }
            </Countries>

            {(props.showStragglers ?? true) &&
              stragglerMarkers.map((marker) => (
                <Marker key={marker.code} coordinates={marker.coordinates}>
                  {/* Fixed on-screen size: zooming in separates crowded island
                    dots instead of inflating them into each other. */}
                  <g transform={`scale(${fixed})`}>
                    <circle
                      r={STRAGGLER_RADIUS}
                      tabIndex={-1}
                      fill={props.fillFor(
                        marker.code,
                        isPreviewed(marker.code),
                      )}
                      stroke={
                        isMarked(marker.code)
                          ? MAP_FILLS.mark
                          : MAP_FILLS.border
                      }
                      strokeWidth={
                        isMarked(marker.code)
                          ? STRAGGLER_MARK_STROKE
                          : STRAGGLER_STROKE
                      }
                      aria-label={marker.name}
                      {...props.countryAttributes?.(marker.code)}
                      onClick={() => armOrCommit(marker.code)}
                      onMouseEnter={() => handleMouseEnter(marker.code)}
                      onMouseLeave={handleMouseLeave}
                      style={{
                        cursor: props.selectable(marker.code)
                          ? "pointer"
                          : "default",
                      }}
                    />
                  </g>
                </Marker>
              ))}

            {props.overlay?.(fixed)}
          </PanZoomGroup>
        </ComposableMap>
      </Box>

      {/* Over the map and under everything a surface floats on it — the panel,
          the standings — so the world is what is revealed, not the controls. */}
      {veil !== "none" && (
        <Box
          data-testid="map-veil"
          className={VEIL_ANIMATIONS[veil]}
          sx={{
            position: "absolute",
            inset: 0,
            bgcolor: COLORS.night,
            // Where it comes to rest, which is also where it stays if the
            // animation never runs — reduced motion, or a browser without it.
            opacity: veil === "lift" ? 0 : NIGHT_VEIL_OPACITY,
            pointerEvents: "none",
          }}
        />
      )}

      {previewedLabel && (
        <Box
          // Remounted when the tooltip changes mode, so the coordinates written
          // straight onto the node can't outlive the pointer-following one.
          key={followsPointer ? "pointer" : "armed"}
          ref={followsPointer ? tooltipRef : null}
          sx={{
            position: "absolute",
            px: 1,
            py: 0.25,
            borderRadius: 999,
            bgcolor: "background.paper",
            color: "text.primary",
            border: "1.5px solid",
            borderColor: "text.primary",
            fontSize: "0.8rem",
            fontWeight: 600,
            pointerEvents: "none",
            whiteSpace: "nowrap",
            ...labelPosition,
          }}
        >
          {previewedLabel}
        </Box>
      )}
    </Box>
  );
};

export default BaseMap;
