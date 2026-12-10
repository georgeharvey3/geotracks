import { Box, Chip, Link, Stack, Typography } from "@mui/material";
import ExploreIcon from "@mui/icons-material/Explore";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";

import AlbumArt from "../AlbumArt/AlbumArt";
import { OUTCOME_FILLS } from "../../map/fills";
import { TurnResult } from "../../types";

const ART_SIZE = 72;

/** What the turn's outcome is called, in the same words the map's fills mean. */
function outcomeLabel(result: TurnResult): string {
  switch (result.outcome) {
    case "named-first":
      return "Named first guess";
    case "named-later":
      return `Named on guess ${result.attempts}`;
    case "missed":
      return `Missed in ${result.attempts} guesses`;
  }
}

interface TurnDetailProps {
  result: TurnResult;
  /** 1-based turn number, so the card reads as a place in the Run. */
  turnNumber: number;
}

/**
 * One turn of the Run, opened from its cover in the strip: what the Song was,
 * where it came from, how the turn went, and the hand-off to Spotify.
 *
 * The strip's covers carry only the country and the points, because ten of
 * them have to fit along the bottom of the map. Everything else a player asks
 * of a turn — "what was that track?" — is here, one tap away, on a pointer and
 * on a touch screen alike.
 */
const TurnDetail = ({ result, turnNumber }: TurnDetailProps) => (
  <Box
    data-testid="turn-detail"
    sx={{
      display: "flex",
      gap: 1.5,
      alignItems: "center",
      width: "min(520px, 100%)",
      p: 1.5,
      textAlign: "left",
      bgcolor: "background.paper",
      border: "1.5px solid",
      borderColor: "text.primary",
      // The outcome colour is the map's own, so the card and its country are
      // read as the same mark.
      borderLeft: "6px solid",
      borderLeftColor: OUTCOME_FILLS[result.outcome],
      borderRadius: "20px",
      boxShadow: "0 16px 34px -20px rgba(18, 23, 27, 0.45)",
    }}
  >
    <AlbumArt
      src={result.song.thumbnailUrl}
      alt={result.song.album}
      size={ART_SIZE}
    />

    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="baseline"
        spacing={1}
      >
        <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
          {turnNumber}. {result.song.country}
        </Typography>
        <Typography
          variant="caption"
          sx={{ color: "text.secondary", flexShrink: 0 }}
        >
          {result.points} pts
        </Typography>
      </Stack>

      <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
        {result.song.trackTitle || "Unknown Track"}
      </Typography>
      <Typography variant="body2" noWrap>
        {result.song.artistName || "Unknown Artist"}
      </Typography>
      <Typography
        variant="caption"
        sx={{ display: "block", color: "text.secondary" }}
        noWrap
      >
        {result.song.album}
      </Typography>

      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        flexWrap="wrap"
        useFlexGap
        sx={{ mt: 0.5 }}
      >
        <Typography variant="caption">{outcomeLabel(result)}</Typography>
        {result.geoHintsUsed && (
          // The only thing that explains a halved points figure.
          <Chip
            icon={<ExploreIcon />}
            label="GeoHints"
            size="small"
            variant="outlined"
            title="GeoHints were on for this turn — half points"
          />
        )}
        <Link
          href={result.song.link}
          target="_blank"
          rel="noopener noreferrer"
          variant="caption"
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.25 }}
        >
          <OpenInNewIcon sx={{ fontSize: 14 }} />
          Spotify
        </Link>
      </Stack>
    </Box>
  </Box>
);

export default TurnDetail;
