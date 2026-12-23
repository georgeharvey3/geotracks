import { useCallback, useEffect, useRef, useState } from "react";
import { Song, SongMetadata } from "../types";
import { whenIFrameApi } from "../spotify/iframeApi";

export interface SpotifyPlayer {
  // Callback ref for the hidden embed element; wiring this triggers controller
  // creation once the Spotify IFrame API is ready and a song is pending.
  embedRef: (node: HTMLDivElement | null) => void;
  songReady: boolean;
  /**
   * The player should be hearing this Song: playback was asked for and nothing
   * has stopped it. It follows the request rather than the embed's reports, so
   * one press is one change of state. `songStarting` says whether the embed has
   * caught up.
   */
  songPlaying: boolean;
  /**
   * Playback was asked for and there is no sound yet. Only ever true alongside
   * `songPlaying`.
   */
  songStarting: boolean;
  songFinished: boolean;
  songLoadFailed: boolean;
  metadata: SongMetadata;
  /**
   * The Song link `metadata` was fetched for, or undefined while none has
   * resolved for the current Song. A caller that stores metadata needs this:
   * the two travel together, so metadata can never be filed under the wrong
   * Song when a fetch resolves after the Song has moved on.
   */
  metadataLink: string | undefined;
  /**
   * The link of a Song the embed loaded and then would not start. Spotify's
   * embed plays a track's preview for a listener who is not signed in, and a
   * track with none (region, or simply no preview cut) loads to a
   * working-looking player that cannot play. The embed answers a play request
   * for one with an `error`; a play request it never answers at all means the
   * same (`PLAY_TIMEOUT_MS`). Undefined otherwise, and cleared by the next load.
   */
  unplayableLink: string | undefined;
  // The play button: play, pause, or replay when the clip has finished.
  onPlayClicked: () => void;
  // Start playing (auto-play on a new Song). Does nothing if already playing.
  play: () => void;
  onRetryLoad: () => void;
}

const MAX_AUTO_RETRIES = 3;
const LOAD_TIMEOUT_MS = 10000;
/**
 * How long a play request may go unanswered before the Song is called
 * unplayable. A playable track reports playback (buffering counts) well inside
 * a second; the margin is for a slow phone on a slow link, and the cost of
 * getting it wrong is small either way — the caller swaps in another cut of the
 * same album, which is a different track and not a lost turn.
 */
const PLAY_TIMEOUT_MS = 3000;
/**
 * How long the embed gets to make a sound once it has announced that it started
 * a track but reports it paused. That pair is what a browser refusing to
 * auto-play looks like: the track is fine, and only a press will start it.
 */
const BLOCKED_TIMEOUT_MS = 1000;
/** How long the embed may buffer before the button goes back to Play. */
const STALL_TIMEOUT_MS = 15000;
/**
 * How long a gap in playback lasts before it is shown. A resume is answered in
 * 250 to 850ms, and a spinner for that long is a flicker.
 */
const SHOW_STARTING_AFTER_MS = 1000;
/** The embed reports about once a second while it plays; this is it gone quiet. */
const SILENCE_TIMEOUT_MS = 3000;

interface Playback {
  playing: boolean;
  starting: boolean;
  finished: boolean;
}

const STOPPED: Playback = { playing: false, starting: false, finished: false };

// One frozen empty object, so "nothing fetched yet" keeps a stable identity for
// consumers that depend on `metadata`.
const NO_METADATA: SongMetadata = {};

export interface SpotifyPlayerOptions {
  /**
   * Cap playback at this many ms, the length of a Clip. Omit to play the whole
   * Song — a listener signed in to Spotify hears all of it, and everyone else
   * still gets Spotify's own preview limit.
   */
  clipDurationMs?: number;
}

// Convert a Spotify URL to a URI: .../track/XXX -> spotify:track:XXX
function toSpotifyUri(url: string): string {
  const match = url.match(
    /open\.spotify\.com\/(track|album|episode)\/([a-zA-Z0-9]+)/,
  );
  if (match) return `spotify:${match[1]}:${match[2]}`;
  return url;
}

/**
 * Owns the imperative Spotify IFrame integration: controller lifecycle,
 * oEmbed metadata, playback event handling, and load retries. Kept outside the
 * game reducer so the whole side-effectful surface can be mocked at this seam.
 *
 * Playback is driven by what the player asked for (`wantRef`). The embed is told
 * `resume` or `pause`, never `togglePlay`: a toggle means the opposite of
 * whatever the embed is doing when it arrives, so one sent on a stale belief
 * does the reverse of what was asked. The embed's reports then confirm the
 * request, or correct it once there is good evidence it did not take.
 *
 * `song` may be undefined for a surface that has nothing chosen yet.
 */
