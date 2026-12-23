import { useMemo } from "react";
import { useMediaQuery } from "@mui/material";
import { Marker } from "react-simple-maps";

import BaseMap from "./BaseMap";
import { distanceStepFill, formatDistance } from "../../helpers/distanceStep";
import { GAME_MAP_INSETS, LANDSCAPE_QUERY } from "../../layout";
import { MAP_FILLS } from "../../map/fills";
import {
  Coordinates,
  countryCodeByName,
  countryCoordinates,
  countryNameByCode,
} from "../../map/geography";
import { MONO } from "../../theme";
import { COLORS } from "../../tokens";
import { Guess } from "../../types";

// Sizes of the distance chip in screen units at zoom 1; the base map hands back
// the 1/zoom counter-scale that keeps them there.
const CHIP_HEIGHT = 16;
const CHIP_FONT_SIZE = 9;
// Wide enough for one mono character at CHIP_FONT_SIZE.
const CHIP_CHAR_WIDTH = 5.6;
// Room on the left of the text for the swatch, and padding on the right.
const CHIP_PADDING = 22;
const SWATCH_RADIUS = 3.5;

type GuessState = "correct" | "wrong" | "answer";

/** A wrong guess re-presented on the map: where it was, and how far it was. */
type DistanceMark = {
  code: string;
  coordinates: Coordinates;
  distanceKm: number;
};

interface WorldMapProps {
  /** Every guess of the round, whoever committed it — map or text box. */
  guesses: Guess[];
  /** The correct country for this round, revealed once `finished`. */
  answer: string;
  finished: boolean;
  onCommit: (countryName: string) => void;
}

/**
 * The map as the game's unified board: it marks every guess of the round
 * whichever input committed it, and reveals the answer when the round ends.
 * Everything about how a country is picked comes from <BaseMap>; this supplies
 * only what a pick means here (ADR-0003).
 *
 * A wrong guess is filled with its distance step and carries a chip with the
 * distance itself — border to border, and "borders" when the two touch
 * (ADR-0011). Both always show: there is no switch to turn them off.
 */
const WorldMap = (props: WorldMapProps) => {
  const guessByCode = useMemo(() => {
    const entries = props.guesses.flatMap((guess) => {
      const code = countryCodeByName(guess.country);
      return code ? [[code, guess] as const] : [];
    });
    return new Map(entries);
  }, [props.guesses]);

  const answerCode = countryCodeByName(props.answer);
  const revealAnswer =
    props.finished && !props.guesses.some((guess) => guess.correct);

  // What the round last had to say, and so what should be in sight: the answer
  // once it is revealed, otherwise the latest guess. A typed guess and a missed
  // answer are often off screen, in portrait above all, where two thirds of the
  // world is.
  const latestGuess = props.guesses[props.guesses.length - 1];
  const focusCode = revealAnswer
    ? answerCode
    : latestGuess && countryCodeByName(latestGuess.country);
  const landscape = useMediaQuery(LANDSCAPE_QUERY, { noSsr: true });

  const stateFor = (code: string): GuessState | undefined => {
    const guess = guessByCode.get(code);
    if (guess) return guess.correct ? "correct" : "wrong";
    if (revealAnswer && code === answerCode) return "answer";
    return undefined;
  };

  const fillFor = (code: string | undefined, previewed: boolean): string => {
    if (code === undefined) return MAP_FILLS.inertLand;

    switch (stateFor(code)) {
      // The answer takes mint whether the player named it or not: the nearest
      // distance step is amber, and a pear answer would read as one more guess.
      case "correct":
      case "answer":
        return COLORS.mintDeep;
      case "wrong": {
        const distance = guessByCode.get(code)?.distance;
        return distance === undefined
          ? MAP_FILLS.land
          : distanceStepFill(distance);
      }
      default:
        // The round is over: nothing left to preview, so nothing highlights.
        if (previewed && !props.finished) return MAP_FILLS.highlight;
        return MAP_FILLS.land;
    }
  };

  const distanceMarks: DistanceMark[] = [...guessByCode].flatMap(
    ([code, guess]) => {
      const coordinates = countryCoordinates(code);
      if (guess.correct || !coordinates || guess.distance === undefined) {
        return [];
      }
      return [{ code, coordinates, distanceKm: guess.distance }];
    },
  );

  const answerCoordinates =
    revealAnswer && answerCode ? countryCoordinates(answerCode) : undefined;

  return (
    <BaseMap
      fillFor={fillFor}
      // Once the round is over the map stops taking guesses altogether.
      selectable={() => !props.finished}
      labelFor={(code) =>
        props.finished ? undefined : countryNameByCode(code)
      }
      // Arrived at from a page standing on this same map in the dark, so the
      // way in is the night coming off it.
      veil="lift"
      // A guess is irreversible, so on touch it costs a tap to arm first.
      armOnTouch
      onCommit={props.onCommit}
      focusCode={focusCode}
      insets={landscape ? GAME_MAP_INSETS.landscape : GAME_MAP_INSETS.portrait}
      // Every guess and the reveal carry an outline: on cream land the nearest
      // distance step is barely 1.3:1 against the land underneath it.
      marked={(code) => stateFor(code) !== undefined}
      countryAttributes={(code) => ({ "data-guess-state": stateFor(code) })}
      overlay={(fixed) => (
        <>
          {distanceMarks.map(({ code, coordinates, distanceKm }) => {
            const text = formatDistance(distanceKm);
            const width = text.length * CHIP_CHAR_WIDTH + CHIP_PADDING;
            return (
              <Marker key={`distance-${code}`} coordinates={coordinates}>
                {/* Fixed on-screen size: a chip that grew with the zoom would
                    blanket the countries the player zoomed in to reach. */}
                <g
                  data-testid={`map-distance-${code}`}
                  transform={`scale(${fixed})`}
                  pointerEvents="none"
                >
                  <rect
                    x={-width / 2}
                    y={-CHIP_HEIGHT / 2}
                    width={width}
                    height={CHIP_HEIGHT}
                    rx={CHIP_HEIGHT / 2}
                    fill={COLORS.paper}
                    stroke={COLORS.ink}
                    strokeWidth={1}
                  />
                  {/* The step's swatch, so a chip that covers its own small
                      country still says how near it was. */}
                  <circle
                    cx={-width / 2 + 8}
                    r={SWATCH_RADIUS}
                    fill={distanceStepFill(distanceKm)}
                    stroke={COLORS.ink}
                    strokeWidth={0.75}
                  />
                  <text
                    x={5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={CHIP_FONT_SIZE}
                    fontWeight={600}
                    fontFamily={MONO}
                    fill={COLORS.ink}
                  >
                    {text}
                  </text>
                </g>
              </Marker>
            );
          })}

          {answerCoordinates && (
            <Marker coordinates={answerCoordinates}>
              {/* A missed answer pulses, so a small one is found at a glance.
                  Reduced motion stops the animation in place (index.css). */}
              <g
                data-testid="map-answer-pulse"
                transform={`scale(${fixed})`}
                pointerEvents="none"
              >
                <circle
                  className="answer-pulse"
                  r={10}
                  fill="none"
                  stroke={COLORS.ink}
                  strokeWidth={2}
                />
              </g>
            </Marker>
          )}
        </>
      )}
    />
  );
};

export default WorldMap;
