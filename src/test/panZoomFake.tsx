import { ReactNode, useEffect } from "react";
import { act } from "@testing-library/react";

/**
 * Stand-in for `<PanZoomGroup>`, which drives pan/zoom with d3-zoom. d3-zoom
 * dereferences `event.view.document` on mousedown and jsdom's synthetic events
 * carry no `view`, so any click on the map would blow up inside d3. Tests swap
 * the wrapper for a plain `<g>`; the rest of the map — the projection, the
 * geographies, the markers — is real.
 *
 * Use it with:
 *
 *   vi.mock("./Components/WorldMap/PanZoomGroup", async () => ({
 *     default: (await import("./test/panZoomFake")).default,
 *   }));
 *
 * The real wrapper reports the zoom level through `onZoom`; the fake hands that
 * callback to `zoomTo()` so a test can drive the zoom without d3. It moves
 * nothing, so it only says which country it was asked to bring into sight.
 * `PanZoomGroup.test.tsx` covers the moving, on the real thing.
 */

let reportZoom: ((zoom: number) => void) | undefined;

/** Report a zoom level to the map under test, as a real gesture would. */
export const zoomTo = (zoom: number) => {
  act(() => reportZoom?.(zoom));
};

interface PanZoomFakeProps {
  children?: ReactNode;
  focus?: { key: string };
  onZoom: (zoom: number) => void;
}

const PanZoomFake = ({ children, focus, onZoom }: PanZoomFakeProps) => {
  useEffect(() => {
    reportZoom = onZoom;
    return () => {
      reportZoom = undefined;
    };
  }, [onZoom]);

  return (
    <g data-testid="pan-zoom" data-focus={focus?.key}>
      {children}
    </g>
  );
};

export default PanZoomFake;
