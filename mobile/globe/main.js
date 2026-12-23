// The Community globe. Runs inside the app's WebView; see src/components/CommunityGlobe.tsx.
//
// App -> page: window.__globe.setCities([{ id, name, lat, lon, count, photo }]), .setPaused(bool),
//              .setReduceMotion(bool), .closeCity()
// Page -> app: { type: 'ready' } | { type: 'city', id } | { type: 'error', message }
import {
  AmbientLight,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  MeshToonMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  RedFormat,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three';
import art from 'virtual:art';

const RAD = Math.PI / 180;
const FAR = 7.3; // whole planet in view
const NEAR = 2.2;
const CITY = 3.1; // after tapping a city
const PIN_SPACE = 50; // pixels two pins need between them
const TOP = 185; // pixels covered by the app's title, plus the height of a pin
const BOTTOM = 120; // pixels covered by the app's tab bar
const SIDE = 26; // half a pin: closer to the edge than this, its picture would be cut
const LABEL_MARGIN = 6; // pixels a city name keeps from the edge
const MAX_TILT = 35; // degrees: further, and the globe looks as if it tips over the pole
const MAX_CITY_TILT = 50; // zoomed in on a city the pole is out of view, so far-north cities may go further

const post = (message) => window.ReactNativeWebView?.postMessage(JSON.stringify(message));

/** Matches how SphereGeometry lays out its picture. */
function onGlobe(lat, lon, radius = 1) {
  const phi = (90 - lat) * RAD;
  const theta = (lon + 180) * RAD;
  return new Vector3(-Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)).multiplyScalar(radius);
}

const UP = new Vector3(0, 1, 0);
function stand(object, at) {
  object.position.copy(at);
  object.quaternion.setFromUnitVectors(UP, at.clone().normalize());
}

function toon(color, shades) {
  const gradientMap = new DataTexture(new Uint8Array(shades), shades.length, 1, RedFormat);
  gradientMap.minFilter = gradientMap.magFilter = NearestFilter;
  gradientMap.needsUpdate = true;
  return new MeshToonMaterial({ color, gradientMap });
}

const PEAKS = [
  [30, 82], [28.5, 87], [32, 78], [34, 75], [29, 92], [46, 9], [46.5, 12], [-15, -71], [-22, -67], [-33, -70],
  [44, -110], [50, -117], [39, -106], [-3, 37],
];
const CLOUDS = [
  [38, 52], [-14, 66], [-24, 92], [2, 102], [48, 100], [8, 42], [-6, 20], [52, 20], [24, 140], [5, -30], [30, -60],
  [-20, -20], [10, -120], [-30, -110], [40, -150], [-10, 160], [-38, 55],
];
const PUFFS = [
  [0, 0, 0.05], [0.05, 0, 0.036], [-0.05, 0, 0.034], [0.085, 0, 0.022], [-0.082, 0, 0.02], [0.018, 0.012, 0.038],
];

function buildPlanet(map, height) {
  const planet = new Group();
  const ground = toon('#fff', [165, 215, 255]);
  Object.assign(ground, { map, displacementMap: height, displacementScale: 0.022, bumpMap: height, bumpScale: 3 });
  planet.add(new Mesh(new SphereGeometry(1, 256, 128), ground));

  const dummy = new Object3D();
  const shades = [170, 220, 255];
  const crowns = new InstancedMesh(new SphereGeometry(0.021, 10, 8), toon('#2FA84F', shades), art.trees.length);
  const trunks = new InstancedMesh(new CylinderGeometry(0.005, 0.006, 0.026, 5), toon('#9A6B3F', shades), art.trees.length);
  art.trees.forEach(([lat, lon, size], i) => {
    stand(dummy, onGlobe(lat, lon, 1.028));
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    stand(dummy, onGlobe(lat, lon, 1.052));
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  });
  planet.add(trunks, crowns);

  const rocks = new InstancedMesh(new ConeGeometry(0.8, 1.5, 6), toon('#A79BC9', shades), PEAKS.length);
  const caps = new InstancedMesh(new ConeGeometry(0.36, 0.68, 6), toon('#fff', shades), PEAKS.length);
  PEAKS.forEach(([lat, lon], i) => {
    const size = 0.045 + 0.012 * (i % 3);
    dummy.scale.setScalar(size);
    stand(dummy, onGlobe(lat, lon, 1.02 + size * 0.6));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    stand(dummy, onGlobe(lat, lon, 1.02 + size * 1.03));
    dummy.updateMatrix();
    caps.setMatrixAt(i, dummy.matrix);
  });
  planet.add(rocks, caps);

  // Clouds keep facing the viewer (see draw), so they always read as clouds.
  const white = toon('#fff', [150, 205, 255]);
  white.emissive.set('#cfe9ff');
  white.emissiveIntensity = 0.12;
  const puff = new SphereGeometry(1, 14, 10);
  const clouds = CLOUDS.map(([lat, lon], i) => {
    const cloud = new InstancedMesh(puff, white, PUFFS.length);
    PUFFS.forEach(([x, y, r], k) => {
      dummy.position.set(x, y, 0);
      dummy.quaternion.identity();
      dummy.scale.set(r, r * 0.7, r);
      dummy.updateMatrix();
      cloud.setMatrixAt(k, dummy.matrix);
    });
    cloud.position.copy(onGlobe(lat, lon, 1.13));
    cloud.scale.setScalar(0.95 + 0.25 * (i % 3));
    planet.add(cloud);
    return cloud;
  });
  return { planet, clouds };
}

