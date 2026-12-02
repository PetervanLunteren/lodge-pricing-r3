import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COLLAR_BONUS,
  S0,
  SPECIES_WEIGHTS,
  distanceKm,
  isSensitive,
  price,
  priceLodges,
  removeSensitive,
  wildlifeScore,
} from './pricing.js';

const NOW = '2026-12-02T12:00:00Z';
const KM_PER_DEGREE_LAT = (6371 * Math.PI) / 180;

const lodge = { name: 'Test Lodge', latitude: -1.35, longitude: 35.2, baseRate: 400, floor: 300, ceiling: 500 };

// A point `km` north of the test lodge.
const north = (km) => ({ latitude: lodge.latitude + km / KM_PER_DEGREE_LAT, longitude: lodge.longitude });
const hoursAgo = (h) => new Date(new Date(NOW).getTime() - h * 3600 * 1000).toISOString();

const camera = (km, deploymentID = 'CT01') => ({ deploymentID, ...north(km) });
const sighting = (scientificName, h = 1, deploymentID = 'CT01', count = 1) => ({
  deploymentID,
  eventStart: hoursAgo(h),
  scientificName,
  count,
});
const fix = (id, taxon, km, h = 1) => ({
  'individual-local-identifier': id,
  'individual-taxon-canonical-name': taxon,
  timestamp: hoursAgo(h),
  'location-lat': north(km).latitude,
  'location-long': north(km).longitude,
});
const score = ({ deployments = [camera(1)], observations = [], fixes = [] }) =>
  wildlifeScore(lodge, { deployments, observations, fixes }, NOW);

test('distanceKm matches a known distance', () => {
  assert.ok(Math.abs(distanceKm(lodge, north(2)) - 2) < 1e-9);
  assert.equal(distanceKm(lodge, lodge), 0);
});

test('no wildlife gives score 0 and the base rate', () => {
  assert.equal(score({}), 0);
  assert.equal(price(lodge, 0), lodge.baseRate);
});

test('price follows the formula between floor and ceiling', () => {
  assert.equal(price(lodge, S0), Math.round(400 * (1 + 0.3 * Math.tanh(1))));
});

test('price is capped at the ceiling', () => {
  assert.equal(price(lodge, 1e6), 500); // unclamped: 520
});

test('price is lifted to the floor', () => {
  assert.equal(price({ ...lodge, floor: 450 }, 0), 450);
});

test('price never decreases when the score increases', () => {
  let previous = 0;
  for (let s = 0; s <= 300; s += 5) {
    const current = price(lodge, s);
    assert.ok(current >= previous);
    previous = current;
  }
});

test('detections count within 2 km only', () => {
  const observations = [sighting('Panthera leo')];
  assert.equal(score({ deployments: [camera(1.99)], observations }), SPECIES_WEIGHTS['Panthera leo']);
  assert.equal(score({ deployments: [camera(2.01)], observations }), 0);
});

test('detections count within 7 days only, and not from the future', () => {
  const lion = SPECIES_WEIGHTS['Panthera leo'];
  assert.equal(score({ observations: [sighting('Panthera leo', 167.9)] }), lion);
  assert.equal(score({ observations: [sighting('Panthera leo', 168.1)] }), 0);
  assert.equal(score({ observations: [sighting('Panthera leo', -1)] }), 0);
});

test('the look-back window for detections can be changed', () => {
  const data = { deployments: [camera(1)], observations: [sighting('Panthera leo', 30), sighting('Panthera leo', 200)], fixes: [] };
  const lion = SPECIES_WEIGHTS['Panthera leo'];
  assert.equal(wildlifeScore(lodge, data, NOW, 24), 0);
  assert.equal(wildlifeScore(lodge, data, NOW, 48), lion);
  assert.equal(wildlifeScore(lodge, data, NOW), lion);
  assert.equal(wildlifeScore(lodge, data, NOW, 30 * 24), 2 * lion);
});

test('the look-back window does not change the 24 hour collar window', () => {
  const data = { deployments: [], observations: [], fixes: [fix('EL-01', 'Loxodonta africana', 0.5, 30)] };
  assert.equal(wildlifeScore(lodge, data, NOW, 30 * 24), 0);
});

test('rare species weigh more than common ones', () => {
  const leopard = score({ observations: [sighting('Panthera pardus')] });
  const zebra = score({ observations: [sighting('Equus quagga')] });
  assert.ok(leopard > zebra);
});

