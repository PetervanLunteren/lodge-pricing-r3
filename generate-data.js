// Generates data.json: synthetic lodges, camera trap detections and collar
// tracks for a made-up conservancy in the Maasai Mara.
//
//   node generate-data.js                  reference time = the current hour
//   node generate-data.js --now 2026-12-02T12:00:00Z
//
// The same seed and reference time always give the same file.

import { writeFileSync } from 'node:fs';
import { isSensitive } from './pricing.js';

const SEED = 1;
const CENTER = { latitude: -1.35, longitude: 35.2 };
const DETECTION_DAYS = 30;
const COLLAR_HOURS = 7 * 24;
const EVENTS_PER_DAY = 2; // for a camera with activity 1
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Positions are offsets in km east (x) and north (y) of CENTER.
const LODGES = [
  { name: 'Nashipai Ridge Lodge', x: -3.0, y: 2.5, baseRate: 650, floor: 550, ceiling: 800 },
  { name: 'Sidai Plains Camp', x: 3.0, y: 3.0, baseRate: 480, floor: 400, ceiling: 650 },
  { name: 'Kopje View Lodge', x: -2.5, y: -3.0, baseRate: 380, floor: 320, ceiling: 520 },
  { name: 'Marula Bend Camp', x: 3.5, y: -2.5, baseRate: 300, floor: 250, ceiling: 420 },
  { name: 'Twiga Hill Camp', x: 3.0, y: 4.5, baseRate: 450, floor: 380, ceiling: 590 },
];

// activity scales the number of detections per day.
const CAMERAS = [
  { x: -3.5, y: 3.2, activity: 1.6 }, // CT01 to CT04: around Nashipai Ridge, the hotspot
  { x: -2.2, y: 2.0, activity: 1.4 },
  { x: -3.8, y: 1.6, activity: 1.2 },
  { x: -1.6, y: 3.4, activity: 0.8 },
  { x: 3.6, y: 3.8, activity: 0.8 }, // CT05, CT06: Sidai Plains
  { x: 2.2, y: 2.4, activity: 0.6 },
  { x: -2.0, y: -2.2, activity: 0.7 }, // CT07, CT08: Kopje View
  { x: -3.4, y: -3.6, activity: 0.5 },
  { x: 4.3, y: -3.4, activity: 0.25 }, // CT09: Marula Bend, the quiet lodge
  { x: 0.0, y: 0.0, activity: 1.0 }, // CT10 to CT12: near no lodge
  { x: 0.3, y: -4.5, activity: 1.0 },
  { x: 0.2, y: 4.6, activity: 1.0 },
];

// frequency: relative chance per detection. maxGroup: largest group size.
const SPECIES = [
  { scientificName: 'Connochaetes taurinus', frequency: 20, maxGroup: 60 },
  { scientificName: 'Equus quagga', frequency: 18, maxGroup: 25 },
  { scientificName: 'Eudorcas thomsonii', frequency: 15, maxGroup: 30 },
  { scientificName: 'Aepyceros melampus', frequency: 12, maxGroup: 20 },
  { scientificName: 'Damaliscus lunatus', frequency: 8, maxGroup: 12 },
  { scientificName: 'Phacochoerus africanus', frequency: 6, maxGroup: 5 },
  { scientificName: 'Syncerus caffer', frequency: 5, maxGroup: 40 },
  { scientificName: 'Giraffa tippelskirchi', frequency: 5, maxGroup: 8 },
  { scientificName: 'Crocuta crocuta', frequency: 4, maxGroup: 6 },
  { scientificName: 'Loxodonta africana', frequency: 4, maxGroup: 12 },
  { scientificName: 'Panthera leo', frequency: 2, maxGroup: 6 },
  { scientificName: 'Panthera pardus', frequency: 0.7, maxGroup: 1 },
  { scientificName: 'Acinonyx jubatus', frequency: 0.7, maxGroup: 3 },
];

// Each animal walks randomly around a home point. stepKm is the hourly step,
// pull is how strongly it is drawn back home (0 to 1).
const ANIMALS = [
  { id: 'EL-01', taxon: 'Loxodonta africana', x: -2.0, y: -3.3, stepKm: 0.4, pull: 0.1 }, // near Kopje View
  { id: 'EL-02', taxon: 'Loxodonta africana', x: 0.5, y: 0.5, stepKm: 0.4, pull: 0.1 },
  { id: 'LI-01', taxon: 'Panthera leo', x: -2.7, y: 2.7, stepKm: 0.25, pull: 0.15 }, // near Nashipai Ridge
  { id: 'LI-02', taxon: 'Panthera leo', x: 1.0, y: -4.5, stepKm: 0.25, pull: 0.15 },
  { id: 'CH-01', taxon: 'Acinonyx jubatus', x: 0.5, y: 4.0, stepKm: 0.5, pull: 0.1 },
];

