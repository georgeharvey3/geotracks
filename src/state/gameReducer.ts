import countriesJSON from "../countries.json";
import getDistance from "../helpers/getDistance";
import { borderDistanceKm } from "../map/borderDistance";
import getDailySongs from "../helpers/getDailySongs";
import {
  DAILY_RUN_VERSION,
  DailyRunRecord,
  dayString,
} from "../helpers/dailyRun";
import {
  bundledAlbums,
  competitionAlbums,
  libraryWith,
} from "../music/library";
import {
  LibraryAlbum,
  Song,
  SongMetadata,
  Guess,
  TurnOutcome,
  TurnResult,
} from "../types";

export const GAME_MODES = {
  infinite: "infinite",
  competition: "competition",
} as const;

// Points awarded by the guess attempt on which the answer is found.
export const SCORE_VALUES: Record<number, number> = {
  1: 150,
  2: 80,
  3: 60,
  4: 40,
  5: 20,
};

export const NUM_COMPETITION_TURNS = 10;

// Canonical maximum competition score: a perfect run is a first-guess correct
// answer on every turn (SCORE_VALUES[1] * NUM_COMPETITION_TURNS).
// This is the upper bound the leaderboard `.validate` rule enforces (issue #7).
export const MAX_COMPETITION_SCORE = SCORE_VALUES[1]! * NUM_COMPETITION_TURNS;

/**
 * How many cuts of one Album may refuse before the round tries another Album.
 * A refusal is usually the whole record's (a licence that stops at a border),
 * and each further cut costs the player a load to find that out.
 */
const MAX_REFUSED_CUTS = 3;

// `screen` is the app's single router. Explore keeps its own state in its own
// reducer (ADR-0003), but which surface is on screen is decided in one place.
export type Screen =
  | "menu"
  | "scoreboard"
  | "playing"
  | "runSummary"
  | "explore"
  | "suggest"
  // Where Suggestions are reviewed. Not a player's screen: no control anywhere
  // in the app leads to it, and it is reached only by the `#admin` hash. What
  // keeps it shut is not that — it is the RTDB rules, which hand the Suggestions
  // to one uid; this screen is empty for everyone else who finds it.
  | "admin";

export interface GameState {
  screen: Screen;
  // "" until a mode is chosen, then one of GAME_MODES.
  gameMode: string;
  /** The pool the next Song is drawn from, shrinking by one per round. */
  albums: LibraryAlbum[];
  /**
   * The whole Library, never drawn down: what a round reaches back into for
   * another cut of its Album when the embed will not play the one it was
   * handed. The pool above has already let that Album go by then.
   */
  library: LibraryAlbum[];
  dailySongs: Song[];
  dailySongIndex: number;
  song: Song;
  guesses: Guess[];
  submitted: boolean;
  finished: boolean;
  correct: boolean;
  errorMessage: string;
  questionIndex: number;
  turnIndex: number;
  score: number;
  /** Points this round has earned so far: 0 until the answer is named. */
  roundPoints: number;
  /**
   * The cuts the embed loaded this round and would not start.
   * Spotify plays a listener who is not signed in a track's *preview*, and a
   * track with none loads to a play button that does nothing — so the round
   * moves to another cut of the same Album, or failing that to another Album of
   * the same country: either way the answer is the same. Kept so the walk never
   * revisits one.
   */
  unplayableLinks: string[];
  /** Every cut has refused, and the country has no other Album to try. */
  albumUnplayable: boolean;
  /**
   * The Run so far, one entry per retired turn — Competition only, since
   * Infinite has no end to summarise. Cleared when the Run is left behind.
   */
  turns: TurnResult[];
  nameInputValue: string;
  /** Whether this Run's score has been written to the leaderboard. One per Run. */
  scoreSubmitted: boolean;
  /**
   * The country the Suggestion form opens on, as an alpha-2 code, or "" when
   * the screen was reached from the menu with nobody in mind.
   *
   * This is the *whole* of what the game reducer knows about a Suggestion: the
   * router opening a screen with an argument, as `RESUME_RUN` opens one with a
   * record. The form's own state — the fields, their validity, the write in
   * flight — is local to it, and the write goes through `useSuggestions`. The
   * reducer has no business knowing about a Spotify link.
   */
  suggestCountryCode: string;
}

