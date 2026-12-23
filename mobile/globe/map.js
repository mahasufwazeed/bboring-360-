// The Community map: MapLibre with OpenFreeMap tiles, a globe when zoomed out and streets when
// zoomed in. Runs inside the app's WebView; see src/components/CommunityMap.tsx.
//
// App -> page: window.__map.setCities([{ id, lat, lon, count }]), .goTo({ lat, lon, zoom }),
//              .setMe({ lat, lon }), .setTop(pixels)
// Page -> app: { type: 'ready' } | { type: 'city', id } | { type: 'offline' } | { type: 'online' }
//              | { type: 'error', message }
import { AttributionControl, Map as MapView, setWorkerUrl } from 'maplibre-gl';
import workerCode from 'virtual:map-worker';
import style from './map-style.json';

const FLY_MS = 1400;
const TAP_REACH = 14; // pixels around a finger tap that still count as a marker

const post = (message) => window.ReactNativeWebView?.postMessage(JSON.stringify(message));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const points = (list) => ({
  type: 'FeatureCollection',
  features: list.map(({ lat, lon, ...properties }) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates: [lon, lat] },
  })),
});

/** The newest flight still in the air, or 0. */
let flight = 0;

/**
 * Zoomed out, the planet must not tip over a pole; zoomed in, far-north towns must be reachable.
 * Not during a flight: it zooms out on the way, and the limit would move the place it lands.
 */
function keepUpright(center, zoom) {
  const most = flight ? 84 : clamp(35 + (zoom - 2) * 12, 35, 84);
  const z = clamp(zoom, 0.6, 18);
  center.lat = clamp(center.lat, -most, most);
  return { center, zoom: z };
}

function start() {
  setWorkerUrl(URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' })));
  const map = new MapView({
    container: 'map',
    style,
    center: [78, 18],
    zoom: 1.4,
    minZoom: 0.6,
    maxZoom: 18,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    transformConstrain: keepUpright,
  });
  map.touchZoomRotate.disableRotation(); // north stays up
  map.addControl(new AttributionControl({ compact: false }), 'top-left');

  let flights = 0;
  const fly = (options) => {
    map.stop(); // ends an earlier flight first
    flight = ++flights;
    map.flyTo(options, { flight });
  };
  map.on('moveend', (e) => {
    if (e.flight === flight) flight = 0;
  });

  // The style is built in, so the only thing that can be missing is the map data.
  let offline = false;
  const setOffline = (value) => {
    if (value === offline) return;
    offline = value;
    post({ type: value ? 'offline' : 'online' });
  };
  map.on('error', (e) => {
    if (e.sourceId === 'openmaptiles' || /fetch|network/i.test(e.error?.message ?? '')) setOffline(true);
  });
  map.on('sourcedata', (e) => {
    if (e.sourceId === 'openmaptiles' && e.tile?.state === 'loaded') setOffline(false);
  });

  map.once('style.load', () => {
    map.addSource('cities', {
      type: 'geojson',
      data: points([]),
      cluster: true, // MapLibre groups the markers with Supercluster
      clusterRadius: 46,
      clusterMaxZoom: 10,
      clusterProperties: { sum: ['+', ['get', 'count']] },
    });
    map.addSource('me', { type: 'geojson', data: points([]) });
    const total = ['coalesce', ['get', 'sum'], ['get', 'count']];
    map.addLayer({
      id: 'cities',
      type: 'circle',
      source: 'cities',
      paint: {
        'circle-color': '#07422A',
        'circle-radius': ['step', total, 17, 10, 20, 50, 24, 200, 29],
        'circle-stroke-width': 3,
        // A group of cities has a lime ring, a single city a white one.
        'circle-stroke-color': ['case', ['has', 'sum'], '#A6EA3F', '#fff'],
      },
    });
    map.addLayer({
      id: 'city-counts',
      type: 'symbol',
      source: 'cities',
      layout: {
        'text-field': ['case', ['>', total, 999], '999+', ['to-string', total]],
        'text-font': ['Noto Sans Bold'],
        'text-size': 14,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#A6EA3F' },
    });
    map.addLayer({
      id: 'me',
      type: 'circle',
      source: 'me',
      paint: { 'circle-color': '#1E6BFF', 'circle-radius': 8, 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' },
    });
    window.__map = {
      setCities: (cities) => map.getSource('cities').setData(points(cities)),
      setMe: (place) => map.getSource('me').setData(points([place])),
      // A little above the middle, clear of the sheet that covers the lower part.
      goTo: ({ lat, lon, zoom }) => fly({ center: [lon, lat], zoom, offset: [0, -90], duration: FLY_MS }),
      setTop: (pixels) => document.documentElement.style.setProperty('--top', `${pixels}px`),
    };
    post({ type: 'ready' });
  });

  map.on('click', async ({ point: { x, y } }) => {
    if (!map.getLayer('cities')) return;
    const box = [[x - TAP_REACH, y - TAP_REACH], [x + TAP_REACH, y + TAP_REACH]];
    const [hit] = map.queryRenderedFeatures(box, { layers: ['cities'] });
    if (!hit) return;
    const [lon, lat] = hit.geometry.coordinates;
    if (hit.properties.cluster) {
      const zoom = await map.getSource('cities').getClusterExpansionZoom(hit.properties.cluster_id);
      fly({ center: [lon, lat], zoom: zoom + 0.4, duration: FLY_MS / 2 });
    } else {
      post({ type: 'city', id: hit.properties.id });
    }
  });
}

try {
  start();
} catch (error) {
  post({ type: 'error', message: String(error?.message ?? error) });
}
