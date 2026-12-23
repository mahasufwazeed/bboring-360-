// Markers for the Community map: PlaceMarker, a white name label under a green dot, and AvatarMarker,
// a round picture of the person who posted there. Only map.js uses this file.
import { Marker } from 'maplibre-gl';

/** Zoom from which places show their name, and from which people show. Further out there are only dots. */
export const NAMES_FROM = 9;
export const PEOPLE_FROM = 14;

const PEOPLE_PER_PLACE = 3;
const MAX_PLACES = 16; // places with avatars on screen at once
const WIDTH = 58; // room for one avatar
const ABOVE = 72; // from the spot up to the top of a floating avatar
const BELOW = 6;
const CREDIT = 26; // the map credit under the search box
const LEAVE_MS = 220; // as long as the fade in map.html

// ---- PlaceMarker ----

/** The white rounded box behind a name. The map stretches its middle to fit the text. */
function labelBox() {
  const scale = 3;
  const [width, height, radius] = [30 * scale, 24 * scale, 11 * scale];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#fff';
  paint.strokeStyle = 'rgba(7, 66, 42, .16)';
  paint.lineWidth = scale;
  paint.beginPath();
  paint.roundRect(scale, scale, width - 2 * scale, height - 2 * scale, radius);
  paint.fill();
  paint.stroke();
  return [
    paint.getImageData(0, 0, width, height),
    { pixelRatio: scale, stretchX: [[14 * scale, 16 * scale]], stretchY: [[11.5 * scale, 12.5 * scale]], content: [9 * scale, 4 * scale, 21 * scale, 20 * scale] },
  ];
}

/** Names under the dots. The map itself fades them, and leaves out names that would overlap. */
export function addPlaceMarkers(map, source) {
  map.addImage('place-label', ...labelBox());
  map.addLayer({
    id: 'place-names',
    type: 'symbol',
    source,
    minzoom: NAMES_FROM,
    filter: ['!', ['has', 'point_count']],
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 13,
      'text-anchor': 'top',
      'text-max-width': 11,
      // Below the dot; from street level, below the avatar's name.
      'text-offset': ['step', ['zoom'], ['literal', [0, 2.1]], PEOPLE_FROM, ['case', ['get', 'exact'], ['literal', [0, 2.35]], ['literal', [0, 2.1]]]],
      'icon-image': 'place-label',
      'icon-text-fit': 'both',
      'symbol-sort-key': ['-', 0, ['get', 'count']],
    },
    paint: {
      'text-color': '#07422A',
      'text-opacity': ['interpolate', ['linear'], ['zoom'], NAMES_FROM, 0, NAMES_FROM + 0.5, 1],
      'icon-opacity': ['interpolate', ['linear'], ['zoom'], NAMES_FROM, 0, NAMES_FROM + 0.5, 1],
    },
  });
}

/** A soft ring that spreads from the dot of the place whose posts are open. */
export function selectedPulse(map) {
  const element = document.createElement('div');
  element.className = 'pulse';
  element.innerHTML = '<i></i>';
  const marker = new Marker({ element });
  return (place) => {
    marker.remove();
    if (place) marker.setLngLat([place.lon, place.lat]).addTo(map);
  };
}

// ---- AvatarMarker ----

const SKIN = ['#F6CFA9', '#E3AC7E', '#C68A5C', '#9C643D', '#714428'];
const HAIR = ['#2A1B14', '#4A2C1B', '#1D2430', '#7A4522'];
const SHIRT = ['#F2B632', '#EE6C4D', '#3D8BFD', '#8E5CD9', '#17A589', '#E8578A'];
const BACK = ['#CFF3FF', '#FFE9B8', '#DDF7C2', '#FFD9D2', '#E5DBFF'];
const HAIRSTYLES = [
  '<path d="M13 21c-1-10 5-15 11-15s12 5 11 15c-2-5-5-7-8-8-4 2-9 3-14 8z"/>',
  '<path d="M12 23c-2-12 4-18 12-18s14 6 12 18l-2 9c-1 1-3 1-3-1V18c-5 0-10-2-12-4-1 3-3 4-2 7v10c0 2-3 2-4 1z"/>',
  '<g><circle cx="15" cy="15" r="5"/><circle cx="20" cy="10" r="5.5"/><circle cx="27" cy="9.500" r="5.500"/><circle cx="33" cy="15" r="5"/><path d="M13 20c3-5 6-6 11-6s8 1 11 6l-1-7H14z"/></g>',
  '<path d="M13 20c0-9 5-13 11-13s11 4 11 13c-3-4-7-5-11-5s-8 1-11 5z"/><circle cx="24" cy="6" r="4"/>',
];

/** The same person always gets the same face. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A cartoon face for people without a profile photo. It blinks and waves (see map.html). */
function drawnFace(id) {
  const seed = hash(id);
  const pick = (list, step) => list[Math.floor(seed / step) % list.length];
  const skin = pick(SKIN, 1);
  return `<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="${pick(BACK, 7)}"/>
<path d="M8 50c0-11 7-15 16-15s16 4 16 15z" fill="${pick(SHIRT, 31)}"/><path d="M20 29h8v7c0 3-8 3-8 0z" fill="${skin}"/>
<ellipse cx="24" cy="22" rx="10" ry="11" fill="${skin}"/><g fill="${pick(HAIR, 131)}">${pick(HAIRSTYLES, 521)}</g>
<g class="eyes" fill="#1B1B1B"><circle cx="20" cy="23" r="1.500"/><circle cx="28" cy="23" r="1.500"/></g>
<path d="M20 27.500c2 2.600 6 2.600 8 0" fill="none" stroke="#7A2E1F" stroke-width="1.500" stroke-linecap="round"/>
<g class="hand"><path d="M40 47l-1-10" stroke="${skin}" stroke-width="4.500" stroke-linecap="round"/><circle cx="39" cy="35" r="3.600" fill="${skin}"/><path d="M36.500 33l-1-3M39 32v-3.500M41.500 33l1-3" stroke="${skin}" stroke-width="1.900" stroke-linecap="round"/></g></svg>`;
}