export type GameAction =
  // Infinite's way in. Competition arrives through the three Daily Run actions
  // below instead, so the day's record decides which one the menu offers.
  | { type: "SET_MODE"; mode: string }
  // The live half of the Library, arriving from the database after the app has
  // already rendered on the bundled half.
  | { type: "ALBUMS_LOADED"; albums: LibraryAlbum[]; today: string }
  | { type: "START_RUN" }
  | { type: "RESUME_RUN"; record: DailyRunRecord }
  | { type: "SHOW_RUN_SUMMARY"; record: DailyRunRecord }
  | { type: "SHOW_SCOREBOARD" }
  | { type: "SHOW_EXPLORE" }
  // Dispatched from the `#admin` hash alone — nothing in the UI sends it.
  | { type: "SHOW_ADMIN" }
  // The country code is a prefill and nothing more: Explore dispatches it with
  // the country the player asked about, the menu dispatches it without one.
  | { type: "SHOW_SUGGEST"; countryCode?: string }
  | { type: "SUBMIT_GUESS"; countryAnswer: string }
  | { type: "NEXT_SONG" }
  | { type: "RESET_TO_MENU" }
  | { type: "SET_NAME"; value: string }
  | { type: "SCORE_SUBMITTED" }
  | { type: "SET_SONG_METADATA"; link: string; metadata: SongMetadata }
  // The embed loaded this Song and would not start it. Carries the link, as
  // SET_SONG_METADATA does, so a verdict that outlived its Song is dropped.
  | { type: "SONG_UNPLAYABLE"; link: string };

/**
 * A Song drawn at random from the album pool, with its Album removed so a
 * session never plays the same record twice.
 *
 * This is what every draw *except* Competition's makes. The day's seeded list
 * belongs to the Daily Run alone (issue #49): a player who opens Infinite first
 * would otherwise hear today's Competition Songs, and then walk into the one Run
 * they get that day already holding the answers. The seed is there to make Runs
 * comparable between players, and there is no second Run to fall back on.
 */
function pickRandomSong(albums: LibraryAlbum[]): {
  song: Song;
  albums: LibraryAlbum[];
} {
  const albumIndex = Math.floor(Math.random() * albums.length);
  // Invariant: the album pool outlasts any session (it only shrinks by one per
  // round), so a random in-range index always lands on an album with at least
  // one track.
  const album = albums[albumIndex]!;
  const trackIndex = Math.floor(Math.random() * album.tracks.length);

  return {
    song: {
      country: album.country,
      link: album.tracks[trackIndex]!,
      album: album.album_name,
    },
    albums: albums.filter((_, index) => index !== albumIndex),
  };
}

/**
 * The next Song of the day's seeded ten — Competition's draw, and the only one
 * that walks `dailySongIndex`. Past the end of the list the day has nothing left
 * to say, so it falls back to a random draw; with 784 Albums that is
 * unreachable, but a pool too small to seed ten Songs from must still yield a
 * Song rather than nothing.
 */
function pickDailySong(
  albums: LibraryAlbum[],
  dailySongs: Song[],
  dailySongIndex: number,
): { song: Song; albums: LibraryAlbum[]; dailySongIndex: number } {
  const song = dailySongs[dailySongIndex];
  if (song === undefined) {
    return { ...pickRandomSong(albums), dailySongIndex };
  }

  // The Song is already chosen; its Album leaves the pool so a later random
  // draw cannot land on the record the day has already spent.
  const albumIndex = albums.findIndex((a) => a.album_name === song.album);

  return {
    song,
    albums:
      albumIndex >= 0
        ? albums.filter((_, index) => index !== albumIndex)
        : albums,
    dailySongIndex: dailySongIndex + 1,
  };
}

