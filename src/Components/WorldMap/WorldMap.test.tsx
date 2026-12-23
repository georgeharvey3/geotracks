import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "@mui/material/styles";
import { render, screen, fireEvent } from "../../test-utils";
import userEvent from "@testing-library/user-event";

import theme from "../../theme";
import { countryFeatures } from "../../map/geography";
import WorldMap from "./WorldMap";
import { distanceStepFill } from "../../helpers/distanceStep";
import { setHoverCapability } from "../../test/hoverCapability";
import { zoomTo } from "../../test/panZoomFake";
import { Guess } from "../../types";

vi.mock("./PanZoomGroup", async () => ({
  default: (await import("../../test/panZoomFake")).default,
}));

// The map's clickable target for a country: its polygon, or — for a straggler
// like Monaco — its point-marker.
const target = (name: string) => screen.getByLabelText(name);
const stateOf = (name: string) => target(name).getAttribute("data-guess-state");
const fillOf = (name: string) => target(name).getAttribute("fill");

const wrong = (country: string, distance: number): Guess => ({
  country,
  correct: false,
  distance,
});

let onCommit: ReturnType<typeof vi.fn>;

function renderMap(props: Partial<React.ComponentProps<typeof WorldMap>> = {}) {
  return render(
    <WorldMap
      guesses={[]}
      answer="Brazil"
      finished={false}
      onCommit={onCommit}
      {...props}
    />,
  );
}

beforeEach(() => {
  onCommit = vi.fn();
});

