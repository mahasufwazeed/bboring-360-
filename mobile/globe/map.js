// The Community map: MapLibre with OpenFreeMap tiles, a globe when zoomed out and streets when
// zoomed in. Runs inside the app's WebView; see src/components/CommunityMap.tsx.
//
// App -> page: window.__map.setCities([{ id, name, lat, lon, exact, count, people: [{ id, name, avatar, postId }] }]), .goTo({ lat, lon, zoom }),
//              .setMe({ lat, lon, accuracy }), .setFound({ lat, lon } or null), .setTop(pixels),
//              .setSelected({ lat, lon } or null), .setStill(true: no animation), .zoomBy(1 or -1)
// Page -> app: { type: 'ready' } | { type: 'city', id } | { type: 'post', id } | { type: 'offline' } | { type: 'online' }
//              | { type: 'zoom', in, out: whether each is possible } | { type: 'error', message }
import { AttributionControl, Map as MapView, Marker, setWorkerUrl } from 'maplibre-gl';
import workerCode from 'virtual:map-worker';
import style from './map-style.json';
import { addPlaceMarkers, avatarLayer, selectedPulse } from './markers.js';

const FLY_MS = 1400;
// Seen from far away a dot is as big as a country, so it stands above its spot, like a pin: Chennai's
// dot is then over India, not over Sri Lanka. Up close it is centred on the spot.
const LIFT = ['interpolate', ['linear'], ['zoom'], 3, ['literal', [0, -24]], 6, ['literal', [0, 0]]];
const ZOOM_STEPS = [1.4, 5, 11, 15, 17]; // the zoom buttons: globe, country, city, street, building
const AIM_REACH = 140; // zooming in goes to a dot this many pixels away, rather than to empty map
const EYE = [0, -90]; // where a place is shown: above the middle, clear of the sheet below
const TAP_SLIP = 6; // pixels two fingers may slip and still be a tap, not a pinch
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

/**
 * A tap with two fingers zooms out one level. MapLibre also takes a short, quick pinch for such a tap
 * (up to 30 pixels, half a second), so spreading two fingers a little zoomed out instead of in.
 * It has no option for this; the fields are MapLibre's own (tap_zoom.ts), so check them when updating it.
 */
function pinchIsNoTap(map) {
  const tap = map.doubleClickZoom._tapZoom?._zoomOut?.singleTap;
  if (!tap) return;
  const touchmove = tap.touchmove;
  tap.touchmove = function (event, points, touches) {
    touchmove.call(this, event, points, touches);
    if (!this.centroid) return;
    touches.forEach((touch, i) => {
      const from = this.touches[touch.identifier];
      if (from && points[i].dist(from) > TAP_SLIP) this.aborted = true;
    });
  };
}

/**
 * MapLibre sorts out overlapping names only every 300 ms, so they pile up while zooming out. Then, and
 * only then, it does so on every frame: that is slower, and not needed when zooming in or dragging.
 * _fadeDuration is MapLibre's own field; the public option cannot change once the map runs.
 */
function keepNamesApart(map) {
  const usual = map._fadeDuration;
  let last = map.getZoom();
  map.on('zoom', () => {
    const zoom = map.getZoom();
    if (zoom !== last) map._fadeDuration = zoom < last ? 0 : usual;
    last = zoom;
  });
  map.on('zoomend', () => {
    map._fadeDuration = usual;
  });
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
  pinchIsNoTap(map);
  keepNamesApart(map);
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

  // The map also reports markers on the far side of the globe. Only those facing us count.
  const faces = ([lon, lat]) => {
    const rad = Math.PI / 180;
    const { lng: lon0, lat: lat0 } = map.getCenter();
    const cos = Math.sin(lat * rad) * Math.sin(lat0 * rad) + Math.cos(lat * rad) * Math.cos(lat0 * rad) * Math.cos((lon - lon0) * rad);
    return cos > 0.2;
  };

  // The zoom buttons. While the map is still moving, the next tap counts on from where it is going,
  // so quick taps are not lost.
  let spots = []; // where the posts are, exactly: the map rounds its own markers when zoomed out
  let aim = null; // { center, zoom } the buttons are flying to
  const nextZoom = (zoom, way) =>
    way > 0 ? ZOOM_STEPS.find((step) => step > zoom + 0.3) : ZOOM_STEPS.findLast((step) => step < zoom - 0.3);
  const zoomBy = (way) => {
    const from = flight ? aim : null;
    const zoom = nextZoom(from?.zoom ?? map.getZoom(), way);
    if (zoom === undefined) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const lift = map.getZoom() < 2 ? [0, 0] : EYE;
    const eye = [clientWidth / 2 + lift[0], clientHeight / 2 + lift[1]];
    let center = from?.center ?? map.unproject(eye).toArray();
    if (way > 0 && !from) {
      const away = ([lon, lat]) => {
        const { x, y } = map.project([lon, lat]);
        return Math.hypot(x - eye[0], y - eye[1]);
      };
      const [dot] = spots.filter(faces).sort((a, b) => away(a) - away(b));
      if (dot && away(dot) < AIM_REACH) center = dot;
    }
    const globe = zoom < 2; // the whole globe stays upright and in the middle, as in keepUpright
    fly({ center: globe ? [center[0], clamp(center[1], -35, 35)] : center, zoom, offset: globe ? [0, 0] : EYE, duration: FLY_MS / 2 });
    aim = { center, zoom };
  };
  let possible = '';
  map.on('moveend', () => {
    if (flight) return;
    aim = null;
    const zoom = map.getZoom();
    const message = { type: 'zoom', in: nextZoom(zoom, 1) !== undefined, out: nextZoom(zoom, -1) !== undefined };
    if (JSON.stringify(message) === possible) return;
    possible = JSON.stringify(message);
    post(message);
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
        spots = cities.map(({ lat, lon }) => [lon, lat]);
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
      goTo: ({ lat, lon, zoom }) => fly({ center: [lon, lat], zoom, offset: EYE, duration: FLY_MS }),
      zoomBy,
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
    const [hit] = map.queryRenderedFeatures(box, { layers: ['cities', 'place-names'] }).filter((f) => faces(f.geometry.coordinates));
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