async function start() {
  const stage = document.getElementById('stage');
  const pinLayer = document.getElementById('pins');
  const canvas = document.getElementById('globe');
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  canvas.addEventListener('webglcontextlost', () => post({ type: 'error', message: 'The phone closed the globe.' }));

  const loader = new TextureLoader();
  const [map, height] = await Promise.all([loader.loadAsync(art.map), loader.loadAsync(art.height)]);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = height.wrapS = RepeatWrapping;

  const scene = new Scene();
  const camera = new PerspectiveCamera(28, 1, 0.1, 50);
  const sun = new DirectionalLight('#fff', 2);
  sun.position.set(-3, 4, 5);
  const { planet, clouds } = buildPlanet(map, height);
  scene.add(sun, new AmbientLight('#fff', 1.15), planet);

  let view = { lat: 14, lon: 76, distance: FAR };
  let target = null;
  let spinning = true;
  let paused = false;
  let reduceMotion = false;
  let dirty = true;
  let pins = [];
  let selected = null;
  let size = { w: 1, h: 1 };

  const clampLat = (lat, most = MAX_TILT) => Math.max(-most, Math.min(most, lat));
  const clampDistance = (d) => Math.max(NEAR, Math.min(FAR * 1.15, d));

  function resize() {
    size = { w: stage.clientWidth || 1, h: stage.clientHeight || 1 };
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  window.addEventListener('resize', resize);
  resize();

  function placePins() {
    const taken = [];
    // Pins are sorted by post count: when two cities would overlap, the busier one shows until
    // the user zooms in. The city that was tapped always shows.
    const order = selected ? [selected, ...pins.filter((p) => p !== selected)] : pins;
    order.forEach((pin) => {
      const at = pin.at.clone().applyMatrix4(planet.matrixWorld);
      const facing = at.clone().normalize().dot(camera.position.clone().sub(at).normalize());
      const screen = at.project(camera);
      const x = ((screen.x + 1) / 2) * size.w;
      const y = ((1 - screen.y) / 2) * size.h;
      const clear = y > TOP && y < size.h - BOTTOM && x > SIDE && x < size.w - SIDE;
      const show = clear && facing > 0.18 && !taken.some(([a, b]) => Math.abs(a - x) < PIN_SPACE && Math.abs(b - y) < PIN_SPACE);
      if (show) taken.push([x, y]);
      pin.element.style.transform = `translate(${x}px, ${y}px)`;
      // Near the edge the name slides inwards, so all of it can be read.
      const room = pin.labelWidth / 2 + LABEL_MARGIN;
      const labelX = Math.max(room, Math.min(size.w - room, x));
      pin.label.style.transform = `translateX(calc(-50% + ${labelX - x}px))`;
      pin.element.classList.toggle('off', !show);
      pin.element.style.zIndex = String(Math.round(y));
    });
  }

  let last = 0;
  let drawn = false;
  function draw(now) {
    requestAnimationFrame(draw);
    const step = Math.min(3, (now - last) / 16.7);
    last = now;
    if (paused) return;
    if (target) {
      const k = reduceMotion ? 1 : 1 - Math.pow(0.91, step);
      view.lon += (((target.lon - view.lon + 540) % 360 + 360) % 360 - 180) * k;
      view.lat += (target.lat - view.lat) * k;
      view.distance += (target.distance - view.distance) * k;
      if (Math.abs(target.distance - view.distance) < 0.002 && Math.abs(target.lat - view.lat) < 0.02) target = null;
      dirty = true;
    } else if (spinning && !reduceMotion) {
      view.lon += 0.05 * step;
      dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    planet.rotation.set(view.lat * RAD, -(view.lon + 90) * RAD, 0);
    clouds.forEach((cloud) => cloud.quaternion.copy(planet.quaternion).invert());
    camera.position.z = view.distance * (window.__fit ?? Math.max(1, 0.62 / camera.aspect));
    planet.updateMatrixWorld();
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    placePins();
    if (!drawn) {
      drawn = true;
      // The app hides its picture of the planet now, so the real one must be on the screen.
      requestAnimationFrame(() => post({ type: 'ready' }));
    }
  }

  // One finger spins, two fingers zoom.
  const touches = new Map();
  const spread = () => {
    const [a, b] = [...touches.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  };
  let pinch = null;
  stage.addEventListener('pointerdown', (e) => {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    spinning = false;
    target = null;
    pinch = touches.size === 2 ? { spread: spread(), distance: view.distance } : null;
  });
  window.addEventListener('pointermove', (e) => {
    const touch = touches.get(e.pointerId);
    if (!touch) return;
    const dx = e.clientX - touch.x;
    const dy = e.clientY - touch.y;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      view.distance = clampDistance(1 + ((pinch.distance - 1) * pinch.spread) / spread());
    } else if (touches.size === 1) {
      const degreesPerPixel = 0.05 * (view.distance - 0.8);
      view.lon -= dx * degreesPerPixel;
      // Coming from a far-north city, let the finger lead back instead of jumping to the limit.
      view.lat = clampLat(view.lat + dy * degreesPerPixel, Math.max(MAX_TILT, Math.abs(view.lat)));
    }
    dirty = true;
  });
  const release = (e) => {
    touches.delete(e.pointerId);
    pinch = null;
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  function openCity(pin) {
    spinning = false;
    selected = pin;
    // Aim a little south, so the city sits above the sheet that opens over the lower part.
    target = { lat: clampLat(pin.city.lat - 7, MAX_CITY_TILT), lon: pin.city.lon, distance: CITY };
    post({ type: 'city', id: pin.city.id });
  }

  function makePin(city) {
    const element = document.createElement('button');
    element.className = 'pin off';
    element.setAttribute('aria-label', `${city.name}, ${city.count} ${city.count === 1 ? 'post' : 'posts'}`);
    const bubble = document.createElement('span');
    bubble.className = 'bubble';
    bubble.textContent = city.name.slice(0, 1);
    const count = document.createElement('i');
    count.textContent = city.count > 99 ? '99+' : String(city.count);
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = city.name;
    element.append(bubble, count, label);
    const pin = { city, element, bubble, label, labelWidth: 0, at: onGlobe(city.lat, city.lon, 1.03) };
    element.addEventListener('click', () => openCity(pin));
    return pin;
  }

  // Post pictures are 4K panoramas: load them one at a time and keep only a small round copy.
  let photoRun = 0;
  async function loadPhotos() {
    const run = ++photoRun;
    for (const pin of pins) {
      if (!pin.city.photo) continue;
      const image = new Image();
      image.src = pin.city.photo;
      const loaded = await image.decode().then(() => true, () => false);
      if (run !== photoRun) return;
      if (!loaded || !image.naturalHeight) continue;
      const small = document.createElement('canvas');
      small.width = small.height = 88;
      const side = Math.min(image.naturalWidth, image.naturalHeight) * 0.6;
      small
        .getContext('2d')
        .drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 88, 88);
      image.src = '';
      pin.bubble.replaceChildren(small);
    }
  }

  window.__globe = {
    setCities(cities) {
      const openId = selected?.city.id;
      pins = [...cities].sort((a, b) => b.count - a.count).map(makePin);
      selected = pins.find((pin) => pin.city.id === openId) ?? null;
      pinLayer.replaceChildren(...pins.map((pin) => pin.element));
      pins.forEach((pin) => (pin.labelWidth = pin.label.offsetWidth));
      dirty = true;
      void loadPhotos();
    },
    setPaused(value) {
      paused = value;
      dirty = true;
    },
    setReduceMotion(value) {
      reduceMotion = value;
    },
    closeCity() {
      if (!selected) return;
      selected = null;
      target = { lat: clampLat(view.lat + 7), lon: view.lon, distance: FAR };
    },
  };

  requestAnimationFrame(draw);
}

start().catch((error) => post({ type: 'error', message: String(error?.message ?? error) }));
