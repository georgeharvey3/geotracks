import { fireEvent, render, screen } from "../../test-utils";
import userEvent from "@testing-library/user-event";
import RunSummaryStrip from "./RunSummaryStrip";
import { TurnResult } from "../../types";

function turn(overrides: Partial<TurnResult> = {}): TurnResult {
  return {
    song: {
      country: "France",
      link: "https://open.spotify.com/track/abc",
      album: "Test Album",
      trackTitle: "Test Track",
      artistName: "Test Artist",
    },
    outcome: "named-first",
    attempts: 1,
    points: 150,
    ...overrides,
  };
}

describe("RunSummaryStrip", () => {
  const defaultProps = {
    score: 750,
    turns: [turn()],
    nameInputValue: "",
    onNameInputChange: vi.fn(),
    onScoreFormSubmit: vi.fn(),
    saving: false,
    saved: false,
    saveFailed: false,
    onShowLeaderboard: vi.fn(),
    picked: null,
    onPick: vi.fn(),
    onCoverHoverChange: vi.fn(),
  };

  it("displays the score", () => {
    render(<RunSummaryStrip {...defaultProps} />);
    expect(screen.getByTestId("run-score")).toHaveTextContent(/^750$/);
  });

  it("counts the turns the player named, out of ten", () => {
    render(
      <RunSummaryStrip
        {...defaultProps}
        turns={[
          turn(),
          turn({ outcome: "named-later", attempts: 3, points: 60 }),
          turn({ outcome: "missed", attempts: 5, points: 0 }),
        ]}
      />,
    );
    expect(screen.getByText(/\b2 of 10 named/)).toBeInTheDocument();
  });

  it("shows one cover per turn of the Run, with its country and points", () => {
    render(
      <RunSummaryStrip
        {...defaultProps}
        turns={[turn(), turn({ song: { ...turn().song, country: "Japan" } })]}
      />,
    );
    expect(screen.getByText("1. France")).toBeInTheDocument();
    expect(screen.getByText("2. Japan")).toBeInTheDocument();
    expect(screen.getAllByText("150")).toHaveLength(2);
  });

  it("opens a turn when its cover is picked", async () => {
    const onPick = vi.fn();
    render(<RunSummaryStrip {...defaultProps} onPick={onPick} />);
    await userEvent.click(screen.getByRole("button", { name: /1\. France/ }));
    expect(onPick).toHaveBeenCalledWith(0);
  });

  it("marks the picked cover as pressed", () => {
    render(<RunSummaryStrip {...defaultProps} picked={0} />);
    expect(screen.getByRole("button", { name: /1\. France/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("renders the name input with placeholder", () => {
    render(<RunSummaryStrip {...defaultProps} />);
    expect(screen.getByPlaceholderText("Your name")).toBeInTheDocument();
  });

  it("shows the current name input value", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="Player1" />);
    expect(screen.getByDisplayValue("Player1")).toBeInTheDocument();
  });

  it("calls onNameInputChange when typing", async () => {
    const onNameInputChange = vi.fn();
    render(
      <RunSummaryStrip
        {...defaultProps}
        onNameInputChange={onNameInputChange}
      />,
    );
    await userEvent.type(screen.getByPlaceholderText("Your name"), "A");
    expect(onNameInputChange).toHaveBeenCalled();
  });

  it("disables Save button when name is empty", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="" />);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });

  it("enables Save button when name has content", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="Test" />);
    expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
  });

  it("disables Save while the write is in flight", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="Test" saving />);
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
  });

  it("replaces the name box with a confirmation and a way to the leaderboard", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="Ada" saved />);
    expect(screen.getByText("Saved as Ada")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Your name")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Leaderboard/i }),
    ).toBeInTheDocument();
  });

  // A Daily Run reopened on a later visit knows the score went in, but the name
  // it went in under lived on the screen the player has since left.
  it("confirms a saved score it has no name for", () => {
    render(<RunSummaryStrip {...defaultProps} nameInputValue="" saved />);
    expect(screen.getByText("Saved to the leaderboard")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Your name")).not.toBeInTheDocument();
  });

  it("offers another attempt when the write fails", () => {
    render(
      <RunSummaryStrip {...defaultProps} nameInputValue="Ada" saveFailed />,
    );
    expect(screen.getByText(/Try again/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save/i })).toBeEnabled();
  });

  describe("when the covers overflow the strip", () => {
    // jsdom lays nothing out, so the strip is given the sizes a phone has: ten
    // covers in a strip with room for two beside the score.
    const sized = (scrollLeft: number) => {
      const strip = screen.getByTestId("run-strip");
      Object.defineProperties(strip, {
        scrollWidth: { configurable: true, value: 1150 },
        clientWidth: { configurable: true, value: 380 },
        scrollLeft: { configurable: true, writable: true, value: scrollLeft },
      });
      strip.scrollBy = vi.fn();
      fireEvent.scroll(strip);
      return strip;
    };

    it("offers a button that scrolls to more turns", async () => {
      render(<RunSummaryStrip {...defaultProps} />);
      const strip = sized(0);

      await userEvent.click(screen.getByRole("button", { name: "More turns" }));
      expect(strip.scrollBy).toHaveBeenCalledWith(
        expect.objectContaining({ left: expect.any(Number) }),
      );
    });

    it("drops the button once the last cover is in view", () => {
      render(<RunSummaryStrip {...defaultProps} />);
      sized(770);
      expect(
        screen.queryByRole("button", { name: "More turns" }),
      ).not.toBeInTheDocument();
    });
  });

  it("offers no scrolling when every cover fits", () => {
    render(<RunSummaryStrip {...defaultProps} />);
    expect(
      screen.queryByRole("button", { name: "More turns" }),
    ).not.toBeInTheDocument();
  });
});
