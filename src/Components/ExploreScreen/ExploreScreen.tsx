import React, { useEffect, useLayoutEffect, useRef } from "react";

import Explore from "../Explore/Explore";
import { useExplore } from "../../context/ExploreContext";
import { useGame } from "../../context/GameContext";
import { currentSong } from "../../state/exploreReducer";
import { countryCodeByName } from "../../map/geography";
import useSpotifyPlayer from "../../hooks/useSpotifyPlayer";
import useKeyboardShortcuts from "../../hooks/useKeyboardShortcuts";

/**
 * Container for the Explore screen. Owns the Spotify player and keyboard seams
 * and wires them to the Explore reducer via context, so <Explore> stays purely
 * presentational.
 *
 * Unmounting this stops the music: the player hook tears its controller down,
 * and the LEAVE below lets the chosen country go with it. The queues live above
 * it, in the provider, so they survive the trip.
 */
const ExploreScreen = () => {
  const { state, dispatch } = useExplore();
  // The one place the two reducers meet, and only as a router call: Explore
  // knows which country was asked about, and the game reducer is what decides
  // what is on screen (ADR-0003). The code travels as an argument to the screen
  // being opened, exactly as a Daily Run record does.
  const { dispatch: dispatchGame } = useGame();
  const countryInputRef = useRef<HTMLInputElement>(null);
  const song = currentSong(state);
  // No Clip cap: Explore is a listening surface, so a listener signed in to
  // Spotify hears the whole Song.
  const player = useSpotifyPlayer(song);
  const wasReadyRef = useRef(false);
  const wasFinishedRef = useRef(false);

  const skip = () => dispatch({ type: "SKIP" });

  // Leaving the screen unchooses the country, so coming back offers the map
  // with nothing playing instead of picking the last Song up mid-flight.
  // A *layout* effect, deliberately: a dispatch from a passive cleanup while
  // this subtree is being deleted is dropped on the floor and never reaches the
  // reducer, so the country would survive the trip after all.
  useLayoutEffect(() => () => dispatch({ type: "LEAVE" }), [dispatch]);

  useKeyboardShortcuts({
    inputRef: countryInputRef,
    onPlay: player.onPlayClicked,
    onNext: skip,
  });

  // Choosing a country and skipping both start playing by themselves: the
  // click on the map is the user gesture, on every device. Fire only on the
  // not-ready -> ready transition, so a re-render can't restart a Song the
  // player has since paused. A layout effect, so the button never paints as
  // Play on the way to playing.
  useLayoutEffect(() => {
    const becameReady = !wasReadyRef.current && player.songReady;
    wasReadyRef.current = player.songReady;
    if (becameReady) player.play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.songReady]);

  // A Song that runs out advances the queue, so choosing a country yields
  // continuous listening. Pausing never reaches here, so pause means pause.
  useEffect(() => {
    const justFinished = !wasFinishedRef.current && player.songFinished;
    wasFinishedRef.current = player.songFinished;
    if (justFinished) skip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.songFinished]);

  // A Song the embed loaded and would not start is skipped like one that
  // ended: Explore has a queue, and the next Song is the answer it already has
  // for a Song that is over. The link check keeps a verdict on the Song just
  // skipped from skipping the next one too.
  const { unplayableLink } = player;
  useEffect(() => {
    if (unplayableLink !== undefined && unplayableLink === song?.link) skip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unplayableLink]);

  const onFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.target as HTMLFormElement);
    const country = formData.get("myCountry") as string | null;
    if (country) dispatch({ type: "SELECT_COUNTRY", country });
  };

  // Merge live oEmbed metadata onto the Song for display — only the metadata
  // fetched for this Song, so a fetch that resolves after a skip is ignored.
  const metadata = player.metadataLink === song?.link ? player.metadata : {};
  const displayedSong = song && { ...song, ...metadata };

  return (
    <Explore
      playableCountries={state.playableCountries}
      country={state.country}
      song={displayedSong}
      songReady={player.songReady}
      songLoadFailed={player.songLoadFailed}
      songFinished={player.songFinished}
      songPlaying={player.songPlaying}
      songStarting={player.songStarting}
      onRetryLoad={player.onRetryLoad}
      onPlayClicked={player.onPlayClicked}
      onSkipClicked={skip}
      onSelectCountry={(country) =>
        dispatch({ type: "SELECT_COUNTRY", country })
      }
      askedAboutCountry={state.askedAbout}
      onAskAboutCountry={(country) => dispatch({ type: "ASK_ABOUT", country })}
      onSuggestClicked={() =>
        dispatchGame({
          type: "SHOW_SUGGEST",
          ...(state.askedAbout
            ? { countryCode: countryCodeByName(state.askedAbout) }
            : {}),
        })
      }
      onFormSubmit={onFormSubmit}
      embedRef={player.embedRef}
      countryInputRef={countryInputRef}
    />
  );
};

export default ExploreScreen;
