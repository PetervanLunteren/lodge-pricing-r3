# lodge-pricing-r3

Demo of dynamic nightly prices for four fictional safari lodges in a made-up conservancy in the Maasai Mara, Kenya. A lodge gets more expensive when more wildlife is near it. All lodges, camera traps, detections and collar tracks are synthetic.

## Run

```
npm start        # serves the folder on http://localhost:8000
npm test         # tests for the pricing logic and for data.json
npm run generate # writes a new data.json with the current hour as reference time
```

There are no dependencies and there is no build step. `npm start` needs Python 3, any other static file server works too. Node 18 or newer runs the tests and the generator.

`npm run generate -- --now 2026-12-02T12:00:00Z` sets the reference time yourself. The same reference time always gives the same file.

## Pricing

```
price = clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)
```

`S` is the wildlife score of a lodge:

* The species weight of every detection at a camera trap within 2 km, in the last 7 days. A detection counts once, whatever the group size.
* Plus 15 for every collared animal with a fix within 1 km in the last 24 hours.

The slider on the page changes the 7 days to anything from 1 to 30 days and reprices the lodges at once. `S0` does not scale with the window, so a long window pushes every lodge towards its maximum price. The 24 hours for collared animals are fixed.

Weights, `S0` and the other constants are at the top of `pricing.js`. Prices are as of `referenceTime` in `data.json`, not the moment you open the page.

The score is never negative, so a price never drops below the base rate. The floor only matters when it is set above the base rate.

## Sensitive species

Rhino is never in the data, never in a price and never on the map. A price jump near a lodge would tell a poacher where a rhino is. The list `SENSITIVE_SPECIES` in `pricing.js` is used in three places:

* The generator refuses to write `data.json` when it holds a listed species.
* The score skips listed species, also when they are in the input.
* The page drops listed species right after loading the data.

The same risk exists for other species. This demo shows collared elephants and lions and lets them raise a price. Do not do that with real positions without adding them to the list.

## Files

| File | Role |
|---|---|
| `index.html` | The page: map and table |
| `app.js` | Loads the data, draws the map and the table |
| `pricing.js` | Pricing logic and the sensitive species list |
| `pricing.test.js` | Tests |
| `generate-data.js` | Writes `data.json` |
| `data.json` | All data |

## Data

`data.json` holds five keys:

* `referenceTime`: the "now" the data was generated for.
* `lodges`: `name`, `latitude`, `longitude`, `baseRate`, `floor`, `ceiling` (USD).
* `deployments`: the camera traps, with the [Camtrap DP](https://camtrap-dp.tdwg.org) fields `deploymentID`, `latitude`, `longitude`.
* `observations`: 30 days of detections, with the Camtrap DP fields `deploymentID`, `eventStart`, `scientificName`, `count`.
* `fixes`: hourly positions of five collared animals over 7 days, with the [Movebank](https://www.movebank.org) fields `individual-local-identifier`, `individual-taxon-canonical-name`, `timestamp`, `location-lat`, `location-long`.

Only the field names follow the two standards. The file is JSON and all times are ISO 8601 in UTC.
