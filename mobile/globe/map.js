// The Community map: MapLibre with OpenFreeMap tiles, a globe when zoomed out and streets when
// zoomed in. Runs inside the app's WebView; see src/components/CommunityMap.tsx.
//
// App -> page: window.__map.setCities([{ id, name, lat, lon, exact, count, people: [{ id, name, avatar, postId }] }]), .goTo({ lat, lon, zoom }),
//              .setMe({ lat, lon, accuracy }), .setFound({ lat, lon } or null), .setTop(pixels),
//              .setSelected({ lat, lon } or null), .setStill(true: no animation), .zoomOut()
// Page -> app: { type: 'ready' } | { type: 'city', id } | { type: 'post', id } | { type: 'offline' } | { type: 'online' }
//              | { type: 'zoom', in: true when there is something to zoom out of } | { type: 'error', message }
import { AttributionControl, Map as MapView, Marker, setWorkerUrl } from 'maplibre-gl';
import workerCode from 'virtual:map-worker';
import style from './map-style.json';
import { addPlaceMarkers, avatarLayer, selectedPulse } from './markers.js';

const FLY_MS = 1400;
// Seen from far away a dot is as big as a country, so it stands above its spot, like a pin: Chennai's
// dot is then over India, not over Sri Lanka. Up close it is centred on the spot.
const LIFT = ['interpolate', ['linear'], ['zoom'], 3, ['literal', [0, -24]], 6, ['literal', [0, 0]]];
const ZOOM_STEPS = [11, 5, 1.4]; // zooming out from a street: its city, its country, the globe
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

/** A circle on the ground: the phone knows only roughly where it is, so a dot alone would mislead. */
function area({ lat, lon, accuracy }) {
  const ring = Array.from({ length: 65 }, (_, i) => {
    const angle = (i / 64) * Math.PI * 2;
    const north = (Math.sin(angle) * accuracy) / 111320;
    const east = (Math.cos(angle) * accuracy) / (111320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    return [lon + east, lat + north];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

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

  let zoomedIn = false;
  map.on('moveend', () => {
    if (flight || map.getZoom() > 2 === zoomedIn) return;
    zoomedIn = !zoomedIn;
    post({ type: 'zoom', in: zoomedIn });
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
      clusterRadius: 52,
      clusterMaxZoom: 16,
      clusterProperties: { sum: ['+', ['get', 'count']] },
    });
    map.addSource('me', { type: 'geojson', data: points([]) });
    map.addSource('me-area', { type: 'geojson', data: points([]) });
    map.addLayer({ id: 'me-area', type: 'fill', source: 'me-area', paint: { 'fill-color': '#1E6BFF', 'fill-opacity': 0.14 } });
    const total = ['coalesce', ['get', 'sum'], ['get', 'count']];
    map.addLayer({
      id: 'cities',
      type: 'circle',
      source: 'cities',
      paint: {
        'circle-color': '#07422A',
        'circle-radius': ['step', total, 17, 10, 20, 50, 24, 200, 29],
        'circle-translate': LIFT,
        'circle-stroke-width': 3,
        // A group of cities has a lime ring, a single city a white one.
        'circle-stroke-color': ['case', ['has', 'sum'], '#A6EA3F', '#fff'],
      },
    });
    map.addLayer({
      id: 'cities-counts',
      type: 'symbol',
      source: 'cities',
      layout: {
        'text-field': ['case', ['>', total, 999], '999+', ['to-string', total]],
        'text-font': ['Noto Sans Bold'],
        'text-size': 14,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#A6EA3F', 'text-translate': LIFT },
    });
    addPlaceMarkers(map, 'cities');
    map.addLayer({
      id: 'me',
      type: 'circle',
      source: 'me',
      paint: { 'circle-color': '#1E6BFF', 'circle-radius': 8, 'circle-stroke-width': 3, 'circle-stroke-color': '#fff' },
    });
    const found = new Marker({ color: '#E5484D', anchor: 'bottom' });
    const people = avatarLayer(map, {
      source: 'cities',
      dots: 'cities',
      names: 'place-names',
      top: () => top,
      onTap: ({ postId }) => post({ type: 'post', id: postId }),
    });
    let top = 180;
    window.__map = {
      setCities: (cities) => {
        map.getSource('cities').setData(points(cities.map(({ people, ...place }) => place)));
        people.setPlaces(cities);
      },
      setSelected: selectedPulse(map),
      setStill: (still) => document.body.classList.toggle('still', still),
      setMe: (place) => {
        map.getSource('me').setData(points([place]));
        map.getSource('me-area').setData(area(place));
      },
      setFound: (place) => {
        found.remove();
        if (place) found.setLngLat([place.lon, place.lat]).addTo(map);
      },
      // A little above the middle, clear of the sheet that covers the lower part.
      goTo: ({ lat, lon, zoom }) => fly({ center: [lon, lat], zoom, offset: [0, -90], duration: FLY_MS }),
      zoomOut: () => {
        const zoom = ZOOM_STEPS.find((step) => step < map.getZoom() - 0.6) ?? 1.4;
        const { lng, lat } = map.getCenter();
        // The whole globe stays upright, as in keepUpright.
        fly({ center: [lng, zoom < 2 ? clamp(lat, -35, 35) : lat], zoom, duration: FLY_MS / 2 });
      },
      setTop: (pixels) => {
        top = pixels;
        document.documentElement.style.setProperty('--top', `${pixels}px`);
      },
    };
    post({ type: 'ready' });
  });

  map.on('click', async ({ point: { x, y } }) => {
    if (!map.getLayer('cities')) return;
    const box = [[x - TAP_REACH, y - TAP_REACH], [x + TAP_REACH, y + TAP_REACH]];
    const [hit] = map.queryRenderedFeatures(box, { layers: ['cities', 'place-names'] });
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
