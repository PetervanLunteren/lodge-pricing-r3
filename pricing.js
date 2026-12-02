// Pricing logic for the lodge demo. Pure functions: no DOM, no fetch, no clock.
// Used by the page (app.js), the data generator and the tests.

// Species that must never be published, priced or drawn. A price jump near a
// lodge would tell a poacher where the animal is. This list is the single
// source of truth for the generator, the score and the page.
export const SENSITIVE_SPECIES = ['Diceros bicornis', 'Ceratotherium simum'];

// Weight per detection event. Rare species weigh more.
export const SPECIES_WEIGHTS = {
  'Panthera pardus': 6,
  'Acinonyx jubatus': 6,
  'Panthera leo': 4,
  'Loxodonta africana': 3,
  'Giraffa tippelskirchi': 2,
  'Syncerus caffer': 2,
  'Crocuta crocuta': 2,
  'Equus quagga': 0.5,
  'Connochaetes taurinus': 0.5,
  'Damaliscus lunatus': 0.5,
  'Aepyceros melampus': 0.5,
  'Eudorcas thomsonii': 0.5,
  'Phacochoerus africanus': 0.5,
};
export const DEFAULT_WEIGHT = 1;

export const COLLAR_BONUS = 15; // per collared animal near the lodge
export const S0 = 40; // score at which the uplift reaches tanh(1) = 76% of its maximum
export const UPLIFT = 0.3; // maximum price increase, as a fraction of the base rate
export const DETECTION_RADIUS_KM = 2;
export const DETECTION_WINDOW_H = 7 * 24;
export const COLLAR_RADIUS_KM = 1;
export const COLLAR_WINDOW_H = 24;

const HOUR_MS = 3600 * 1000;
const EARTH_RADIUS_KM = 6371;

// True for a listed species, also for a subspecies or different letter case.
export function isSensitive(scientificName) {
  const name = String(scientificName ?? '').trim().toLowerCase();
  return SENSITIVE_SPECIES.some((s) => name.startsWith(s.toLowerCase()));
}

// Returns a copy of the data without any record of a sensitive species.
export function removeSensitive(data) {
  return {
    ...data,
    observations: data.observations.filter((o) => !isSensitive(o.scientificName)),
    fixes: data.fixes.filter((f) => !isSensitive(f['individual-taxon-canonical-name'])),
  };
}

// Great-circle distance between two {latitude, longitude} points.
export function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// True when `time` is at most `hours` before `now`, and not after it.
function withinWindow(time, now, hours) {
  const age = now - new Date(time).getTime();
  return age >= 0 && age <= hours * HOUR_MS;
}

// Wildlife score S for one lodge at time `now`.
// data = { deployments, observations, fixes }, see README for the fields.
// detectionWindowH is the look-back window for camera trap detections.
export function wildlifeScore(lodge, data, now, detectionWindowH = DETECTION_WINDOW_H) {
  const nowMs = new Date(now).getTime();

  const nearbyCameras = new Set(
    data.deployments
      .filter((d) => distanceKm(lodge, d) <= DETECTION_RADIUS_KM)
      .map((d) => d.deploymentID),
  );

  let score = 0;
  for (const o of data.observations) {
    if (isSensitive(o.scientificName)) continue;
    if (!nearbyCameras.has(o.deploymentID)) continue;
    if (!withinWindow(o.eventStart, nowMs, detectionWindowH)) continue;
    // One event counts once. The group size (count) is not used, or one herd
    // of wildebeest would outweigh every predator.
    score += SPECIES_WEIGHTS[o.scientificName] ?? DEFAULT_WEIGHT;
  }

  const nearbyAnimals = new Set();
  for (const f of data.fixes) {
    if (isSensitive(f['individual-taxon-canonical-name'])) continue;
    if (!withinWindow(f.timestamp, nowMs, COLLAR_WINDOW_H)) continue;
    const position = { latitude: f['location-lat'], longitude: f['location-long'] };
    if (distanceKm(lodge, position) <= COLLAR_RADIUS_KM) {
      nearbyAnimals.add(f['individual-local-identifier']);
    }
  }

  return score + COLLAR_BONUS * nearbyAnimals.size;
}

// Nightly price in whole USD for a lodge with wildlife score S.
export function price(lodge, score) {
  const raw = lodge.baseRate * (1 + UPLIFT * Math.tanh(score / S0));
  return Math.round(Math.min(Math.max(raw, lodge.floor), lodge.ceiling));
}

// Score and price for every lodge.
export function priceLodges(data, now, detectionWindowH = DETECTION_WINDOW_H) {
  return data.lodges.map((lodge) => {
    const score = wildlifeScore(lodge, data, now, detectionWindowH);
    return { lodge, score, price: price(lodge, score) };
  });
}
