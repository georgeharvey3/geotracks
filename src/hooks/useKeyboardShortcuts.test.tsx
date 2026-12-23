import { useRef } from "react";
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen } from "../test-utils";
import useKeyboardShortcuts from "./useKeyboardShortcuts";

const onPlay = vi.fn();
const onNext = vi.fn();

const Harness = () => {
  const inputRef = useRef<HTMLInputElement>(null);
  useKeyboardShortcuts({ inputRef, onPlay, onNext });
  return (
    <>
      <input ref={inputRef} />
      <button onClick={onPlay}>Play</button>
    </>
  );
};

describe("useKeyboardShortcuts", () => {
  beforeEach(() => {
    onPlay.mockClear();
    onNext.mockClear();
  });

  it("toggles once for a Space after the play button was clicked", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button"));
    onPlay.mockClear();

    await userEvent.keyboard(" ");
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it("toggles once for a Space on a button reached with Tab", async () => {
    render(<Harness />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole("button")).toHaveFocus();

    await userEvent.keyboard(" ");
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button")).toHaveFocus();
  });

  it("ignores the repeats of a held key", () => {
    render(<Harness />);
    fireEvent.keyPress(document, { key: " ", charCode: 32 });
    fireEvent.keyPress(document, { key: " ", charCode: 32, repeat: true });
    expect(onPlay).toHaveBeenCalledTimes(1);
  });
});