export function createInitialState(
  albums: LibraryAlbum[] = bundledAlbums,
  today: string = dayString(new Date()),
): GameState {
  // Competition draws from the Library as it stood before today: a Community
  // album added by a deploy must not change the day's ten under anyone
  // part-way through them. Every other draw below takes the whole Library, so
  // Explore and Infinite have it the moment it ships.
  const dailySongs = getDailySongs(competitionAlbums(albums, today));
  // The Song the menu is standing on is the one Infinite opens with, and no
  // mode has been chosen yet — so it is drawn at random and the day is still
  // whole. `START_RUN` is what spends the day's first Song.
  const picked = pickRandomSong(albums);

  return {
    screen: "menu",
    gameMode: "",
    albums: picked.albums,
    library: albums,
    dailySongs,
    dailySongIndex: 0,
    song: picked.song,
    guesses: [],
    submitted: false,
    finished: false,
    correct: false,
    errorMessage: "",
    questionIndex: 0,
    turnIndex: 0,
    score: 0,
    roundPoints: 0,
    unplayableLinks: [],
    albumUnplayable: false,
    turns: [],
    nameInputValue: "",
    scoreSubmitted: false,
    suggestCountryCode: "",
  };
}

// Fields reset at the start of each new round (next song / return to menu).
const roundReset = {
  guesses: [] as Guess[],
  submitted: false,
  finished: false,
  correct: false,
  errorMessage: "",
  roundPoints: 0,
  unplayableLinks: [] as string[],
  albumUnplayable: false,
};

// Fields reset when a Run begins or is left behind: everything a Run
// accumulates, back to nothing.
const runReset = {
  ...roundReset,
  questionIndex: 0,
  turnIndex: 0,
  score: 0,
  turns: [] as TurnResult[],
  nameInputValue: "",
  scoreSubmitted: false,
};

/**
 * Open Competition on the day's first Song. The Run is *the day's seeded ten*,
 * so it is anchored at index 0 whatever else the session has drawn from the
 * list already — a Run that opened halfway down it would not be the Run
 * everyone else played.
 */
function startRun(state: GameState): GameState {
  const picked = pickDailySong(state.albums, state.dailySongs, 0);

  return {
    ...state,
    ...runReset,
    screen: "playing",
    gameMode: GAME_MODES.competition,
    song: picked.song,
    albums: picked.albums,
    dailySongIndex: picked.dailySongIndex,
  };
}

/**
 * The day's record, back as the Run it describes — the inbound half of the
 * mapping `dailyRunRecordFrom` is the outbound half of. Both directions are
 * written out field by field on purpose (ADR-0004): a field that matters to
 * persistence cannot be renamed without walking past them.
 */
function resumedRun(state: GameState, record: DailyRunRecord): GameState {
  // `dailySongIndex` is the *next* Song to draw, so the one in flight is the
  // one before it.
  const song = state.dailySongs[record.dailySongIndex - 1];
  // Fail open: a record we cannot land a Song from is a bug of ours, and the
  // player should get their Run rather than a dead button.
  if (!song) return startRun(state);

  const { round } = record;
  return {
    ...state,
    screen: "playing",
    gameMode: GAME_MODES.competition,
    song,
    dailySongIndex: record.dailySongIndex,
    turnIndex: record.turnIndex,
    questionIndex: record.turnIndex,
    score: record.score,
    turns: record.turns,
    scoreSubmitted: record.scoreSubmitted,
    nameInputValue: "",
    // The round in flight comes back with the Run. Restoring to a clean turn
    // boundary would let two wrong guesses plus a reload buy back a fresh
    // 150-point first attempt.
    guesses: round.guesses,
    submitted: round.guesses.length > 0,
    finished: round.finished,
    correct: round.correct,
    roundPoints: round.roundPoints,
    // Not part of the record: a reload hands back the day's own cut, and if
    // the embed still refuses it the swap simply happens again.
    unplayableLinks: [],
    albumUnplayable: false,
    errorMessage:
      round.finished && !round.correct ? `Answer was: ${song.country}` : "",
  };
}