// Small seeded random number generator, returns a function giving [0, 1).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(SEED);

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

function poisson(mean) {
  const limit = Math.exp(-mean);
  let k = 0;
  let p = random();
  while (p > limit) {
    k += 1;
    p *= random();
  }
  return k;
}

function pickSpecies() {
  const total = SPECIES.reduce((sum, s) => sum + s.frequency, 0);
  let r = random() * total;
  for (const s of SPECIES) {
    r -= s.frequency;
    if (r < 0) return s;
  }
  return SPECIES[SPECIES.length - 1];
}

function toLatLon({ x, y }) {
  const kmPerDegree = 111.32;
  const round = (v) => Number(v.toFixed(5));
  return {
    latitude: round(CENTER.latitude + y / kmPerDegree),
    longitude: round(
      CENTER.longitude + x / (kmPerDegree * Math.cos((CENTER.latitude * Math.PI) / 180)),
    ),
  };
}

function referenceTime() {
  const i = process.argv.indexOf('--now');
  if (i === -1) return new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
  const time = new Date(process.argv[i + 1]);
  if (Number.isNaN(time.getTime())) throw new Error('--now needs an ISO date, like 2026-12-02T12:00:00Z');
  return time;
}

function makeObservations(deployments, now) {
  const observations = [];
  CAMERAS.forEach((camera, i) => {
    for (let day = 0; day < DETECTION_DAYS; day += 1) {
      const events = poisson(EVENTS_PER_DAY * camera.activity);
      for (let e = 0; e < events; e += 1) {
        const species = pickSpecies();
        observations.push({
          deploymentID: deployments[i].deploymentID,
          eventStart: new Date(now - (day + random()) * DAY_MS).toISOString(),
          scientificName: species.scientificName,
          count: 1 + Math.floor(random() ** 2 * species.maxGroup),
        });
      }
    }
  });
  return observations.sort((a, b) => a.eventStart.localeCompare(b.eventStart));
}

function makeFixes(now) {
  const fixes = [];
  for (const animal of ANIMALS) {
    let { x, y } = animal;
    for (let h = COLLAR_HOURS - 1; h >= 0; h -= 1) {
      x += animal.pull * (animal.x - x) + animal.stepKm * gaussian();
      y += animal.pull * (animal.y - y) + animal.stepKm * gaussian();
      const position = toLatLon({ x, y });
      fixes.push({
        'individual-local-identifier': animal.id,
        'individual-taxon-canonical-name': animal.taxon,
        timestamp: new Date(now - h * HOUR_MS).toISOString(),
        'location-lat': position.latitude,
        'location-long': position.longitude,
      });
    }
  }
  return fixes;
}

// One record per line, so a diff of data.json stays readable.
function toJson(data) {
  const parts = Object.entries(data).map(([key, value]) => {
    if (!Array.isArray(value)) return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`;
    const rows = value.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
    return `  ${JSON.stringify(key)}: [\n${rows}\n  ]`;
  });
  return `{\n${parts.join(',\n')}\n}\n`;
}

const now = referenceTime();
const lodges = LODGES.map(({ x, y, name, ...rates }) => ({ name, ...toLatLon({ x, y }), ...rates }));
const deployments = CAMERAS.map((camera, i) => ({
  deploymentID: `CT${String(i + 1).padStart(2, '0')}`,
  ...toLatLon(camera),
}));
const observations = makeObservations(deployments, now.getTime());
const fixes = makeFixes(now.getTime());

const leaked = [
  ...observations.map((o) => o.scientificName),
  ...fixes.map((f) => f['individual-taxon-canonical-name']),
].filter(isSensitive);
if (leaked.length > 0) {
  throw new Error(`Refusing to write data.json: it holds sensitive species (${[...new Set(leaked)].join(', ')})`);
}

const file = new URL('./data.json', import.meta.url);
writeFileSync(
  file,
  toJson({ referenceTime: now.toISOString(), seed: SEED, lodges, deployments, observations, fixes }),
);
console.log(
  `Wrote data.json for ${now.toISOString()}: ${lodges.length} lodges, ${deployments.length} camera traps, ` +
    `${observations.length} detections, ${fixes.length} fixes of ${ANIMALS.length} animals.`,
);
