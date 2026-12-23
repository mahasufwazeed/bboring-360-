// Runs in a desktop browser at build time only: paints the cartoon map once, so phones load a
// finished picture instead of drawing the world themselves.
//
// No country borders are drawn, on purpose. Natural Earth shows Kashmir along the line of control,
// not India's official boundary. Climate zones are blurred so that no border shows through either.
import { geoEquirectangular, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import topo from 'world-atlas/countries-50m.json';

const W = 4096;
const H = 2048;
const DESERT = new Set(
  ('Algeria,Libya,Egypt,Saudi Arabia,Yemen,Oman,United Arab Emirates,Qatar,Kuwait,Iraq,Iran,Jordan,Syria,Mauritania,Mali,' +
    'Niger,Chad,Sudan,W. Sahara,Morocco,Tunisia,Turkmenistan,Uzbekistan,Australia,Namibia,Botswana,Mongolia,Somalia,' +
    'Eritrea,Djibouti,Israel,Palestine').split(',')
);
const SNOW = new Set(['Greenland', 'Antarctica', 'Iceland']);
const TREES = 260;

const land = feature(topo, topo.objects.land);
const countries = feature(topo, topo.objects.countries).features;

function layer(w = W, h = H) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.lineJoin = ctx.lineCap = 'round';
  const path = geoPath(geoEquirectangular().translate([w / 2, h / 2]).scale(w / (2 * Math.PI)), ctx);
  return { canvas, ctx, path };
}

function paint() {
  const zone = layer();
  zone.ctx.filter = 'blur(16px)';
  for (const [names, color] of [[DESERT, '#0f0'], [SNOW, '#00f']]) {
    zone.ctx.beginPath();
    countries.filter((f) => names.has(f.properties.name)).forEach((f) => zone.path(f));
    zone.ctx.fillStyle = color;
    zone.ctx.fill();
  }
  const zones = zone.ctx.getImageData(0, 0, W, H).data;

  const mask = layer();
  mask.ctx.beginPath();
  mask.path(land);
  mask.ctx.fill();
  const isLand = mask.ctx.getImageData(0, 0, W, H).data;

  const map = layer();
  const sea = map.ctx.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#8FE3F5');
  sea.addColorStop(0.5, '#3CC3EE');
  sea.addColorStop(1, '#8FE3F5');
  map.ctx.fillStyle = sea;
  map.ctx.fillRect(0, 0, W, H);
  map.ctx.beginPath();
  map.path(land);
  for (const [width, color] of [[64, '#5BD0F2'], [36, '#8DE4F7'], [13, '#FFF1C4']]) {
    map.ctx.lineWidth = width;
    map.ctx.strokeStyle = color;
    map.ctx.stroke();
  }
  map.ctx.fillStyle = '#7ED957';
  map.ctx.fill();
  const image = map.ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < image.data.length; i += 4) {
    if (isLand[i + 3] < 128 || zones[i + 3] < 128) continue;
    image.data.set(zones[i + 2] > zones[i + 1] ? [255, 255, 255] : [255, 214, 130], i);
  }
  map.ctx.putImageData(image, 0, 0);

  const height = layer(1024, 512);
  height.ctx.fillRect(0, 0, 1024, 512);
  height.ctx.filter = 'blur(1.5px)';
  height.ctx.beginPath();
  height.path(land);
  height.ctx.fillStyle = '#fff';
  height.ctx.fill();

  // Trees stand on green land only, clear of the coast. Same seed, same forest.
  const green = (lat, lon) => {
    const x = Math.floor((((lon + 540) % 360) / 360) * W);
    const y = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    const i = (y * W + x) * 4 + 3;
    return isLand[i] >= 128 && zones[i] < 128;
  };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const trees = [];
  while (trees.length < TREES) {
    const lat = (Math.asin(random() * 1.7 - 0.75) * 180) / Math.PI;
    const lon = random() * 360 - 180;
    const clear = [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([a, b]) => green(lat + a, lon + b));
    if (clear) trees.push([+lat.toFixed(1), +lon.toFixed(1), +(0.8 + random() * 0.6).toFixed(2)]);
  }

  return { map: map.canvas.toDataURL('image/webp', 0.88), height: height.canvas.toDataURL('image/webp', 0.9), trees };
}

window.art = paint();