/** The other way a record comes back: a Run already played, as its summary. */
function reopenedRunSummary(
  state: GameState,
  record: DailyRunRecord,
): GameState {
  return {
    ...state,
    ...runReset,
    screen: "runSummary",
    gameMode: GAME_MODES.competition,
    turnIndex: NUM_COMPETITION_TURNS,
    dailySongIndex: record.dailySongIndex,
    score: record.score,
    turns: record.turns,
    // Load-bearing: without it the name box comes back, and one score goes onto
    // the append-only leaderboard every time the summary is reopened.
    scoreSubmitted: record.scoreSubmitted,
  };
}

/**
 * The Run as the day's record, or `null` when the player is not on one. The
 * status is read from the Run's own turn count rather than the screen: the
 * record has to still read "finished" long after the player walked back to the
 * menu. See ADR-0004 for why this is a hand-mapped record and not a state dump.
 */
export function dailyRunRecordFrom(
  state: GameState,
  day: string,
): DailyRunRecord | null {
  if (state.gameMode !== GAME_MODES.competition) return null;

  return {
    v: DAILY_RUN_VERSION,
    date: day,
    status:
      state.turnIndex >= NUM_COMPETITION_TURNS ? "finished" : "in-progress",
    turnIndex: state.turnIndex,
    score: state.score,
    dailySongIndex: state.dailySongIndex,
    scoreSubmitted: state.scoreSubmitted,
    turns: state.turns,
    round: {
      guesses: state.guesses,
      finished: state.finished,
      correct: state.correct,
      roundPoints: state.roundPoints,
    },
  };
}

/**
 * The finished round, snapshotted as the Run's record of it. Called as the round
 * is retired, so `state` is still the round that just ended.
 */
function turnResultFrom(state: GameState): TurnResult {
  const outcome: TurnOutcome = !state.correct
    ? "missed"
    : state.guesses.length === 1
      ? "named-first"
      : "named-later";

  return {
    song: state.song,
    outcome,
    attempts: state.guesses.length,
    points: state.roundPoints,
  };
}

/**
 * The round's Album, looked up by name and country in the whole Library rather
 * than the pool, which let it go when the round drew it.
 */
function libraryAlbum(state: GameState): LibraryAlbum | undefined {
  return state.library.find(
    (candidate) =>
      candidate.album_name === state.song.album &&
      candidate.country === state.song.country,
  );
}

/**
 * The next cut of the round's Album after `failed`, skipping every link in
 * `tried`, or undefined when none is left.
 */
function anotherCut(
  state: GameState,
  failed: string,
  tried: string[],
): string | undefined {
  const album = libraryAlbum(state);
  if (!album) return undefined;

  const { tracks } = album;
  const from = tracks.indexOf(failed);
  for (let step = 1; step <= tracks.length; step++) {
    const link = tracks[(from + step) % tracks.length];
    if (link !== undefined && !tried.includes(link)) return link;
  }
  return undefined;
}

/**
 * Another Album of the round's country, for when its own will not play here.
 * It comes from the pool, so it is not one this session has already played, and
 * in Competition it is never one of the day's ten, which have turns of their own.
 */
