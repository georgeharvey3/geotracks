import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  IconButton,
  Stack,
  TextField,
  Typography,
  alpha,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";

import AlbumArt from "../AlbumArt/AlbumArt";
import { OUTCOME_FILLS } from "../../map/fills";
import { NUM_COMPETITION_TURNS } from "../../state/gameReducer";
import { MONO } from "../../theme";
import { TurnResult } from "../../types";
import type { Theme } from "@mui/material/styles";

const COVER_SIZE = 76;
const SCORE_TILE_WIDTH = 210;
// How far the covers fade out where more of them are scrolled out of sight.
const FADE_WIDTH = 40;

// The covers fade into whichever edge has more of them past it: on a phone
// only two fit beside the score, and a clean cut at a cover's edge reads as
// the end of the Run.
const fadeTo = (direction: "left" | "right") => (theme: Theme) =>
  `linear-gradient(to ${direction}, ${alpha(
    theme.palette.background.paper,
    0,
  )}, ${theme.palette.background.paper})`;

interface RunSummaryStripProps {
  score: number;
  /** One entry per turn of the Run, in the order they were played. */
  turns: TurnResult[];
  nameInputValue: string;
  onNameInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onScoreFormSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  /** True while the leaderboard write is in flight. */
  saving: boolean;
  /** True once this Run's score is on the leaderboard: one write per Run. */
  saved: boolean;
  /** True when the last attempt to save failed, so the player can try again. */
  saveFailed: boolean;
  onShowLeaderboard: () => void;
  /** The turn whose details are open, by index, or null. */
  picked: number | null;
  /** Opens a turn's details, or closes them when it is already open. */
  onPick: (index: number) => void;
  /** Lights a cover's country on the map (pointer devices only). */
  onCoverHoverChange: (country: string | null) => void;
}

/**
 * The Run summary's strip: ten album covers along the bottom of the map, in
 * the order they were played, and the score at the end of them.
 *
 * The score and the name box are one tile, score on top, because the name box
 * means nothing without the number it would save. The tile is pinned to the
 * strip's right edge, so on a phone, where the covers scroll, the score is
 * still on screen.
 */
