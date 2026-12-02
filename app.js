// Page logic: load data.json, price the lodges, draw the map and the table.
// Leaflet is loaded as the global L in index.html.

import {
  DETECTION_RADIUS_KM,
  DETECTION_WINDOW_H,
  priceLodges,
  removeSensitive,
} from './pricing.js';

const COLORS = {
  lodge: '#ffffff',
  camera: '#ffd23f',
  'Loxodonta africana': '#9aa5b1',
  'Panthera leo': '#e07a1f',
  'Acinonyx jubatus': '#d63384',
};
const COMMON_NAMES = {
  'Loxodonta africana': 'Elephant',
  'Panthera leo': 'Lion',
  'Acinonyx jubatus': 'Cheetah',
};

const usd = (amount) => `$${amount}`;
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const dateTime = (iso) => `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const dot = (latLng, color, radius) =>
  L.circleMarker(latLng, { radius, color: '#222', weight: 1, fillColor: color, fillOpacity: 1 });

function drawTable(rows) {
  const body = document.getElementById('lodges');
  body.replaceChildren();
  for (const { lodge, score, price } of rows) {
    const tr = body.insertRow();
    for (const text of [lodge.name, usd(lodge.baseRate), score.toFixed(1), usd(price)]) {
      tr.insertCell().textContent = text;
    }
  }
}

function drawLodges(layer, rows) {
  layer.clearLayers();
  for (const { lodge, score, price } of rows) {
    const latLng = [lodge.latitude, lodge.longitude];
    L.circle(latLng, { radius: DETECTION_RADIUS_KM * 1000, color: '#fff', weight: 1, fillOpacity: 0.08 }).addTo(layer);
    dot(latLng, COLORS.lodge, 8)
      .bindTooltip(`${lodge.name}: ${usd(price)}`, { permanent: true, direction: 'top', offset: [0, -8], className: 'lodge-label' })
      .bindPopup(`<b>${lodge.name}</b><br>Base rate ${usd(lodge.baseRate)}<br>Wildlife score ${score.toFixed(1)}<br>Today's price ${usd(price)}`)
      .addTo(layer);
  }
}

function drawCameras(layer, data, now, windowDays) {
  layer.clearLayers();
  const since = now.getTime() - windowDays * 24 * 3600 * 1000;
  const recent = new Map();
  for (const o of data.observations) {
    const time = new Date(o.eventStart).getTime();
    if (time >= since && time <= now.getTime()) recent.set(o.deploymentID, (recent.get(o.deploymentID) ?? 0) + 1);
  }
  for (const d of data.deployments) {
    dot([d.latitude, d.longitude], COLORS.camera, 5)
      .bindPopup(`<b>Camera trap ${d.deploymentID}</b><br>${recent.get(d.deploymentID) ?? 0} detections in the last ${days(windowDays)}`)
      .addTo(layer);
  }
}

function drawAnimals(layer, data) {
  // Keep the newest fix per animal.
  const last = new Map();
  for (const f of data.fixes) {
    const id = f['individual-local-identifier'];
    if (!last.has(id) || f.timestamp > last.get(id).timestamp) last.set(id, f);
  }
  for (const [id, f] of last) {
    const taxon = f['individual-taxon-canonical-name'];
    dot([f['location-lat'], f['location-long']], COLORS[taxon] ?? '#888', 7)
      .bindPopup(`<b>${id}</b><br>${COMMON_NAMES[taxon] ?? taxon} (<i>${taxon}</i>)<br>Last fix ${dateTime(f.timestamp)}`)
      .addTo(layer);
  }
}

function legend() {
  const control = L.control({ position: 'bottomleft' });
  control.onAdd = () => {
    const div = L.DomUtil.create('div', 'legend');
    const entries = [
      ['Lodge', COLORS.lodge],
      ['Camera trap', COLORS.camera],
      ...Object.entries(COMMON_NAMES).map(([taxon, name]) => [`${name} (collar)`, COLORS[taxon]]),
    ];
    div.innerHTML = entries.map(([label, color]) => `<i style="background:${color}"></i>${label}`).join('<br>');
    return div;
  };
  return control;
}

// Creates the map with empty overlays and returns the overlays that get filled later.
function createMap(data) {
  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 18, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' },
  );
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });
  const layers = { lodges: L.layerGroup(), cameras: L.layerGroup(), animals: L.layerGroup() };

  const map = L.map('map', { layers: [satellite, ...Object.values(layers)] });
  L.control
    .layers(
      { Satellite: satellite, OpenStreetMap: osm },
      { Lodges: layers.lodges, 'Camera traps': layers.cameras, 'Collared animals': layers.animals },
      { collapsed: false },
    )
    .addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  legend().addTo(map);

  const points = [
    ...data.lodges.map((l) => [l.latitude, l.longitude]),
    ...data.deployments.map((d) => [d.latitude, d.longitude]),
  ];
  map.fitBounds(points, { padding: [30, 30] });
  return layers;
}

async function main() {
  const response = await fetch('data.json');
  if (!response.ok) throw new Error(`Could not load data.json (${response.status})`);
  // Sensitive species are dropped before anything is priced, counted or drawn.
  const data = removeSensitive(await response.json());
  const now = new Date(data.referenceTime);

  document.getElementById('as-of').textContent = `Prices as of ${dateTime(data.referenceTime)}.`;
  const layers = createMap(data);
  drawAnimals(layers.animals, data);

  // Everything that depends on the look-back window is redrawn when the slider moves.
  const slider = document.getElementById('days');
  const update = () => {
    const windowDays = Number(slider.value);
    const rows = priceLodges(data, now, windowDays * 24);
    document.getElementById('days-value').textContent = days(windowDays);
    drawTable(rows);
    drawLodges(layers.lodges, rows);
    drawCameras(layers.cameras, data, now, windowDays);
  };
  slider.value = DETECTION_WINDOW_H / 24;
  slider.addEventListener('input', update);
  update();
}

main().catch((error) => {
  const box = document.getElementById('error');
  box.textContent = `${error.message}. Start a local server with "npm start", the page does not work from a file.`;
  box.hidden = false;
});
