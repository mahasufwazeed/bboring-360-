import { SHOW_DEV_SETTINGS } from '../config/variant';
import { CITY_LIST } from './cityList';
import type { CommunityPost } from './community';
import type { PlacePositions } from './geocoding';

// Puts community posts on the globe and the map. Posts carry only the place text their author typed
// ("Marina Beach, Chennai"), never coordinates. The globe shows them by city. The map shows them at
// the spot itself when geocoding.ts is sure of it, and otherwise at the city's centre.

export interface LatLon {
  lat: number;
  lon: number;
}

export interface GlobeCity extends LatLon {
  id: string;
  name: string;
  posts: CommunityPost[];
  /** On the map: the town around the spot, or null for posts that name only a town. */
  town?: string | null;
}

type Place = [name: string, lat: number, lon: number];

/** Places missing from the city list, or listed there under an older name. */
const EXTRA_PLACES: Place[] = [
  ['Mahabalipuram', 12.62, 80.19],
  ['Ooty', 11.41, 76.7],
  ['Kodaikanal', 10.24, 77.49],
  ['Rameswaram', 9.29, 79.31],
  ['Thanjavur', 10.79, 79.14],
  ['Hampi', 15.34, 76.46],
  ['Goa', 15.49, 73.83],
  ['Leh', 34.16, 77.58],
  ['Rishikesh', 30.09, 78.27],
  ['Darjeeling', 27.04, 88.26],
  ['Gangtok', 27.33, 88.61],
  ['Kochi', 9.97, 76.28],
  ['Mysuru', 12.3, 76.64],
  ['Mangaluru', 12.92, 74.86],
  ['Gurugram', 28.46, 77.03],
  ['Prayagraj', 25.44, 81.84],
  ['New York', 40.71, -74.01],
  ['Washington DC', 38.9, -77.04],
  ['Venice', 45.44, 12.33],
  ['Geneva', 46.2, 6.15],
];

/** Other names people type -> the name in the lists above. */
const ALIASES: Record<string, string> = {
  bangalore: 'bengaluru',
  bombay: 'mumbai',
  madras: 'chennai',
  calcutta: 'kolkata',
  cochin: 'kochi',
  trivandrum: 'thiruvananthapuram',
  trichy: 'tiruchirappalli',
  tiruchi: 'tiruchirappalli',
  pondicherry: 'puducherry',
  pondy: 'puducherry',
  mysore: 'mysuru',
  mangalore: 'mangaluru',
  gurgaon: 'gurugram',
  allahabad: 'prayagraj',
  vizag: 'visakhapatnam',
  baroda: 'vadodara',
  benares: 'varanasi',
  tanjore: 'thanjavur',
  mamallapuram: 'mahabalipuram',
  udhagamandalam: 'ooty',
  simla: 'shimla',
  panjim: 'panaji',
  'new york city': 'new york',
  nyc: 'new york',
  'washington d c': 'washington dc',
  washington: 'washington dc',
};

/** "São Paulo " -> "sao paulo" */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

let index: Map<string, Place> | null = null;

/** Every known city by its normalized name, in the order of the city list. */
function cityIndex(): Map<string, Place> {
  if (!index) {
    index = new Map();
    // The first of a shared name wins; see the order of the city list.
    for (const place of [...EXTRA_PLACES, ...CITY_LIST]) {
      const key = normalize(place[0]);
      if (!index.has(key)) index.set(key, place);
    }
  }
  return index;
}

function lookUp(name: string): Place | undefined {
  return cityIndex().get(ALIASES[name] ?? name);
}

export interface NamedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

const toPlace = ([name, lat, lon]: Place): NamedPlace => ({ id: `${lat},${lon}`, name, lat, lon });

/** Cities whose name starts with what was typed (older names too), then those that contain it as a word. */
export function searchCities(text: string, limit = 5): NamedPlace[] {
  const typed = normalize(text);
  if (typed.length < 2) return [];
  const starts: Place[] = [];
  const inside: Place[] = [];
  for (const [alias, name] of Object.entries(ALIASES)) {
    const place = alias.startsWith(typed) ? cityIndex().get(name) : undefined;
    if (place) starts.push(place);
  }
  for (const [name, place] of cityIndex()) {
    if (name.startsWith(typed)) starts.push(place);
    else if (name.includes(` ${typed}`)) inside.push(place);
  }
  const places = new Map([...starts, ...inside].map((place) => [toPlace(place).id, toPlace(place)]));
  return [...places.values()].slice(0, limit);
}

