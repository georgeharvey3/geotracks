import { describe, expect, it } from "vitest";

import { bestPerName } from "./bestPerName";

describe("bestPerName", () => {
  it("keeps only each name's highest score, high to low", () => {
    const best = bestPerName([
      { name: "Groge", score: 530 },
      { name: "Sam", score: 1270 },
      { name: "Groge", score: 980 },
      { name: "Groge", score: 390 },
    ]);
    expect(best).toEqual([
      { name: "Sam", score: 1270 },
      { name: "Groge", score: 980 },
    ]);
  });

  it("treats names that differ only in case or spaces as one player", () => {
    const best = bestPerName([
      { name: "Groge ", score: 280 },
      { name: "groge", score: 920 },
    ]);
    expect(best).toEqual([{ name: "groge", score: 920 }]);
  });

  it("keeps the earlier record on a tie", () => {
    const best = bestPerName([
      { name: "Sam", score: 900, createdAt: 2 },
      { name: "Sam", score: 900, createdAt: 1 },
    ]);
    expect(best).toEqual([{ name: "Sam", score: 900, createdAt: 1 }]);
  });
});
