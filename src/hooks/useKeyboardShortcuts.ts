import { useEffect, useRef } from "react";

interface KeyboardShortcuts {
  inputRef: React.RefObject<HTMLInputElement>;
  // Toggle playback (Space).
  onPlay: () => void;
  // Advance to the next song (Enter); a no-op mid-round is fine.
  onNext: () => void;
}

/**
 * Global keyboard shortcuts for the game screen:
 *  - Space: toggle playback
 *  - Enter: next song
 *  - any other key while unfocused: focus the country input
 *  - Escape: blur the country input
 *
 * Callbacks are held in refs so the document-level listeners always call the
 * latest version without re-registering on every render.
 */
export default function useKeyboardShortcuts({
  inputRef,
  onPlay,
  onNext,
}: KeyboardShortcuts): void {
  const onPlayRef = useRef(onPlay);
  const onNextRef = useRef(onNext);

  useEffect(() => {
    onPlayRef.current = onPlay;
    onNextRef.current = onNext;
  }, [onPlay, onNext]);

  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      const isInputFocused = document.activeElement === inputRef.current;
      if (isInputFocused) return;

      // A held key is one press, not a stream of them.
      if (e.repeat) return;

      // A button reached with Tab answers Space and Enter itself. Answering here
      // as well would toggle twice, and leave playback where it was.
      const onButton = document.activeElement?.closest("button, a[href]");
      if (onButton && (e.key === " " || e.key === "Enter")) return;

      if (e.key === " ") {
        onPlayRef.current();
        return;
      }
      if (e.key === "Enter") {
        onNextRef.current();
        return;
      }
      inputRef.current?.focus();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        inputRef.current?.blur();
      }
    };

    // A button keeps the focus after a mouse click, and the next Space would
    // press it again instead of being the shortcut. `detail` is 0 for a click
    // made with the keyboard, which must keep its place.
    const handleClick = (e: MouseEvent) => {
      const focused = document.activeElement;
      if (e.detail > 0 && focused instanceof HTMLButtonElement) focused.blur();
    };

    document.addEventListener("click", handleClick);
    document.addEventListener("keypress", handleKeyPress);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("click", handleClick);
      document.removeEventListener("keypress", handleKeyPress);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [inputRef]);
}