export function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lon - b.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface NearbyCity {
  city: GlobeCity;
  km: number;
}

/** The places with posts closest to a position. */
export function nearestCities(cities: GlobeCity[], me: LatLon, limit = 4): NearbyCity[] {
  return cities
    .map((city) => ({ city, km: distanceKm(city, me) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

/**
 * The city named in a place text, or null. Later parts are tried first, because people write
 * "spot, city, country". Within a part the city may follow other words: "Marina Beach Chennai".
 */
export function findCity(text: string | null | undefined): Omit<GlobeCity, 'posts'> | null {
  const parts = (text ?? '').split(/[,;|/()\n]+/).map(normalize).filter(Boolean);
  const words = parts.map((part) => part.split(' '));
  for (const wholePart of [true, false]) {
    for (const part of [...words].reverse()) {
      const starts = wholePart ? [0] : part.map((_, i) => i).slice(1);
      for (const start of starts) {
        const place = lookUp(part.slice(start).join(' '));
        if (place) return { id: `${place[1]},${place[2]}`, name: place[0], lat: place[1], lon: place[2] };
      }
    }
  }
  return null;
}

type PlacedPost = { post: CommunityPost; text: string };

function addTo(groups: Map<string, GlobeCity>, group: Omit<GlobeCity, 'posts'>, post: CommunityPost) {
  const known = groups.get(group.id);
  if (!known) groups.set(group.id, { ...group, posts: [post] });
  else if (!known.posts.includes(post)) known.posts.push(post);
}

/** Posts in feed order, by city for the globe and by spot for the map. Posts that name no known place are left out. */
export function groupPosts(placed: PlacedPost[], positions: PlacePositions): { cities: GlobeCity[]; places: GlobeCity[] } {
  const cities = new Map<string, GlobeCity>();
  const places = new Map<string, GlobeCity>();
  for (const { post, text } of placed) {
    const position = positions[text] ?? null;
    let city = findCity(text);
    // "London, Ontario": the full address knows better than the city's name alone.
    if (position && (!city || distanceKm(city, position) > 100)) {
      city = { id: `town:${position.town}:${Math.round(position.lat)},${Math.round(position.lon)}`, name: position.town, lat: position.lat, lon: position.lon };
    }
    if (!city) continue;
    addTo(cities, city, post);
    if (position?.exact) {
      const { lat, lon, name, town } = position;
      addTo(places, { id: `spot:${lat.toFixed(4)},${lon.toFixed(4)}`, name, lat, lon, town }, post);
    } else {
      addTo(places, { ...city, id: `area:${city.id}`, town: null }, post);
    }
  }
  return { cities: [...cities.values()], places: [...places.values()] };
}

/** Test builds only: the newest posts under these places, for trying the globe before posts have places. */
const SAMPLE_PLACES = [
  'Marina Beach, Chennai',
  'Kapaleeshwarar Temple, Chennai',
  'Chennai',
  'Gateway of India, Mumbai',
  'Charminar, Hyderabad',
  'Burj Khalifa, Dubai',
  'Tower Bridge, London',
  'Tokyo Tower, Tokyo',
  'Sydney Opera House, Sydney',
  'Singapore',
  'Nairobi',
  'New York',
  'São Paulo',
];

/** The posts with the place text to show them at. Test builds use sample places until a post names a real one. */
export function placePosts(posts: CommunityPost[], loading: boolean): { placed: PlacedPost[]; isSample: boolean } {
  const placed = posts.flatMap((post) => (post.location_name?.trim() ? [{ post, text: post.location_name.trim() }] : []));
  const isSample = SHOW_DEV_SETTINGS && !loading && posts.length > 0 && !placed.some(({ text }) => findCity(text));
  if (!isSample) return { placed, isSample };
  return { placed: SAMPLE_PLACES.map((text, i) => ({ post: posts[i % posts.length], text })), isSample };
}