export default function useSpotifyPlayer(
  song: Song | undefined,
  options: SpotifyPlayerOptions = {},
): SpotifyPlayer {
  // The link that is ready, not a flag: a Song change then reads as not ready in
  // the very render that makes it, rather than one paint later.
  const [readyLink, setReadyLink] = useState<string | undefined>(undefined);
  const [playback, setPlayback] = useState<Playback>(STOPPED);
  const [songLoadFailed, setSongLoadFailed] = useState(false);
  const [unplayableLink, setUnplayableLink] = useState<string | undefined>(
    undefined,
  );
  // Metadata and the link it describes are one value, so they can never be read
  // apart from each other.
  const [fetchedMetadata, setFetchedMetadata] = useState<{
    link: string;
    metadata: SongMetadata;
  } | null>(null);

  const embedElementRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<SpotifyEmbedController | null>(null);
  const iframeApiRef = useRef<SpotifyIFrameAPI | null>(null);
  const pendingSongRef = useRef<string | null>(null);
  /**
   * Which embed the controller being built belongs to. Creating a controller is
   * asynchronous and nothing about it can be cancelled, so anything that tears
   * the embed down bumps this: a controller that answers afterwards was built
   * against an element that has since been wiped, and adopting it would leave
   * the play button wired to an iframe that is no longer on the page.
   */
  const embedGenerationRef = useRef(0);
  /** Our place in the queue for the API, while the page is still without it. */
  const unsubscribeApiRef = useRef<(() => void) | null>(null);
  const songLoadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);
  /** What happens if the embed says nothing more: see the timeouts above. */
  const watchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A gap in playback that has not lasted long enough to show. */
  const startingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The link the embed currently holds, for the listeners wired once. */
  const currentLinkRef = useRef<string | undefined>(undefined);

  // The controller's listeners are wired once, so anything they need to read
  // later travels by ref.
  const clipDurationRef = useRef(options.clipDurationMs);
  clipDurationRef.current = options.clipDurationMs;
  /** The embed is holding `currentLinkRef`, and its reports are about it. */
  const readyRef = useRef(false);
  /** What the player asked for. */
  const wantRef = useRef(false);
  /** The embed is audibly doing it. */
  const soundingRef = useRef(false);
  /** This Song has been heard since it was loaded or restarted. */
  const heardRef = useRef(false);
  /** The embed has shown it can play this track. */
  const provenRef = useRef(false);
  /** The embed has got past announcing a start from the top. */
  const begunRef = useRef(false);
  /** We asked for a pause and the embed has yet to report one. */
  const pausePendingRef = useRef(false);
  /** A restart was sent, so a report from the end of the Song is an old one. */
  const restartingRef = useRef(false);
  const finishedRef = useRef(false);

  const destroyController = useCallback(() => {
    // Everything in flight for the old embed is now somebody else's controller.
    embedGenerationRef.current += 1;
    if (controllerRef.current) {
      controllerRef.current.destroy();
      controllerRef.current = null;
    }
    if (embedElementRef.current) {
      embedElementRef.current.innerHTML = "";
    }
  }, []);

  const clearPlaybackTimers = useCallback(() => {
    if (watchTimerRef.current) clearTimeout(watchTimerRef.current);
    if (startingTimerRef.current) clearTimeout(startingTimerRef.current);
    watchTimerRef.current = null;
    startingTimerRef.current = null;
  }, []);

  const watch = useCallback((onSilence: () => void, ms: number) => {
    if (watchTimerRef.current) clearTimeout(watchTimerRef.current);
    watchTimerRef.current = setTimeout(() => {
      watchTimerRef.current = null;
      onSilence();
    }, ms);
  }, []);

  /** Playback is over for now, whoever ended it. */
  const settle = useCallback(
    (finished: boolean) => {
      clearPlaybackTimers();
      wantRef.current = false;
      soundingRef.current = false;
      restartingRef.current = false;
      finishedRef.current = finished;
      setPlayback({ playing: false, starting: false, finished });
    },
    [clearPlaybackTimers],
  );

  const sendPause = useCallback(() => {
    pausePendingRef.current = true;
    controllerRef.current?.pause();
  }, []);

  /** Playing is wanted and not heard: show it, at once or if it lasts. */
  const showStarting = useCallback((atOnce: boolean) => {
    if (atOnce) {
      setPlayback({ playing: true, starting: true, finished: false });
      return;
    }
    if (startingTimerRef.current) return;
    startingTimerRef.current = setTimeout(() => {
      startingTimerRef.current = null;
      setPlayback({ playing: true, starting: true, finished: false });
    }, SHOW_STARTING_AFTER_MS);
  }, []);

  const watchForStall = useCallback(
    () =>
      watch(() => {
        // Paused as well as given up on, so that it cannot start playing later
        // under a button that says it is not.
        settle(false);
        sendPause();
      }, STALL_TIMEOUT_MS),
    [watch, settle, sendPause],
  );

  const play = useCallback(() => {
    if (wantRef.current && soundingRef.current) return;
    wantRef.current = true;
    // Not loaded yet: `ready` sends the command.
    if (!readyRef.current || !controllerRef.current) return;

    const link = currentLinkRef.current;
    const fromTop = finishedRef.current;
    if (fromTop) {
      finishedRef.current = false;
      heardRef.current = false;
      begunRef.current = false;
      restartingRef.current = true;
    }
    soundingRef.current = false;
    pausePendingRef.current = false;
    clearPlaybackTimers();
    setPlayback({
      playing: true,
      starting: !heardRef.current,
      finished: false,
    });
    if (heardRef.current) showStarting(false);

    watch(() => {
      // A track the embed has already played is not one it cannot play.
      if (provenRef.current) settle(false);
      else setUnplayableLink(link);
    }, PLAY_TIMEOUT_MS);

    if (fromTop) controllerRef.current.restart();
    else controllerRef.current.resume();
  }, [clearPlaybackTimers, settle, showStarting, watch]);

  const pause = useCallback(() => {
    settle(false);
    sendPause();
  }, [settle, sendPause]);

  const onPlaybackUpdate = useCallback(
    ({ isPaused, isBuffering, position, duration }: SpotifyPlaybackData) => {
      // Between a load and its `ready`, a report is about the previous Song.
      if (!readyRef.current) return;
      const clipDuration = clipDurationRef.current;

      const atEnd = duration > 0 && position >= duration;
      const atClipEnd =
        clipDuration !== undefined && duration > 0 && position >= clipDuration;
      if (atEnd || atClipEnd) {
        if (restartingRef.current) return;
        settle(true);
        if (!atEnd && !isPaused) sendPause();
        return;
      }

      // Buffering for a request that is still wanted is progress, even when the
      // report calls it paused.
      if (isPaused && !(isBuffering && wantRef.current)) {
        pausePendingRef.current = false;
        // Not wanted: this is our own pause. Wanted but not heard yet: it is
        // left over from before the request, or the browser refused to
        // auto-play, and the watch tells those apart.
        if (!wantRef.current || !soundingRef.current) return;
        // Playback stopped and we did not stop it. Uncapped, that is how a Song
        // ends for a listener who is not signed in when the embed gives the
        // whole Song's duration but plays only its ~30s preview: position never
        // reaches duration.
        settle(clipDuration === undefined && position > 0);
        return;
      }

      if (!wantRef.current) {
        // Our pause crossed a start on the way, so ask again. Without a pause
        // outstanding, something else started it (a media key), and the button
        // follows.
        if (pausePendingRef.current) {
          controllerRef.current?.pause();
          return;
        }
        wantRef.current = true;
        finishedRef.current = false;
      }

      provenRef.current = true;
      restartingRef.current = false;
      if (isBuffering) begunRef.current = true;

      // The embed says it is playing, at 0 and not buffering, before it has
      // fetched anything. The next such report, after it has announced the start
      // or buffered, is the one that comes with the sound.
      if (isBuffering || (position === 0 && !begunRef.current)) {
        soundingRef.current = false;
        showStarting(!heardRef.current);
        watchForStall();
        return;
      }

      clearPlaybackTimers();
      soundingRef.current = true;
      heardRef.current = true;
      setPlayback((current) =>
        current.playing && !current.starting && !current.finished
          ? current
          : { playing: true, starting: false, finished: false },
      );
      watch(() => showStarting(true), SILENCE_TIMEOUT_MS);
    },
    [
      clearPlaybackTimers,
      sendPause,
      settle,
      showStarting,
      watch,
      watchForStall,
    ],
  );

  const onPlaybackStarted = useCallback(() => {
    // Sent with the report that playback began, or, when the browser refused to
    // auto-play, with one that says paused. A track that cannot play never gets
    // this far.
    if (!readyRef.current || !wantRef.current) return;
    begunRef.current = true;
    if (provenRef.current) return;
    provenRef.current = true;
    watch(() => settle(false), BLOCKED_TIMEOUT_MS);
  }, [settle, watch]);

  const onPlaybackError = useCallback(
    (error: SpotifyPlaybackError | undefined) => {
      if (!readyRef.current || !wantRef.current || provenRef.current) return;
      // A recoverable error may yet play; the watch is still running.
      if (error?.recoverable !== false) return;
      clearPlaybackTimers();
      setUnplayableLink(currentLinkRef.current);
    },
    [clearPlaybackTimers],
  );

  /**
   * Start the clock on a load that has actually been issued.
   *
   * It is armed where the embed is asked to do something — a controller
   * created, or a new URI loaded into one — and deliberately not when a load is
   * merely *wanted*. While the page is still waiting for the API script there is
   * no embed to time out, and a watchdog armed then spent its three retries
   * tearing down and rebuilding an embed that had never been given a chance to
   * start: on a cold connection, which is exactly when the script is slow, the
   * retries made the load slower and then declared it failed.
   *
   * The body belongs to whichever load is current, so it travels by ref rather
   * than through a dependency of everything that arms it.
   */
  const armLoadTimeoutRef = useRef<(() => void) | null>(null);
  const armLoadTimeout = useCallback(() => armLoadTimeoutRef.current?.(), []);

  // Create the controller once the API is ready, the element exists, and a
  // song is pending. Wires ready/playback listeners on the new controller.
  const initController = useCallback(
    (IFrameAPI: SpotifyIFrameAPI) => {
      iframeApiRef.current = IFrameAPI;
      if (controllerRef.current || !embedElementRef.current) return;
      if (!pendingSongRef.current) return;

      const initialUri = toSpotifyUri(pendingSongRef.current);
      pendingSongRef.current = null;
      const generation = embedGenerationRef.current;
      armLoadTimeout();

      // The API swaps the element it is given for its iframe, so it gets one of
      // its own. Given ours, it would take it off the page, and every retry
      // after that would build its iframe where nobody can see or hear it.
      const target = document.createElement("div");
      embedElementRef.current.replaceChildren(target);

      IFrameAPI.createController(
        target,
        { uri: initialUri, width: "100%", height: 152 },
        (controller) => {
          // The load timed out and the embed was rebuilt (or the screen was left)
          // while this one was being built. Its iframe went with the element it
          // was drawn into, so it can neither play nor be stopped — and the two
          // creations can answer in either order, so without this the *live*
          // controller is the one that gets dropped, the round reports itself
          // ready, and the play button does nothing at all.
          if (generation !== embedGenerationRef.current) {
            try {
              controller.destroy();
            } catch {
              // Its element is already gone; there is nothing left to tear down.
            }
            return;
          }

          controllerRef.current = controller;
          controller.addListener("ready", () => {
            if (songLoadTimerRef.current) {
              clearTimeout(songLoadTimerRef.current);
              songLoadTimerRef.current = null;
            }
            retryCountRef.current = 0;
            setSongLoadFailed(false);
            readyRef.current = true;
            setReadyLink(currentLinkRef.current);
            // Two quick skips can each announce themselves, the first from a
            // page already being replaced. A play sent on that one went with
            // it, so every `ready` sends what is still wanted.
            if (wantRef.current) {
              soundingRef.current = false;
              play();
            }
          });
          controller.addListener("playback_started", onPlaybackStarted);
          controller.addListener("playback_update", (e) =>
            onPlaybackUpdate(e.data),
          );
          controller.addListener("error", (e) => onPlaybackError(e.data));
        },
      );
    },
    [
      armLoadTimeout,
      onPlaybackError,
      onPlaybackStarted,
      onPlaybackUpdate,
      play,
    ],
  );

  // Callback ref: init as soon as the embed element mounts (handles the Game
  // screen mounting after the IFrame API has already loaded).
  const embedRef = useCallback(
    (node: HTMLDivElement | null) => {
      embedElementRef.current = node;
      if (node && iframeApiRef.current && !controllerRef.current) {
        initController(iframeApiRef.current);
      }
    },
    [initController],
  );

  /**
   * Ask the page for the IFrame API, which answers at once if it already has it
   * (`src/spotify/iframeApi.ts`). This is deliberately *not* a registration of
   * our own: the script announces itself once per page and long before some
   * players mount, so a player that listened for the announcement itself would
   * only hear one that happened to land while it was on screen.
   */
  const requestApi = useCallback(() => {
    unsubscribeApiRef.current?.();
    unsubscribeApiRef.current = whenIFrameApi(initController);
  }, [initController]);

  const attemptLoad = useCallback(
    (songLink: string) => {
      settle(false);
      readyRef.current = false;
      heardRef.current = false;
      provenRef.current = false;
      begunRef.current = false;
      pausePendingRef.current = false;
      setReadyLink(undefined);
      setSongLoadFailed(false);
      if (songLoadTimerRef.current) clearTimeout(songLoadTimerRef.current);

      armLoadTimeoutRef.current = () => {
        if (songLoadTimerRef.current) clearTimeout(songLoadTimerRef.current);
        songLoadTimerRef.current = setTimeout(() => {
          if (retryCountRef.current < MAX_AUTO_RETRIES) {
            retryCountRef.current += 1;
            destroyController();
            attemptLoad(songLink);
          } else {
            console.warn(
              "[useSpotifyPlayer] all retries exhausted, load failed",
            );
            setSongLoadFailed(true);
          }
        }, LOAD_TIMEOUT_MS);
      };

      if (controllerRef.current) {
        armLoadTimeout();
        controllerRef.current.loadUri(toSpotifyUri(songLink));
      } else {
        // No timer yet: `initController` arms one when it has an API and an
        // element to build against, which is the first moment there is an embed
        // whose silence means anything.
        pendingSongRef.current = songLink;
        requestApi();
      }
    },
    [armLoadTimeout, destroyController, requestApi, settle],
  );

  // Load the track (and fetch its oEmbed metadata) whenever the song changes.
  //
  // Keyed on the link rather than the Song, because the link is the only part of
  // a Song the embed can act on. A caller may well hand back a new Song object
  // for the same track — the game reducer does exactly that when it merges this
  // hook's own oEmbed metadata onto the round's Song — and reloading on that
  // would drop the player back to Loading and stop the music mid-Clip, then
  // re-fetch, re-merge and do it again.
  const songLink = song?.link;
  useEffect(() => {
    if (!songLink) return;

    currentLinkRef.current = songLink;
    setUnplayableLink(undefined);
    retryCountRef.current = 0;
    setFetchedMetadata(null);
    attemptLoad(songLink);

    let cancelled = false;
    const fetchOembed = (attempt = 0, maxRetries = 3, delay = 1000) => {
      const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(
        songLink,
      )}`;
      fetch(oembedUrl)
        .then((res) => res.json())
        .then((data) => {
          if (cancelled) return;
          setFetchedMetadata({
            link: songLink,
            metadata: {
              trackTitle: data.title,
              artistName: data.author_name,
              thumbnailUrl: data.thumbnail_url,
            },
          });
        })
        .catch((err) => {
          if (cancelled) return;
          if (attempt < maxRetries) {
            setTimeout(
              () => fetchOembed(attempt + 1, maxRetries, delay),
              delay,
            );
          } else {
            console.error(
              "[useSpotifyPlayer] oEmbed metadata failed:",
              err?.message || err,
            );
          }
        });
    };
    fetchOembed();

    return () => {
      cancelled = true;
      if (songLoadTimerRef.current) clearTimeout(songLoadTimerRef.current);
    };
  }, [songLink, attemptLoad]);

  const onPlayClicked = useCallback(() => {
    // The keyboard can ask while the button is still a spinner.
    if (!readyRef.current) return;
    if (wantRef.current) pause();
    else play();
  }, [pause, play]);

  const onRetryLoad = useCallback(() => {
    if (!song || !song.link) return;
    destroyController();
    retryCountRef.current = 0;
    attemptLoad(song.link);
  }, [song, destroyController, attemptLoad]);

  // Tear down the controller and any pending load timer when the hook unmounts
  // (e.g. leaving the game for the menu or final score), mirroring the previous
  // explicit cleanup and stopping playback.
  useEffect(() => {
    return () => {
      destroyController();
      clearPlaybackTimers();
      unsubscribeApiRef.current?.();
      unsubscribeApiRef.current = null;
      if (songLoadTimerRef.current) {
        clearTimeout(songLoadTimerRef.current);
        songLoadTimerRef.current = null;
      }
    };
  }, [destroyController, clearPlaybackTimers]);

  // Everything about playback belongs to the Song that is ready, so a Song that
  // has just been swapped out cannot lend its state to the next one.
  const songReady = songLink !== undefined && readyLink === songLink;

  return {
    embedRef,
    songReady,
    songPlaying: songReady && playback.playing,
    songStarting: songReady && playback.starting,
    songFinished: songReady && playback.finished,
    songLoadFailed,
    metadata: fetchedMetadata?.metadata ?? NO_METADATA,
    metadataLink: fetchedMetadata?.link,
    unplayableLink,
    onPlayClicked,
    play,
    onRetryLoad,
  };
}
