import { SHOW_DEV_SETTINGS } from '../config/variant';
import { CITY_LIST } from './cityList';
import type { CommunityPost } from './community';

// Puts community posts on the globe. Posts carry only the place text their author typed
// ("Marina Beach, Chennai"), never coordinates, so a post is shown at its city's centre.

export interface GlobeCity {
  id: string;
  name: string;
  lat: number;
  lon: number;
  posts: CommunityPost[];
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
function normalize(text: string): string {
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

export interface NearbyCity {
  city: GlobeCity;
  km: number;
}

/** The cities with posts closest to a position. */
export function nearestCities(cities: GlobeCity[], me: { lat: number; lon: number }, limit = 4): NearbyCity[] {
  const rad = Math.PI / 180;
  return cities
    .map((city) => {
      const a =
        Math.sin(((city.lat - me.lat) * rad) / 2) ** 2 +
        Math.cos(me.lat * rad) * Math.cos(city.lat * rad) * Math.sin(((city.lon - me.lon) * rad) / 2) ** 2;
      return { city, km: Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(a)))) };
    })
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

/** Posts grouped by city, in feed order. Posts whose place names no known city are left out. */
export function groupByCity(posts: CommunityPost[]): GlobeCity[] {
  const cities = new Map<string, GlobeCity>();
  for (const post of posts) {
    const city = findCity(post.location_name);
    if (!city) continue;
    const known = cities.get(city.id);
    if (known) known.posts.push(post);
    else cities.set(city.id, { ...city, posts: [post] });
  }
  return [...cities.values()];
}

const SAMPLE_CITIES = ['Chennai', 'Dubai', 'Singapore', 'London', 'Tokyo', 'Nairobi', 'New York', 'São Paulo', 'Sydney'];

/** What the globe and the map show. Test builds get sample cities until a post names a real one. */
export function citiesToShow(posts: CommunityPost[], loading: boolean): { cities: GlobeCity[]; isSample: boolean } {
  const cities = groupByCity(posts);
  const isSample = SHOW_DEV_SETTINGS && !loading && cities.length === 0 && posts.length > 0;
  return { cities: isSample ? sampleCities(posts) : cities, isSample };
}

/** Test builds only: the newest posts under sample cities, for trying the globe before posts have places. */
function sampleCities(posts: CommunityPost[]): GlobeCity[] {
  if (posts.length === 0) return [];
  return SAMPLE_CITIES.flatMap((name, i) => {
    const city = findCity(name);
    if (!city) return [];
    const first = i % posts.length;
    return [{ ...city, posts: [...posts.slice(first), ...posts.slice(0, first)].slice(0, 6) }];
  });
}
