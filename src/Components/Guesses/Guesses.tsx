import { useEffect, useState } from "react";
import { Box, Button, Chip, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CancelIcon from "@mui/icons-material/Cancel";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";

import { distanceStepFill, formatDistance } from "../../helpers/distanceStep";
import { MONO } from "../../theme";
import { COLORS } from "../../tokens";
import { Guess } from "../../types";

const GuessRow = ({ guess }: { guess: Guess }) => (
  <Box
    sx={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      px: 1.5,
      py: 0.5,
      borderRadius: 1,
      // Tinted from the palette's own mint and coral rather than from literal
      // rgba, so a row and the country it marks on the map agree.
      bgcolor: alpha(
        guess.correct ? COLORS.mintDeep : COLORS.accent3Deep,
        guess.correct ? 0.16 : 0.1,
      ),
      border: "1px solid",
      borderColor: alpha(
        guess.correct ? COLORS.mintDeep : COLORS.accent3Deep,
        0.32,
      ),
    }}
  >
    <Typography variant="body2">{guess.country}</Typography>
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      {guess.correct ? (
        <CheckCircleIcon sx={{ color: "success.main", fontSize: 20 }} />
      ) : (
        <>
          {guess.distance !== undefined && (
            <Chip
              // The same swatch the guess's country is filled with on the map,
              // so a row and its country read as one thing.
              icon={
                <Box
                  component="span"
                  data-testid="distance-swatch"
                  sx={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    bgcolor: distanceStepFill(guess.distance),
                    border: `1px solid ${COLORS.ink}`,
                  }}
                />
              }
              label={formatDistance(guess.distance)}
              size="small"
              variant="outlined"
              sx={{ fontSize: "0.75rem", height: 24, fontFamily: MONO }}
            />
          )}
          <CancelIcon sx={{ color: "error.main", fontSize: 20 }} />
        </>
      )}
    </Box>
  </Box>
);

interface GuessesProps {
  guesses: Guess[];
  /**
   * The round is over. The reveal and the Next Song button need the room more
   * than the history does, so the board folds itself back up.
   */
  roundOver: boolean;
}

/**
 * The running board of this round's guesses, collapsed by default to its most
 * recent entry — the one the player is reacting to. The rest are one tap away,
 * and fold away again when the round ends. The map already carries the full
 * history, so the panel's job here is to stay small enough that nothing else in
 * it has to scroll.
 */
const Guesses = (props: GuessesProps) => {
  const [expanded, setExpanded] = useState(false);

  const { roundOver } = props;
  useEffect(() => {
    if (roundOver) setExpanded(false);
  }, [roundOver]);

  const latest = props.guesses[props.guesses.length - 1];
  if (!latest) return null;

  const hiddenCount = props.guesses.length - 1;
  const shown = expanded ? props.guesses : [latest];

  return (
    <Stack spacing={0.5} sx={{ mt: 1.5, mx: "auto" }}>
      {shown.map((guess, index) => (
        <GuessRow key={index} guess={guess} />
      ))}

      {hiddenCount > 0 && (
        <Button
          size="small"
          onClick={() => setExpanded((current) => !current)}
          endIcon={expanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
          sx={{ alignSelf: "center", textTransform: "none", py: 0 }}
        >
          {expanded
            ? "Hide earlier guesses"
            : `Show ${hiddenCount} earlier ${
                hiddenCount === 1 ? "guess" : "guesses"
              }`}
        </Button>
      )}
    </Stack>
  );
};

export default Guesses;
