import { DISTANCE_STEPS } from "../tokens";

// Upper bounds of the distance steps, in km, nearest first. The first is a
// shared border (a border distance of 0); past the last is "further".
export const STEP_LIMITS_KM = [0, 500, 1500, 3000, 6000] as const;

/** Which step a border distance falls in: 0 (shares a border) to 5 (further). */
export function distanceStep(km: number): number {
  const index = STEP_LIMITS_KM.findIndex((limit) => km <= limit);
  return index === -1 ? STEP_LIMITS_KM.length : index;
}

/** The fill a wrong guess this far from the answer takes on the map. */
export function distanceStepFill(km: number): string {
  return DISTANCE_STEPS[distanceStep(km)]!;
}

/** A border distance as the player reads it: "borders" for 0, else "1,240 km". */
export function formatDistance(km: number): string {
  return km === 0 ? "borders" : `${Math.round(km).toLocaleString("en-GB")} km`;
}
