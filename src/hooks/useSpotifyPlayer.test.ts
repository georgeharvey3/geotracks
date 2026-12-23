import { act, renderHook } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import useSpotifyPlayer from "./useSpotifyPlayer";
import { forgetIFrameApi } from "../spotify/iframeApi";
import { Song } from "../types";

/**
 * The Spotify IFrame API, faked at the global seam the real one arrives
 * through: the hook publishes `window.onSpotifyIframeApiReady` and the script
 * calls it. Everything the hook does to the embed lands on these spies.
 */
function fakeIFrameApi() {
  const readyListeners: (() => void)[] = [];
  const playbackListeners: ((e: SpotifyPlaybackEvent) => void)[] = [];
  const startedListeners: (() => void)[] = [];
  const errorListeners: ((e: { data: SpotifyPlaybackError }) => void)[] = [];

  const controller: SpotifyEmbedController = {
    resume: vi.fn(),
    pause: vi.fn(),
    restart: vi.fn(),
    seek: vi.fn(),
    loadUri: vi.fn(),
    destroy: vi.fn(),
    addListener: ((event: string, callback: never) => {
      if (event === "ready") readyListeners.push(callback);
      if (event === "playback_update") playbackListeners.push(callback);
      if (event === "playback_started") startedListeners.push(callback);
      if (event === "error") errorListeners.push(callback);
    }) as SpotifyEmbedController["addListener"],
  };

  const api: SpotifyIFrameAPI = {
    createController: vi.fn((_element, _options, callback) =>
      callback(controller),
    ),
  };

  return {
    api,
    controller,
    emitReady: () => readyListeners.forEach((listener) => listener()),
    emitStarted: () => startedListeners.forEach((listener) => listener()),
    emitError: (recoverable: boolean) =>
      errorListeners.forEach((listener) =>
        listener({
          data: { code: "playback_error", message: "refused", recoverable },
        }),
      ),
    emitPlayback: (data: Partial<SpotifyPlaybackData>) =>
      playbackListeners.forEach((listener) =>
        listener({
          data: {
            isPaused: false,
            isBuffering: false,
            position: 0,
            duration: 200000,
            ...data,
          },
        }),
      ),
  };
}

/**
 * The same API, but answering when the test says so and handing out a fresh
 * controller each time — which is what the real one does, and the only way to
 * have two creations in flight at once.
 */
function deferredIFrameApi() {
  const created: {
    controller: SpotifyEmbedController;
    deliver: () => void;
    emitReady: () => void;
  }[] = [];

  const api: SpotifyIFrameAPI = {
    createController: vi.fn((element, _options, callback) => {
      const readyListeners: (() => void)[] = [];
      const controller: SpotifyEmbedController = {
        resume: vi.fn(),
        pause: vi.fn(),
        restart: vi.fn(),
        seek: vi.fn(),
        loadUri: vi.fn(),
        destroy: vi.fn(),
        addListener: ((event: string, listener: never) => {
          if (event === "ready") readyListeners.push(listener);
        }) as SpotifyEmbedController["addListener"],
      };
      // The real API puts its iframe where the element it was handed was.
      element.replaceWith(document.createElement("iframe"));
      created.push({
        controller,
        deliver: () => callback(controller),
        emitReady: () => readyListeners.forEach((listener) => listener()),
      });
    }),
  };

  return { api, created };
}

// The hook's own load watchdog and retry budget, which these tests outlast.
const LOAD_TIMEOUT_MS = 10000;
const MAX_AUTO_RETRIES = 3;
const PLAY_TIMEOUT_MS = 3000;

const SONG: Song = {
  country: "Mali",
  link: "https://open.spotify.com/track/abc123",
  album: "Ali Farka Touré",
};

const METADATA = {
  title: "Diaraby",
  author_name: "Ali Farka Touré",
  thumbnail_url: "https://i.scdn.co/image/abc123",
};

// A Clip cap, as the game screen passes one.
const OPTIONS = { clipDurationMs: 30000 };