test('a detection counts once, whatever the group size', () => {
  const one = score({ observations: [sighting('Connochaetes taurinus', 1, 'CT01', 1)] });
  const herd = score({ observations: [sighting('Connochaetes taurinus', 1, 'CT01', 200)] });
  assert.equal(herd, one);
});

test('an unknown species gets the default weight', () => {
  assert.equal(score({ observations: [sighting('Otocyon megalotis')] }), 1);
});

test('collar bonus needs a fix within 1 km in the last 24 hours', () => {
  const taxon = 'Loxodonta africana';
  assert.equal(score({ fixes: [fix('EL-01', taxon, 0.99, 23.9)] }), COLLAR_BONUS);
  assert.equal(score({ fixes: [fix('EL-01', taxon, 1.01, 1)] }), 0);
  assert.equal(score({ fixes: [fix('EL-01', taxon, 0.5, 24.1)] }), 0);
});

test('collar bonus counts once per animal', () => {
  const taxon = 'Panthera leo';
  const sameAnimal = [fix('LI-01', taxon, 0.2, 1), fix('LI-01', taxon, 0.3, 2), fix('LI-01', taxon, 0.4, 3)];
  assert.equal(score({ fixes: sameAnimal }), COLLAR_BONUS);
  assert.equal(score({ fixes: [...sameAnimal, fix('LI-02', taxon, 0.5, 1)] }), 2 * COLLAR_BONUS);
});

// The rhino rule: never in the data, never in the price, never on the map.

test('isSensitive knows rhino in any spelling, and nothing else', () => {
  assert.ok(isSensitive('Diceros bicornis'));
  assert.ok(isSensitive('Ceratotherium simum'));
  assert.ok(isSensitive('diceros bicornis michaeli '));
  assert.ok(!isSensitive('Panthera leo'));
  assert.ok(!isSensitive(undefined));
});

test('rhino detections and rhino collars do not change score or price', () => {
  const base = { observations: [sighting('Panthera leo'), sighting('Equus quagga')], fixes: [] };
  const withRhino = {
    observations: [
      ...base.observations,
      sighting('Diceros bicornis'),
      sighting('Diceros bicornis michaeli', 5),
      sighting('Ceratotherium simum', 30),
    ],
    fixes: [fix('RH-01', 'Diceros bicornis', 0.1, 1)],
  };
  assert.equal(score(withRhino), score(base));
  assert.equal(price(lodge, score(withRhino)), price(lodge, score(base)));
});

test('removeSensitive drops rhino records and keeps the rest', () => {
  const clean = removeSensitive({
    lodges: [lodge],
    deployments: [camera(1)],
    observations: [sighting('Diceros bicornis'), sighting('Panthera leo')],
    fixes: [fix('RH-01', 'Diceros bicornis', 0.1), fix('EL-01', 'Loxodonta africana', 0.1)],
  });
  assert.deepEqual(clean.observations.map((o) => o.scientificName), ['Panthera leo']);
  assert.deepEqual(clean.fixes.map((f) => f['individual-local-identifier']), ['EL-01']);
});

// The published file.

const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));

test('data.json holds no sensitive species', () => {
  assert.ok(!/rhino|diceros|ceratotherium/i.test(JSON.stringify(data)));
  assert.deepEqual(removeSensitive(data), data);
});

test('data.json has the agreed shape', () => {
  const now = new Date(data.referenceTime).getTime();
  const day = 24 * 3600 * 1000;
  assert.equal(data.lodges.length, 5);
  assert.equal(data.deployments.length, 12);

  const cameras = new Set(data.deployments.map((d) => d.deploymentID));
  for (const o of data.observations) {
    const age = now - new Date(o.eventStart).getTime();
    assert.ok(cameras.has(o.deploymentID));
    assert.ok(age >= 0 && age <= 30 * day);
    assert.ok(o.count >= 1);
  }

  const fixesPerAnimal = new Map();
  for (const f of data.fixes) {
    const age = now - new Date(f.timestamp).getTime();
    assert.ok(age >= 0 && age <= 7 * day);
    const id = f['individual-local-identifier'];
    fixesPerAnimal.set(id, (fixesPerAnimal.get(id) ?? 0) + 1);
  }
  assert.deepEqual([...fixesPerAnimal.values()], [168, 168, 168, 168, 168]);
});

test('every lodge in data.json gets a price between floor and ceiling', () => {
  for (const row of priceLodges(data, data.referenceTime)) {
    assert.ok(row.price >= row.lodge.floor && row.price <= row.lodge.ceiling);
    assert.ok(row.price >= row.lodge.baseRate);
  }
});
