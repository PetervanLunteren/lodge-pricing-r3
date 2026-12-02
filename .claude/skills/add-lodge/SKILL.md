---
name: add-lodge
description: Add a fictional lodge to the demo data. Takes a lodge name and a position in words ("2 km north of Kopje View Lodge") or as latitude and longitude. Use when asked to add a lodge or with /add-lodge.
argument-hint: <lodge name> <position in words or lat, lon>
---

# Add a lodge

Lodges live in the `LODGES` list in `generate-data.js`. Never edit `data.json` by hand.

1. Read `LODGES`, `CAMERAS` and `CENTER` in `generate-data.js`. Positions are km offsets from
   `CENTER`: `x` is east, `y` is north.
2. Turn the position into `x` and `y`, rounded to 0.1 km.
   * In words: start from the lodge or camera that is named and add the offset.
   * Coordinates: `y = (lat - CENTER.latitude) × 111.32` and
     `x = (lon - CENTER.longitude) × 111.32 × cos(CENTER.latitude)`.
   * Stop and ask if the name is already used, the position is unclear, or it is more than
     8 km from `CENTER`.
3. Pick rates in line with the other lodges, in whole tens of USD: a base rate within their
   range, a floor of about 85% of base and a ceiling of about 130% of base.
4. Add the lodge at the end of `LODGES`.
5. Regenerate with the reference time that is in `data.json` now, so only the lodge changes:
   `npm run generate -- --now <referenceTime from data.json>`.
   Check with `git diff --stat data.json` that one line was added and none changed.
6. Set the lodge count in the `data.json has the agreed shape` test in `pricing.test.js` to
   the new number. Run `npm test`. All tests must pass. Change no other test to get there.
7. Commit `generate-data.js`, `data.json` and `pricing.test.js` on `main` with the message
   `Add lodge <name>`. Do not push: a push publishes the page.
8. Report the name, position, rates, wildlife score and today's price. Say so when no camera
   trap is within 2 km, because then only collared animals can raise the price.