function avatarElement(person, shift, onTap) {
  const element = document.createElement('div');
  element.className = 'person';
  element.setAttribute('role', 'button');
  element.setAttribute('aria-label', `${person.name}'s 360°`);
  // Everyone moves in their own time.
  element.style.setProperty('--wait', `${-(hash(person.id) % 6000)}ms`);
  element.innerHTML = '<div class="pop"><div class="float"><div class="face"></div><div class="tip"></div></div><div class="who"></div></div>';
  element.firstChild.style.left = `${shift}px`;
  const face = element.querySelector('.face');
  face.innerHTML = drawnFace(person.id);
  element.querySelector('.who').textContent = person.name;
  if (person.avatar) {
    const photo = new Image();
    photo.alt = '';
    photo.referrerPolicy = 'no-referrer';
    photo.onload = () => face.replaceChildren(photo);
    photo.src = person.avatar;
  }
  element.addEventListener('click', (event) => {
    event.stopPropagation(); // not also a tap on the map
    onTap(person);
  });
  return element;
}

/**
 * Shows people at street level. Only places on screen that are not in a group get avatars, and a
 * place whose avatars would cover another's, or slide under the title, keeps its dot. Only the face
 * shows; a tap adds the names. MapLibre keeps them in place on the map.
 */
export function avatarLayer(map, { source, dots, names, top, onTap }) {
  let places = new Map();
  const shown = new Map(); // place id -> { key, markers }
  let hidden = '';
  let named = null; // place id of the person tapped last

  const name = (id, element) => {
    named = id;
    for (const { markers } of shown.values()) {
      for (const marker of markers) marker.getElement().classList.toggle('named', marker.getElement() === element);
    }
    update();
  };

  const leave = (id) => {
    for (const marker of shown.get(id).markers) {
      marker.getElement().classList.add('leaving');
      setTimeout(() => marker.remove(), LEAVE_MS);
    }
    shown.delete(id);
  };

  const enter = (place, people, key) => {
    const markers = people.map((person, i) => {
      const element = avatarElement(person, (i - (people.length - 1) / 2) * WIDTH, () => {
        name(place.id, element);
        onTap(person);
      });
      return new Marker({ element }).setLngLat([place.lon, place.lat]).addTo(map);
    });
    shown.set(place.id, { key, markers });
  };

  const update = () => {
    const wanted = new Map();
    if (map.getZoom() >= PEOPLE_FROM && map.getLayer(dots)) {
      const onScreen = new Set(map.queryRenderedFeatures({ layers: [dots] }).map((f) => f.properties.id));
      const boxes = [];
      // Those already there first, so avatars do not swap places while the map moves.
      const order = [...onScreen].sort((a, b) => shown.has(b) - shown.has(a));
      for (const id of order) {
        const place = places.get(id);
        if (!place?.exact || !place.people.length || wanted.size >= MAX_PLACES) continue;
        const { x, y } = map.project([place.lon, place.lat]);
        if (y - ABOVE < top() + CREDIT) continue;
        for (let n = Math.min(PEOPLE_PER_PLACE, place.people.length); n > 0; n--) {
          const box = [x - (n * WIDTH) / 2, y - ABOVE, x + (n * WIDTH) / 2, y + BELOW];
          if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
          boxes.push(box);
          wanted.set(id, place.people.slice(0, n));
          break;
        }
      }
    }
    for (const id of [...shown.keys()]) if (!wanted.has(id)) leave(id);
    for (const [id, people] of wanted) {
      const key = JSON.stringify(people);
      if (shown.get(id)?.key === key) continue;
      if (shown.has(id)) leave(id);
      enter(places.get(id), people, key);
    }
    if (!wanted.has(named)) named = null;
    // An avatar stands in for its place's dot and name.
    const list = JSON.stringify([...wanted.keys()].sort());
    if (`${list}${named}` === hidden || !map.getLayer(dots)) return;
    hidden = `${list}${named}`;
    const nameless = JSON.parse(list).filter((id) => id !== named);
    map.setFilter(names, ['all', ['!', ['has', 'point_count']], ['!', ['in', ['get', 'id'], ['literal', nameless]]]]);
    const opacity = ['case', ['in', ['coalesce', ['get', 'id'], ''], ['literal', JSON.parse(list)]], 0, 1];
    map.setPaintProperty(dots, 'circle-opacity', opacity);
    map.setPaintProperty(dots, 'circle-stroke-opacity', opacity);
    map.setPaintProperty(`${dots}-counts`, 'text-opacity', opacity);
  };

  let waiting = 0;
  const soon = () => {
    waiting ||= setTimeout(() => {
      waiting = 0;
      update();
    }, 120);
  };
  map.on('move', soon);
  map.on('idle', soon);
  map.on('click', () => name(null, null)); // a tap beside the avatars
  map.on('sourcedata', (event) => event.sourceId === source && soon());

  return {
    setPlaces: (list) => {
      places = new Map(list.map((place) => [place.id, place]));
      soon();
    },
  };
}
