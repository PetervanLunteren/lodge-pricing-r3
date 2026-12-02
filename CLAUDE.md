# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A demo web tool: dynamic nightly prices for four fictional safari lodges in a made-up conservancy in the Maasai Mara. A lodge gets more expensive when more wildlife is near it. All data is synthetic. `README.md` holds the pricing formula and the data fields.

## Commands

```
npm start                 # python3 -m http.server 8000, the page needs http, not file://
npm test                  # node --test pricing.test.js
node --test --test-name-pattern "rhino" pricing.test.js   # run tests by name
npm run generate          # rewrite data.json, reference time = current hour
npm run generate -- --now 2026-12-02T13:00:00Z            # fixed reference time
```

There is no build step, no linter and no dependency. Keep it that way: plain files in the repo root, no framework, one data file. Node 18 is the default on this machine and is enough.

## Architecture

* `pricing.js` is the core. Pure functions, no DOM, no fetch, no clock: `now` is always a parameter. The browser (`app.js`), the generator (`generate-data.js`) and the tests all import this same file, which is why `package.json` sets `"type": "module"`. All constants (species weights, `S0`, radii, time windows, collar bonus) live at its top.
* `generate-data.js` writes `data.json` from a fixed seed. The same seed and `--now` give a byte-identical file. Lodge and camera positions are a fixed layout in km offsets from a center point. Only detections and collar tracks are random. The layout is tuned so the lodges spread over the price range. After changing weights, `S0` or the layout, regenerate and check the spread.
* `data.json` is committed and holds everything: `referenceTime`, `lodges`, `deployments`, `observations` (Camtrap DP field names), `fixes` (Movebank field names). The page prices as of `referenceTime`, not the moment it loads, so the dates go stale until the file is regenerated.
* `app.js` and `index.html` draw a Leaflet map (CDN, with SRI hashes) and the table. Leaflet is the global `L`.
* `pricing.test.js` tests the pricing functions and also the committed `data.json` (shape, counts, no sensitive species). Regenerating the data can therefore break tests.

## Sensitive species rule

Rhino must never be in `data.json`, never affect a price and never show on the map. A price jump near a lodge would tell a poacher where a rhino is. `SENSITIVE_SPECIES` and `isSensitive()` in `pricing.js` are the single source of truth, used by three guards:

1. `generate-data.js` throws instead of writing when the output holds a listed species.
2. `wildlifeScore()` skips listed species in detections and collar fixes.
3. `app.js` calls `removeSensitive()` right after loading, before anything is priced, counted or drawn.

Do not add a second list or a code path that reads observations or fixes around these guards. Tests cover all three. Keep them passing and extend them when adding a data source or a new way to show data.

## Deployment

GitHub Pages serves the `main` branch root at https://petervanlunteren.github.io/lodge-pricing-r3/. Every push to `main` redeploys, and everything in the repo is public.
