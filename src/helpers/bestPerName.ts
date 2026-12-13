import { ScoreEntry } from "../types";

/**
 * Each name's best score, high to low. Names match after trimming and ignoring
 * case, because the name box is free text: "Groge" and "groge " are one player.
 * The kept record is the one with the highest score, spelled as it was saved;
 * on a tie, the earlier record stays.
 *
 * The leaderboard is append-only, so a player who plays every day has a record
 * for every day. Without this, one player could fill the whole board.
 */
export function bestPerName(entries: ScoreEntry[]): ScoreEntry[] {
  const best = new Map<string, ScoreEntry>();
  for (const entry of entries) {
    const key = entry.name.trim().toLowerCase();
    const kept = best.get(key);
    if (
      !kept ||
      entry.score > kept.score ||
      (entry.score === kept.score &&
        (entry.createdAt ?? Infinity) < (kept.createdAt ?? Infinity))
    ) {
      best.set(key, entry);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}
