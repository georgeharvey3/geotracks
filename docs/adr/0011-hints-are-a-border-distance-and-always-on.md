# Hints are a border distance, and always on

**Status:** accepted

GeoHints were a switch. When a player turned them on, a wrong guess showed a distance and a compass
direction, and the round's points were cut in half. The hints often looked wrong, and two faults
caused this.

The distance went from the centre of one country to the centre of the other. Canada guessed for the
United States read 2,262 km, for two countries that share a border. The direction was the
great-circle bearing at the start of the route. Kazakhstan guessed for the United States pointed
north, over the pole, but on the flat map the United States is to the west. The arrow disagreed with
the map that the player could see.

## What was decided

**The hint is the distance between the two borders, and it is always on.** There is no switch, no
direction and no penalty. A guess that touches the answer reads "borders" (a distance of 0). The
measure comes from the same 1:50m outlines that the map draws (`src/map/borderDistance.ts`). Shared
borders come exactly from the TopoJSON arcs. Other distances use the closest pair of outline points,
rounded to 10 km.

**The map shows the distance as a fill and a chip.** A wrong guess is filled in one of six steps:
borders, then 500, 1,500, 3,000 and 6,000 km, then further (`DISTANCE_STEPS`). Each wrong guess also
carries a chip with the figure. A smooth colour scale was replaced, because two guesses 1,000 km
apart came out the same colour.

This follows the genre. Worldle and Tradle show their distance after every guess with no switch.
Globle colours each guess by how close its border is to the answer.

## Consequences

- Points are no longer halved. A score made before this change can include halved rounds, so
  leaderboard scores from before and after the change do not compare exactly. The leaderboard was
  kept: the range 0–1500 did not change, and a halved round only made a score lower.
- The Daily Run record keeps version 1. The parser ignores the old `geoHintsEnabled`, `geoHintsUsed`
  and `direction` fields and does not refuse them, so a Run that started before a deploy still
  resumes. Its stored points stay as they were scored.
- The reducer measures the distance when a wrong guess is committed. The first measure of a pair
  takes less than 5 ms on a desktop, and the result is cached.
