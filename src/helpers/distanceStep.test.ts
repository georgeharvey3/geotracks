import { describe, expect, it } from "vitest";

import { distanceStep, distanceStepFill, formatDistance } from "./distanceStep";
import { DISTANCE_STEPS } from "../tokens";

describe("distanceStep", () => {
  it("keeps a shared border in a step of its own", () => {
    expect(distanceStep(0)).toBe(0);
    expect(distanceStep(10)).toBe(1);
  });

  it("puts each limit in the nearer step", () => {
    expect(distanceStep(500)).toBe(1);
    expect(distanceStep(510)).toBe(2);
    expect(distanceStep(6000)).toBe(4);
  });

  it("puts everything past the last limit in the furthest step", () => {
    expect(distanceStep(6010)).toBe(5);
    expect(distanceStep(19000)).toBe(5);
  });
});

describe("distanceStepFill", () => {
  it("fills by step, nearest first", () => {
    expect(distanceStepFill(0)).toBe(DISTANCE_STEPS[0]);
    expect(distanceStepFill(19000)).toBe(DISTANCE_STEPS[5]);
  });
});

describe("formatDistance", () => {
  it("says borders for a shared border", () => {
    expect(formatDistance(0)).toBe("borders");
  });

  it("groups thousands", () => {
    expect(formatDistance(1240)).toBe("1,240 km");
  });
});
