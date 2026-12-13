import { ScoreEntry } from "../types";

/**
 * Each name's best score, high to low. Names match with the white space before
 * and after removed, runs of white space inside made one space, and case
 * ignored, because the name box is free text: "Groge", " groge " and "GROGE"
 * are one player. The kept record is the one with the highest score, its name
 * shown tidied the same way; on a tie, the earlier record stays.
 *
 * The leaderboard is append-only, so a player who plays every day has a record
 * for every day. Without this, one player could fill the whole board.
 */
const tidy = (name: string) => name.trim().replace(/\s+/g, " ");

export function bestPerName(entries: ScoreEntry[]): ScoreEntry[] {
  const best = new Map<string, ScoreEntry>();
  for (const entry of entries) {
    const key = tidy(entry.name).toLowerCase();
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
  return [...best.values()]
    .map((entry) => ({ ...entry, name: tidy(entry.name) }))
    .sort((a, b) => b.score - a.score);
}