const RunSummaryStrip = (props: RunSummaryStripProps) => {
  const named = props.turns.filter(
    (result) => result.outcome !== "missed",
  ).length;

  // Which ends of the covers are scrolled out of sight. Both false until
  // measured, and always false where nothing overflows.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ before: false, after: false });

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const { scrollLeft, scrollWidth, clientWidth } = scroller;
    const before = scrollLeft > 1;
    const after = scrollLeft + clientWidth < scrollWidth - 1;
    setHidden((current) =>
      current.before === before && current.after === after
        ? current
        : { before, after },
    );
  }, []);

  useLayoutEffect(() => {
    measure();
    const scroller = scrollerRef.current;
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [measure, props.turns.length]);

  // One screenful of covers: the width the score tile leaves them.
  const showMore = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollBy({
      left: Math.max(
        COVER_SIZE,
        scroller.clientWidth - SCORE_TILE_WIDTH - FADE_WIDTH,
      ),
      behavior: "smooth",
    });
  };

  return (
    <Box
      ref={scrollerRef}
      onScroll={measure}
      data-testid="run-strip"
      sx={{
        display: "flex",
        maxWidth: "100%",
        overflowX: "auto",
        // The map claims every touch gesture for pan/zoom; the strip needs its
        // own back so its covers can be scrolled.
        touchAction: "pan-x",
        bgcolor: "background.paper",
        border: "1.5px solid",
        borderColor: "text.primary",
        borderRadius: "20px",
        boxShadow: "0 16px 34px -20px rgba(18, 23, 27, 0.45)",
      }}
    >
      {/* Pinned to the left edge with no width of its own, so it takes no room
          from the covers and stays put as they scroll under it. */}
      <Box
        aria-hidden
        sx={{
          position: "sticky",
          left: 0,
          zIndex: 1,
          width: 0,
          flexShrink: 0,
          pointerEvents: "none",
        }}
      >
        <Box
          sx={{
            position: "absolute",
            inset: "0 auto 0 0",
            width: FADE_WIDTH,
            background: fadeTo("left"),
            opacity: hidden.before ? 1 : 0,
            transition: "opacity 160ms",
          }}
        />
      </Box>

      <Stack direction="row" spacing={1} sx={{ p: 1, flexShrink: 0 }}>
        {props.turns.map((result, index) => (
          <Box
            // The same Song can only recur across Runs, never within one, but
            // the index is in the key regardless: the strip is an ordered record.
            key={`${index}-${result.song.link}`}
            component="button"
            type="button"
            data-turn-outcome={result.outcome}
            aria-pressed={props.picked === index}
            onClick={() => props.onPick(index)}
            onMouseEnter={() => props.onCoverHoverChange(result.song.country)}
            onMouseLeave={() => props.onCoverHoverChange(null)}
            sx={{
              flexShrink: 0,
              width: COVER_SIZE + 8,
              p: 0.5,
              border: "none",
              borderRadius: "14px",
              cursor: "pointer",
              bgcolor:
                props.picked === index ? "action.selected" : "transparent",
              font: "inherit",
              color: "inherit",
              textAlign: "left",
              "&:hover": { bgcolor: "action.hover" },
            }}
          >
            <Box sx={{ position: "relative" }}>
              <AlbumArt
                src={result.song.thumbnailUrl}
                alt={result.song.album}
                size={COVER_SIZE}
              />
              {/* The outcome colour is the map's own, so a cover and its
                  country read as the same mark. */}
              <Box
                sx={{
                  position: "absolute",
                  left: 4,
                  bottom: 4,
                  px: 0.75,
                  borderRadius: 999,
                  border: "1.5px solid",
                  borderColor: "text.primary",
                  bgcolor: OUTCOME_FILLS[result.outcome],
                  fontFamily: MONO,
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {result.points}
              </Box>
            </Box>
            <Typography sx={{ fontSize: 11, fontWeight: 600, mt: 0.5 }} noWrap>
              {index + 1}. {result.song.country}
            </Typography>
          </Box>
        ))}
      </Stack>

      <Box
        sx={{
          position: "sticky",
          right: 0,
          zIndex: 2,
          flexShrink: 0,
          width: SCORE_TILE_WIDTH,
          p: 1.5,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: 1,
          textAlign: "left",
          bgcolor: "background.paper",
          borderLeft: "1.5px solid",
          borderColor: "divider",
        }}
      >
        {hidden.after && (
          <Box
            sx={{
              position: "absolute",
              top: 0,
              bottom: 0,
              right: "100%",
              width: FADE_WIDTH,
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              pr: 0.5,
              background: fadeTo("right"),
              pointerEvents: "none",
            }}
          >
            <IconButton
              aria-label="More turns"
              onClick={showMore}
              size="small"
              sx={{
                pointerEvents: "auto",
                bgcolor: "background.paper",
                color: "text.primary",
                border: "1.5px solid",
                borderColor: "text.primary",
                "&:hover": { bgcolor: "background.paper" },
              }}
            >
              <ChevronRightIcon fontSize="small" />
            </IconButton>
          </Box>
        )}

        <Box>
          <Typography
            data-testid="run-score"
            sx={{
              fontFamily: MONO,
              fontWeight: 700,
              fontSize: 32,
              lineHeight: 1,
            }}
          >
            {props.score}
          </Typography>
          {/* The score alone doesn't say whether it came from lucky third
              guesses or clean first ones. */}
          <Typography variant="caption" sx={{ color: "text.secondary" }}>
            points · {named} of {NUM_COMPETITION_TURNS} named
          </Typography>
        </Box>

        {props.saved ? (
          <Stack spacing={1} alignItems="flex-start">
            <Stack direction="row" spacing={0.5} alignItems="center">
              <CheckCircleIcon fontSize="small" color="success" />
              {/* A Daily Run reopened on a later visit knows the score went in
                  but not what it went in under: the name lived on the screen
                  the player has since left, and is not part of the record. */}
              <Typography variant="body2">
                {props.nameInputValue
                  ? `Saved as ${props.nameInputValue}`
                  : "Saved to the leaderboard"}
              </Typography>
            </Stack>
            <Button
              variant="outlined"
              size="small"
              startIcon={<EmojiEventsIcon />}
              onClick={props.onShowLeaderboard}
            >
              Leaderboard
            </Button>
          </Stack>
        ) : (
          <form onSubmit={props.onScoreFormSubmit}>
            <Stack spacing={1}>
              <TextField
                placeholder="Your name"
                name="score"
                value={props.nameInputValue}
                onChange={props.onNameInputChange}
                size="small"
                slotProps={{ htmlInput: { maxLength: 10 } }}
                sx={{
                  "& .MuiOutlinedInput-root": {
                    bgcolor: "background.default",
                  },
                }}
              />
              <Button
                type="submit"
                variant="contained"
                size="small"
                disabled={props.saving || !props.nameInputValue.trim()}
              >
                Save score
              </Button>
              {props.saveFailed && (
                <Typography variant="caption" sx={{ color: "error.main" }}>
                  Couldn&apos;t save your score. Try again.
                </Typography>
              )}
            </Stack>
          </form>
        )}
      </Box>
    </Box>
  );
};

export default RunSummaryStrip;
