import React, { useState } from "react";
import { Box } from "@mui/material";

import RunSummaryMap from "../RunSummaryMap/RunSummaryMap";
import RunSummaryStrip from "../RunSummaryStrip/RunSummaryStrip";
import TurnDetail from "../TurnDetail/TurnDetail";
import useHasHover from "../../hooks/useHasHover";
import { LANDSCAPE_MEDIA, safeArea } from "../../layout";
import { TurnResult } from "../../types";

interface RunSummaryProps {
  score: number;
  turns: TurnResult[];
  nameInputValue: string;
  onNameInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onScoreFormSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  saving: boolean;
  saved: boolean;
  saveFailed: boolean;
  onShowLeaderboard: () => void;
}

/**
 * The Run summary screen: the map, and along the bottom of it a strip of the
 * Run's ten album covers ending in the score. Picking a cover opens that turn's
 * details above the strip and lights its country.
 *
 * In landscape the strip floats over the bottom of a map that covers the
 * viewport; in portrait it sits under the map in the flow, so the world fits in
 * the band above it. The details card overlays the map in both, rather than
 * pushing it, so opening one never reshapes the world underneath.
 *
 * No player mounts here — a cover identifies its Song and hands off to Spotify,
 * and Explore is where music is actually listened to.
 */
const RunSummary = (props: RunSummaryProps) => {
  const hasHover = useHasHover();
  const [picked, setPicked] = useState<number | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const pickedTurn = picked === null ? undefined : props.turns[picked];
  // Hovering is a pointer's preview; picking holds on every device.
  const highlightedCountry =
    (hasHover ? hovered : null) ?? pickedTurn?.song.country ?? null;

  return (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Box sx={{ flex: "1 1 auto", minHeight: 0 }}>
        <RunSummaryMap
          turns={props.turns}
          highlightedCountry={highlightedCountry}
        />
      </Box>

      <Box
        sx={{
          position: "relative",
          zIndex: 3,
          display: "flex",
          justifyContent: "center",
          px: 1,
          pt: 1,
          pb: safeArea("bottom", 8),
          animation: "panel-enter 320ms var(--ease-snap) 120ms both",
          [LANDSCAPE_MEDIA]: {
            position: "absolute",
            left: 0,
            right: 0,
            bottom: safeArea("bottom", 16),
            px: 2,
            pt: 0,
            pb: 0,
          },
        }}
      >
        {pickedTurn && (
          <Box
            sx={{
              position: "absolute",
              bottom: "100%",
              left: 0,
              right: 0,
              px: 2,
              pb: 1,
              display: "flex",
              justifyContent: "center",
            }}
          >
            <TurnDetail result={pickedTurn} turnNumber={(picked ?? 0) + 1} />
          </Box>
        )}

        <RunSummaryStrip
          score={props.score}
          turns={props.turns}
          nameInputValue={props.nameInputValue}
          onNameInputChange={props.onNameInputChange}
          onScoreFormSubmit={props.onScoreFormSubmit}
          saving={props.saving}
          saved={props.saved}
          saveFailed={props.saveFailed}
          onShowLeaderboard={props.onShowLeaderboard}
          picked={picked}
          onPick={(index) => setPicked(picked === index ? null : index)}
          onCoverHoverChange={setHovered}
        />
      </Box>
    </Box>
  );
};

export default RunSummary;