describe("WorldMap", () => {
  describe("targets", () => {
    it("draws a polygon for a mapped country and a point-marker for a straggler", () => {
      renderMap();

      expect(target("France").tagName).toBe("path");
      expect(target("France")).toHaveAttribute("d");
      expect(target("Monaco").tagName).toBe("circle");
    });
  });

  describe("commit-on-click with a hovering pointer", () => {
    it("commits a country on a single click", async () => {
      renderMap();

      await userEvent.click(target("France"));

      expect(onCommit).toHaveBeenCalledWith("France");
    });

    it("commits a straggler from its point-marker", async () => {
      renderMap();

      await userEvent.click(target("Monaco"));

      expect(onCommit).toHaveBeenCalledWith("Monaco");
    });

    it("shows the country name on hover and hides it again", () => {
      renderMap();

      fireEvent.mouseEnter(target("France"));
      expect(screen.getByText("France")).toBeInTheDocument();

      fireEvent.mouseLeave(target("France"));
      expect(screen.queryByText("France")).not.toBeInTheDocument();
    });
  });

  describe("commit-on-click on touch", () => {
    beforeEach(() => setHoverCapability(false));

    it("arms a country on the first tap and commits on the second", async () => {
      renderMap();

      await userEvent.click(target("France"));
      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByText("France")).toBeInTheDocument();

      await userEvent.click(target("France"));
      expect(onCommit).toHaveBeenCalledWith("France");
    });

    it("moves the preview when a different country is tapped", async () => {
      renderMap();

      await userEvent.click(target("France"));
      await userEvent.click(target("Brazil"));

      expect(onCommit).not.toHaveBeenCalled();
      expect(screen.getByText("Brazil")).toBeInTheDocument();
      expect(screen.queryByText("France")).not.toBeInTheDocument();

      await userEvent.click(target("Brazil"));
      expect(onCommit).toHaveBeenCalledWith("Brazil");
    });

    it("forgets an armed country when the round ends", async () => {
      const { rerender } = renderMap();

      await userEvent.click(target("France"));
      rerender(
        <WorldMap
          guesses={[wrong("France", 8000)]}
          answer="Brazil"
          finished={true}
          onCommit={onCommit}
        />,
      );
      rerender(
        <WorldMap
          guesses={[]}
          answer="Peru"
          finished={false}
          onCommit={onCommit}
        />,
      );

      // Next round: the first tap must arm again, not commit.
      await userEvent.click(target("France"));
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("arms a straggler's point-marker the same way", async () => {
      renderMap();

      await userEvent.click(target("Monaco"));
      expect(onCommit).not.toHaveBeenCalled();

      await userEvent.click(target("Monaco"));
      expect(onCommit).toHaveBeenCalledWith("Monaco");
    });
  });

  describe("marking guesses", () => {
    const guesses = [wrong("France", 8000), wrong("Peru", 1200)];

    it("fills each wrong guess with its distance step and labels the distance", () => {
      renderMap({ guesses });

      expect(fillOf("France")).toBe(distanceStepFill(8000));
      expect(fillOf("Peru")).toBe(distanceStepFill(1200));
      expect(fillOf("France")).not.toBe(fillOf("Peru"));
      expect(screen.getByText("8,000 km")).toBeInTheDocument();
      expect(screen.getByText("1,200 km")).toBeInTheDocument();
    });

    it("says borders for a guess that shares a border with the answer", () => {
      renderMap({ guesses: [wrong("Colombia", 0)] });

      expect(screen.getByText("borders")).toBeInTheDocument();
    });

    it("points no arrow anywhere", () => {
      const { container } = renderMap({ guesses });

      expect(
        container.querySelector("[data-testid^='map-hint-arrow']"),
      ).toBeNull();
    });

    it("keeps every guess of the round marked", () => {
      renderMap({ guesses });

      expect(stateOf("France")).toBe("wrong");
      expect(stateOf("Peru")).toBe("wrong");
    });
  });

  describe("zooming", () => {
    // The scale wrapper each marker sits in: the map cancels the zoom out of it
    // so the furniture keeps its on-screen size.
    const scaleOf = (element: Element) =>
      element.parentElement?.getAttribute("transform");

    it("keeps distance chips and point-markers the same size on screen", () => {
      renderMap({ guesses: [wrong("France", 8000)] });

      const chip = () =>
        screen.getByTestId("map-distance-FR").getAttribute("transform");
      expect(chip()).toBe("scale(1)");
      expect(scaleOf(target("Monaco"))).toBe("scale(1)");

      zoomTo(4);

      expect(chip()).toBe("scale(0.25)");
      expect(scaleOf(target("Monaco"))).toBe("scale(0.25)");
    });

    it("keeps country outlines hairline-thin as the map zooms in", () => {
      renderMap();
      const widthAtRest = Number(target("France").getAttribute("stroke-width"));

      zoomTo(4);

      expect(Number(target("France").getAttribute("stroke-width"))).toBeCloseTo(
        widthAtRest / 4,
      );
    });
  });

  // The map moves for the player only to show them something they cannot see.
  describe("what it brings into sight", () => {
    const focus = () => screen.getByTestId("pan-zoom").dataset.focus;
    const board = (props: Partial<React.ComponentProps<typeof WorldMap>>) => (
      <WorldMap
        guesses={[]}
        answer="Brazil"
        finished={false}
        onCommit={onCommit}
        {...props}
      />
    );

    it("shows a typed guess, and then the missed answer", () => {
      const { rerender } = render(board({}));
      expect(focus()).toBeUndefined();

      rerender(board({ guesses: [wrong("France", 8000)] }));
      expect(focus()).toBe("FR");

      rerender(board({ guesses: [wrong("France", 8000)], finished: true }));
      expect(focus()).toBe("BR");
    });

    it("stays put for a guess made on the map itself", () => {
      setHoverCapability(true);
      const { rerender } = render(board({}));
      fireEvent.click(target("Peru"));
      rerender(board({ guesses: [wrong("Peru", 0)] }));
      expect(focus()).toBeUndefined();

      // The next round starts afresh: Peru typed is not Peru tapped.
      rerender(board({}));
      rerender(board({ guesses: [wrong("Peru", 0)] }));
      expect(focus()).toBe("PE");
    });
  });

  describe("answer reveal", () => {
    it("fills the answered country on a correct guess", () => {
      renderMap({
        guesses: [{ country: "Brazil", correct: true }],
        finished: true,
      });

      expect(stateOf("Brazil")).toBe("correct");
    });

    it("highlights the answer when the attempts run out", () => {
      renderMap({ guesses: [wrong("France", 8000)], finished: true });

      expect(stateOf("Brazil")).toBe("answer");
      expect(stateOf("France")).toBe("wrong");
      expect(screen.getByTestId("map-answer-pulse")).toBeInTheDocument();
    });

    it("draws no pulse when the player named the answer", () => {
      renderMap({
        guesses: [{ country: "Brazil", correct: true }],
        finished: true,
      });

      expect(screen.queryByTestId("map-answer-pulse")).not.toBeInTheDocument();
    });

    it("stops accepting guesses once the round has finished", async () => {
      renderMap({ guesses: [wrong("France", 8000)], finished: true });

      await userEvent.click(target("Australia"));

      expect(onCommit).not.toHaveBeenCalled();
    });

    it("stops previewing countries once the round has finished", () => {
      renderMap({ guesses: [wrong("France", 8000)], finished: true });

      fireEvent.mouseEnter(target("Australia"));

      expect(screen.queryByText("Australia")).not.toBeInTheDocument();
    });
  });

  // The menu stands on this same map under a black veil, so the way in is that
  // veil coming off — never a fade, which would draw the map at less than full
  // opacity and show the cream page underneath as a white flash.
  it("arrives by lifting the night off the map, and never stays under it", async () => {
    renderMap();
    await screen.findByLabelText("France");

    const veil = screen.getByTestId("map-veil");
    expect(veil).toHaveClass("veil-lift");
    // Its resting state is gone rather than dark: if the animation never runs —
    // reduced motion, or a browser without it — the map is revealed, not lost.
    expect(veil).toHaveStyle({ opacity: "0" });
  });

  // A map that arrives empty and fills in on the next commit is a map that
  // blinks the whole world out on the way into a screen, which is what
  // react-simple-maps' own <Geographies> did — it expands the TopoJSON in an
  // effect. Static rendering is the only way to see a first render on its own,
  // since Testing Library flushes effects before it hands anything back.
  it("draws every country in its first render, before any effect has run", () => {
    // Static rendering warns that the map's layout effects won't run, which is
    // the whole point of rendering it this way.
    const warnings = vi.spyOn(console, "error").mockImplementation(() => {});
    const markup = renderToStaticMarkup(
      <ThemeProvider theme={theme}>
        <WorldMap
          guesses={[]}
          answer="Brazil"
          finished={false}
          onCommit={vi.fn()}
        />
      </ThemeProvider>,
    );
    warnings.mockRestore();

    const drawn = markup.match(/class="rsm-geography/g) ?? [];
    expect(countryFeatures.length).toBeGreaterThan(200);
    expect(drawn).toHaveLength(countryFeatures.length);
  });
});