async function renderPlayer(song: Song) {
  const spotify = fakeIFrameApi();
  const rendered = renderHook(
    ({ song }: { song: Song }) => useSpotifyPlayer(song, OPTIONS),
    { initialProps: { song } },
  );

  // The consumer wires the embed element, then the API script announces itself.
  act(() => rendered.result.current.embedRef(document.createElement("div")));
  act(() => window.onSpotifyIframeApiReady!(spotify.api));
  // Let the oEmbed fetch settle, so it can't land mid-assertion later on.
  await settle();

  return { ...rendered, spotify };
}

// Flush the microtasks a resolved fetch is waiting behind.
const settle = () => act(async () => {});

describe("useSpotifyPlayer", () => {
  beforeEach(() => {
    // A page that has not yet heard from the API script. The handshake is
    // page-level and outlives any one player, so it is what has to be reset
    // between tests rather than the global the script calls.
    forgetIFrameApi();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ json: () => Promise.resolve(METADATA) })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.spotifyIFrameApi;
  });

  it("loads the song and reports it ready", async () => {
    const { result, spotify } = await renderPlayer(SONG);

    expect(spotify.api.createController).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ uri: "spotify:track:abc123" }),
      expect.any(Function),
    );

    act(() => spotify.emitReady());
    expect(result.current.songReady).toBe(true);
    expect(result.current.metadataLink).toBe(SONG.link);
    expect(result.current.metadata.trackTitle).toBe("Diaraby");
  });

  it("keeps playing when the Song object changes but its link does not", async () => {
    const { result, rerender, spotify } = await renderPlayer(SONG);

    act(() => spotify.emitReady());
    act(() => spotify.emitPlayback({ position: 2000 }));
    expect(result.current.songPlaying).toBe(true);

    // What the reducer hands back once oEmbed metadata is merged onto the round's
    // Song: a new object for the same track. Nothing about the embed has changed,
    // so nothing may be reloaded — a reload drops the player back to Loading and
    // stops the music mid-clip.
    rerender({ song: { ...SONG, trackTitle: "Diaraby" } });

    expect(spotify.controller.loadUri).not.toHaveBeenCalled();
    expect(result.current.songReady).toBe(true);
    expect(result.current.songPlaying).toBe(true);
  });

  it("loads the new track when the link changes", async () => {
    const { rerender, spotify } = await renderPlayer(SONG);

    act(() => spotify.emitReady());
    rerender({
      song: { ...SONG, link: "https://open.spotify.com/track/def456" },
    });

    expect(spotify.controller.loadUri).toHaveBeenCalledWith(
      "spotify:track:def456",
    );
    await settle();
  });

  // The three ways the announcement and a player can miss each other. All of
  // them ended the same way before the handshake became the page's: no
  // controller, a Clip stuck on its spinner, and a play button that does
  // nothing. See `src/spotify/iframeApi.ts`.

  it("loads when the API script landed before the player was on screen", async () => {
    const spotify = fakeIFrameApi();
    // The script finishes while the player is still on the menu — which is
    // where Competition holds them until the live Library arrives.
    act(() => window.onSpotifyIframeApiReady!(spotify.api));

    const rendered = renderHook(() => useSpotifyPlayer(SONG, OPTIONS));
    act(() => rendered.result.current.embedRef(document.createElement("div")));
    await settle();

    expect(spotify.api.createController).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ uri: "spotify:track:abc123" }),
      expect.any(Function),
    );

    act(() => spotify.emitReady());
    expect(rendered.result.current.songReady).toBe(true);
  });

  it("loads on a second game screen in the same session", async () => {
    const first = await renderPlayer(SONG);
    act(() => first.spotify.emitReady());
    first.unmount();

    // The API is announced once per page, so the next player is only ever going
    // to hear about it second-hand.
    const second = renderHook(() => useSpotifyPlayer(SONG, OPTIONS));
    act(() => second.result.current.embedRef(document.createElement("div")));
    await settle();

    expect(first.spotify.api.createController).toHaveBeenCalledTimes(2);
  });

  it("does not spend its retries while the page waits for the API script", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const rendered = renderHook(() => useSpotifyPlayer(SONG, OPTIONS));
    act(() => rendered.result.current.embedRef(document.createElement("div")));
    await settle();

    // Long enough for every retry, on a script that is simply slow. There is no
    // embed yet, so there is nothing for the watchdog to be watching.
    act(() => vi.advanceTimersByTime(LOAD_TIMEOUT_MS * (MAX_AUTO_RETRIES + 2)));
    expect(rendered.result.current.songLoadFailed).toBe(false);

    const spotify = fakeIFrameApi();
    act(() => window.onSpotifyIframeApiReady!(spotify.api));
    expect(spotify.api.createController).toHaveBeenCalledTimes(1);

    act(() => spotify.emitReady());
    expect(rendered.result.current.songReady).toBe(true);

    vi.useRealTimers();
  });

  it("plays through the controller its embed actually holds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const spotify = deferredIFrameApi();
    act(() => window.onSpotifyIframeApiReady!(spotify.api));

    const rendered = renderHook(() => useSpotifyPlayer(SONG, OPTIONS));
    act(() => rendered.result.current.embedRef(document.createElement("div")));
    await settle();

    // The embed is slow enough that the load times out and is retried while the
    // first controller is still being built.
    act(() => vi.advanceTimersByTime(LOAD_TIMEOUT_MS));
    expect(spotify.created).toHaveLength(2);

    // Both answer, and in the order that hurts: the superseded one last.
    act(() => spotify.created[1]!.deliver());
    act(() => spotify.created[0]!.deliver());

    const live = spotify.created[1]!;
    const superseded = spotify.created[0]!;
    act(() => live.emitReady());
    expect(rendered.result.current.songReady).toBe(true);

    act(() => rendered.result.current.onPlayClicked());
    expect(live.controller.resume).toHaveBeenCalled();
    expect(superseded.controller.resume).not.toHaveBeenCalled();
    // And it was not left running in the background either.
    expect(superseded.controller.destroy).toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("retries with an embed that is on the page", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const spotify = deferredIFrameApi();
    act(() => window.onSpotifyIframeApiReady!(spotify.api));

    const rendered = renderHook(() => useSpotifyPlayer(SONG, OPTIONS));
    const element = document.createElement("div");
    act(() => rendered.result.current.embedRef(element));
    await settle();
    expect(element.querySelectorAll("iframe")).toHaveLength(1);

    act(() => vi.advanceTimersByTime(LOAD_TIMEOUT_MS));
    expect(spotify.created).toHaveLength(2);
    expect(element.querySelectorAll("iframe")).toHaveLength(1);

    act(() => rendered.result.current.onRetryLoad());
    expect(spotify.created).toHaveLength(3);
    expect(element.querySelectorAll("iframe")).toHaveLength(1);

    vi.useRealTimers();
  });

  // Spotify's embed plays a listener who is not signed in the track's preview,
  // and a track with none loads to a play button that does nothing: no event,
  // no report, nothing. The silence is the only signal there is.
  describe("a Song the embed loads and will not start", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => vi.useRealTimers());

    it("is reported once a play request goes unanswered", async () => {
      const { result, spotify } = await renderPlayer(SONG);
      act(() => spotify.emitReady());
      expect(result.current.unplayableLink).toBeUndefined();

      act(() => result.current.onPlayClicked());
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));

      expect(result.current.unplayableLink).toBe(SONG.link);
    });

    it("is not reported when the embed answers, even only to buffer", async () => {
      const { result, spotify } = await renderPlayer(SONG);
      act(() => spotify.emitReady());

      act(() => result.current.onPlayClicked());
      act(() => spotify.emitPlayback({ isPaused: true, isBuffering: true }));
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));

      expect(result.current.unplayableLink).toBeUndefined();
    });

    it("is not confused by the embed's idle report", async () => {
      const { result, spotify } = await renderPlayer(SONG);
      act(() => spotify.emitReady());

      act(() => result.current.onPlayClicked());
      // What an unplayable track sends, if it sends anything at all.
      act(() => spotify.emitPlayback({ isPaused: true, position: 0 }));
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));

      expect(result.current.unplayableLink).toBe(SONG.link);
    });

    it("is cleared by the next Song, which is judged on its own", async () => {
      const { result, rerender, spotify } = await renderPlayer(SONG);
      act(() => spotify.emitReady());
      act(() => result.current.onPlayClicked());
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));
      expect(result.current.unplayableLink).toBe(SONG.link);

      rerender({
        song: { ...SONG, link: "https://open.spotify.com/track/def456" },
      });
      expect(result.current.unplayableLink).toBeUndefined();
      await settle();
    });

    it("is not reported for a pause", async () => {
      const { result, spotify } = await renderPlayer(SONG);
      act(() => spotify.emitReady());
      act(() => result.current.onPlayClicked());
      act(() => spotify.emitPlayback({ position: 2000 }));
      expect(result.current.songPlaying).toBe(true);

      // A pause is not a play request; nothing is being waited for.
      act(() => result.current.onPlayClicked());
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));

      expect(result.current.unplayableLink).toBeUndefined();
    });
  });

  // The reports in these tests are the ones the real embed sends, in the order
  // it sends them.
  describe("keeping the button and the music together", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => vi.useRealTimers());

    type Player = Awaited<ReturnType<typeof renderPlayer>>;

    const button = ({ result }: Player) =>
      result.current.songFinished
        ? "replay"
        : result.current.songStarting
          ? "starting"
          : result.current.songPlaying
            ? "pause"
            : "play";

    const NEXT: Song = {
      ...SONG,
      link: "https://open.spotify.com/track/def456",
    };

    async function readyPlayer() {
      const player = await renderPlayer(SONG);
      act(() => player.spotify.emitReady());
      return player;
    }

    async function playingPlayer() {
      const player = await readyPlayer();
      act(() => player.result.current.onPlayClicked());
      act(() => player.spotify.emitPlayback({ position: 900 }));
      expect(button(player)).toBe("pause");
      return player;
    }

    it("goes from Play to Pause once, when there is something to hear", async () => {
      const player = await readyPlayer();
      const { spotify, result } = player;
      const seen = [button(player)];
      const step = (action: () => void) => {
        act(action);
        if (seen[seen.length - 1] !== button(player)) seen.push(button(player));
      };

      step(() => result.current.onPlayClicked());
      // "Playing", before anything has been fetched.
      step(() => spotify.emitPlayback({ position: 0 }));
      step(() => spotify.emitStarted());
      step(() => spotify.emitPlayback({ position: 0, isBuffering: true }));
      step(() => spotify.emitPlayback({ position: 0 }));
      step(() => spotify.emitPlayback({ position: 963 }));

      expect(seen).toEqual(["play", "starting", "pause"]);
    });

    it("pauses at once, whatever reports are still on their way", async () => {
      const player = await playingPlayer();
      act(() => player.result.current.onPlayClicked());
      expect(button(player)).toBe("play");

      // Sent before the pause reached the embed.
      act(() => player.spotify.emitPlayback({ position: 1900 }));
      expect(button(player)).toBe("play");
      act(() =>
        player.spotify.emitPlayback({ position: 1950, isPaused: true }),
      );
      expect(button(player)).toBe("play");
    });

    it("is not undone by the report of a pause already taken back", async () => {
      const player = await playingPlayer();
      act(() => player.result.current.onPlayClicked());
      act(() => player.result.current.onPlayClicked());
      act(() => player.spotify.emitPlayback({ position: 950, isPaused: true }));
      expect(button(player)).toBe("pause");
    });

    it("does not flash a spinner for a resume, unless it is slow", async () => {
      const player = await playingPlayer();
      act(() => player.result.current.onPlayClicked());
      act(() => player.spotify.emitPlayback({ position: 950, isPaused: true }));

      act(() => player.result.current.onPlayClicked());
      expect(button(player)).toBe("pause");
      act(() => vi.advanceTimersByTime(1100));
      expect(button(player)).toBe("starting");
      act(() => player.spotify.emitPlayback({ position: 1200 }));
      expect(button(player)).toBe("pause");
    });

    it("goes back to Play when the browser refuses to auto-play", async () => {
      const player = await readyPlayer();
      act(() => player.result.current.play());
      act(() => player.spotify.emitPlayback({ isPaused: true }));
      act(() => player.spotify.emitStarted());
      act(() => player.spotify.emitPlayback({ isPaused: true }));
      act(() => vi.advanceTimersByTime(PLAY_TIMEOUT_MS));

      expect(button(player)).toBe("play");
      // The track is fine, so it must not be swapped for another.
      expect(player.result.current.unplayableLink).toBeUndefined();

      // One press is then enough.
      act(() => player.result.current.onPlayClicked());
      act(() => player.spotify.emitPlayback({ position: 155 }));
      expect(button(player)).toBe("pause");
    });

    it("reports an unplayable Song as soon as the embed says so", async () => {
      const { result, spotify } = await readyPlayer();
      act(() => result.current.onPlayClicked());
      act(() => spotify.emitError(true));
      expect(result.current.unplayableLink).toBeUndefined();
      act(() => spotify.emitError(false));
      expect(result.current.unplayableLink).toBe(SONG.link);
    });

    it("sends play again when a second ready replaces the first", async () => {
      const { result, rerender, spotify } = await readyPlayer();
      rerender({ song: NEXT });
      act(() => spotify.emitReady());
      act(() => result.current.play());
      expect(spotify.controller.resume).toHaveBeenCalledTimes(1);

      act(() => spotify.emitReady());
      expect(spotify.controller.resume).toHaveBeenCalledTimes(2);
    });

    it("lends nothing from one Song to the next", async () => {
      const player = await playingPlayer();
      player.rerender({ song: NEXT });
      expect(player.result.current.songReady).toBe(false);
      expect(player.result.current.songPlaying).toBe(false);

      // The old Song's last report, crossing the load.
      act(() => player.spotify.emitPlayback({ position: 200000 }));
      act(() => player.spotify.emitReady());
      expect(button(player)).toBe("play");
      await settle();
    });

    it("ends a Clip with one pause and replays it without a reload", async () => {
      const player = await playingPlayer();
      const { controller } = player.spotify;
      act(() => player.spotify.emitPlayback({ position: 30100 }));
      expect(button(player)).toBe("replay");
      expect(controller.pause).toHaveBeenCalledTimes(1);

      act(() => player.result.current.onPlayClicked());
      expect(controller.restart).toHaveBeenCalledTimes(1);
      expect(controller.loadUri).not.toHaveBeenCalled();
      // A report from the end of the last listen does not end this one.
      act(() =>
        player.spotify.emitPlayback({ position: 30200, isPaused: true }),
      );
      expect(button(player)).toBe("starting");
      act(() => player.spotify.emitPlayback({ position: 700 }));
      expect(button(player)).toBe("pause");
    });

    it("shows a stall, and gives the button back if it never ends", async () => {
      const player = await playingPlayer();
      act(() =>
        player.spotify.emitPlayback({ position: 1900, isBuffering: true }),
      );
      expect(button(player)).toBe("pause");
      act(() => vi.advanceTimersByTime(1100));
      expect(button(player)).toBe("starting");
      act(() => vi.advanceTimersByTime(15000));
      expect(button(player)).toBe("play");
      expect(player.spotify.controller.pause).toHaveBeenCalled();
    });

    it("follows playback that something else started or stopped", async () => {
      const player = await playingPlayer();
      act(() =>
        player.spotify.emitPlayback({ position: 1900, isPaused: true }),
      );
      expect(button(player)).toBe("play");
      act(() => player.spotify.emitPlayback({ position: 2000 }));
      expect(button(player)).toBe("pause");
    });
  });
});