function anotherAlbum(
  state: GameState,
  tried: string[],
): LibraryAlbum | undefined {
  const spokenFor =
    state.gameMode === GAME_MODES.competition
      ? state.dailySongs.map((song) => song.album)
      : [];
  return state.albums.find(
    (album) =>
      album.country === state.song.country &&
      album.album_name !== state.song.album &&
      !spokenFor.includes(album.album_name) &&
      album.tracks.some((link) => !tried.includes(link)),
  );
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case "SET_MODE":
      return { ...state, gameMode: action.mode, screen: "playing" };

    // Starting the Daily Run spends the day. Nothing here consults storage —
    // the day's record is read above the reducer and arrives on the action.
    case "START_RUN":
      return startRun(state);

    case "RESUME_RUN":
      return resumedRun(state, action.record);

    // Today's Run, seen again. A finished Run outlives the session that played
    // it, so its summary is reopened from the record rather than from state.
    case "SHOW_RUN_SUMMARY":
      return reopenedRunSummary(state, action.record);

    // The live albums have arrived. The bundled half rendered the app already,
    // so this is a **top-up**: the pool gains what it has never seen, and the
    // day's ten are recomputed now that the pool they seed from is whole.
    //
    // Appending is safe rather than merely convenient — an album that has just
    // arrived cannot already have been drawn, so nothing here can resurrect a
    // Song this session has played. Recomputing `dailySongs` is safe because
    // Competition is shut until this lands (ADR-0007): a Run seeded from a
    // partial pool would play a different ten onto the same leaderboard with
    // nothing looking wrong, so the menu refuses to start one. The guard below
    // says the same thing in the reducer, where it cannot be forgotten.
    case "ALBUMS_LOADED": {
      if (state.gameMode === GAME_MODES.competition) return state;

      const held = new Set(state.albums.map((album) => album.album_name));
      const fresh = action.albums.filter(
        (album) => !held.has(album.album_name),
      );

      return {
        ...state,
        albums: [...state.albums, ...fresh],
        library: libraryWith(action.albums),
        dailySongs: getDailySongs(
          competitionAlbums(libraryWith(action.albums), action.today),
        ),
      };
    }

    case "SHOW_SCOREBOARD":
      return { ...state, screen: "scoreboard" };

    case "SHOW_ADMIN":
      return { ...state, screen: "admin" };

    case "SHOW_EXPLORE":
      return { ...state, screen: "explore" };

    case "SHOW_SUGGEST":
      return {
        ...state,
        screen: "suggest",
        suggestCountryCode: action.countryCode ?? "",
      };

    case "SUBMIT_GUESS": {
      const { countryAnswer } = action;
      const guessedCountry = countriesJSON.find(
        (country) => country.name.toLowerCase() === countryAnswer.toLowerCase(),
      );

      if (!guessedCountry) {
        return {
          ...state,
          errorMessage: `Unrecognised country: '${countryAnswer}'`,
        };
      }

      if (countryAnswer.toLowerCase() === state.song.country.toLowerCase()) {
        // Correct: award the points for this attempt number.
        const scoreDelta = SCORE_VALUES[state.guesses.length + 1] ?? 0;

        return {
          ...state,
          submitted: true,
          errorMessage: "",
          guesses: [
            ...state.guesses,
            { country: countryAnswer, correct: true },
          ],
          finished: true,
          correct: true,
          score: state.score + scoreDelta,
          // Banked here so the Turn result can copy it rather than re-derive
          // the scoring rule in a second place.
          roundPoints: scoreDelta,
        };
      }

      // Incorrect: record how far the guess's border is from the answer's.
      // Every wrong guess carries it — the hint is always on.
      const correctCountry = countriesJSON.find(
        (country) => country.name === state.song.country,
      )!;

      const distance =
        borderDistanceKm(guessedCountry.code, correctCountry.code) ??
        // Only for a country with no geography at all; centre to centre is
        // still a distance, where nothing would leave a gap in the board.
        Math.round(
          getDistance(
            parseFloat(guessedCountry.lat),
            parseFloat(guessedCountry.lon),
            parseFloat(correctCountry.lat),
            parseFloat(correctCountry.lon),
          ),
        );

      const guesses = [
        ...state.guesses,
        { country: countryAnswer, correct: false, distance },
      ];

      // Out of attempts after 5 wrong guesses: reveal the answer.
      const outOfGuesses = guesses.length > 4;

      return {
        ...state,
        submitted: true,
        errorMessage: outOfGuesses ? `Answer was: ${state.song.country}` : "",
        guesses,
        finished: outOfGuesses,
      };
    }

    case "NEXT_SONG": {
      if (!state.finished) {
        return state;
      }

      // Everything the next round inherits except the Song itself, which each
      // branch below draws from its own list.
      const withRoundCleared: GameState = {
        ...state,
        ...roundReset,
        questionIndex: state.questionIndex + 1,
      };

      // Which list the next Song comes off is the whole of issue #49: the day's
      // seeded ten are Competition's, and Infinite draws at random beside them.
      if (state.gameMode === GAME_MODES.competition) {
        const picked = pickDailySong(
          state.albums,
          state.dailySongs,
          state.dailySongIndex,
        );
        const reachedFinalTurn = state.turnIndex === NUM_COMPETITION_TURNS - 1;

        return {
          ...withRoundCleared,
          song: picked.song,
          albums: picked.albums,
          dailySongIndex: picked.dailySongIndex,
          turnIndex: state.turnIndex + 1,
          // The retired turn joins the Run's record. Only Competition keeps one:
          // Infinite never ends, so nothing would ever read it.
          turns: [...state.turns, turnResultFrom(state)],
          screen: reachedFinalTurn ? "runSummary" : withRoundCleared.screen,
        };
      }

      const picked = pickRandomSong(state.albums);
      return { ...withRoundCleared, song: picked.song, albums: picked.albums };
    }

    case "RESET_TO_MENU": {
      // The menu is nobody's mode, so its Song is a random one and the day is
      // left exactly as the player left it.
      const picked = pickRandomSong(state.albums);

      return {
        ...state,
        // Leaving the screen discards the Run *from state*. The day's record
        // outlives it in storage — that is what the menu reads to decide
        // whether today's Run is still to play, half-played or done.
        ...runReset,
        screen: "menu",
        gameMode: "",
        song: picked.song,
        albums: picked.albums,
        // The home button is the only way off the Suggestion form, so this is
        // where the country it opened on stops being anybody's business.
        suggestCountryCode: "",
      };
    }

    case "SET_NAME":
      return action.value.length <= 10
        ? { ...state, nameInputValue: action.value }
        : state;

    case "SCORE_SUBMITTED":
      return { ...state, scoreSubmitted: true };

    // The embed loaded the Song and then would not start it. The round is not
    // lost and the answer does not change: the Song is one cut of an Album, and
    // the Album's country is what the player is guessing, so any other cut of
    // it is the same question. Walk forward from the one that refused, wrapping,
    // to the first not yet tried. After a few refusals the Album itself is the
    // likely problem, so the round moves to another Album of the same country,
    // which is still the same question.
    case "SONG_UNPLAYABLE": {
      if (action.link !== state.song.link) return state;
      if (state.unplayableLinks.includes(action.link)) return state;

      const unplayableLinks = [...state.unplayableLinks, action.link];
      const cut = anotherCut(state, action.link, unplayableLinks);

      // The count is of the round's current Album: a replacement gets its own.
      const tracks = libraryAlbum(state)?.tracks ?? [];
      const refused = unplayableLinks.filter((link) => tracks.includes(link));
      if (cut === undefined || refused.length >= MAX_REFUSED_CUTS) {
        const album = anotherAlbum(state, unplayableLinks);
        const link = album?.tracks.find(
          (track) => !unplayableLinks.includes(track),
        );
        if (album && link !== undefined) {
          return {
            ...state,
            unplayableLinks,
            albums: state.albums.filter((other) => other !== album),
            song: { country: album.country, album: album.album_name, link },
          };
        }
      }

      return cut === undefined
        ? { ...state, unplayableLinks, albumUnplayable: true }
        : {
            ...state,
            unplayableLinks,
            // A bare Song: the new cut fetches its own title and artwork.
            song: {
              country: state.song.country,
              album: state.song.album,
              link: cut,
            },
          };
    }

    case "SET_SONG_METADATA":
      // Keyed by the link it was fetched for, so a late-resolving fetch cannot
      // put one Song's title on the next one.
      return action.link === state.song.link
        ? { ...state, song: { ...state.song, ...action.metadata } }
        : state;

    default:
      return state;
  }
}
