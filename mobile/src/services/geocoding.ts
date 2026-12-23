import AsyncStorage from '@react-native-async-storage/async-storage';
import { Location, type Address } from 'expo-location/next';
import { useEffect, useRef, useState } from 'react';
import { distanceKm, findCity, normalize, type LatLon } from './globePlaces';

// Finds real places ("Marina Beach, Chennai") with the phone's own place lookup: Google's on Android,
// Apple's on iPhone. It is free, needs no key and no location permission, and gets only the text.
// It always tries to answer, so a post gets an exact spot only when its text also names a town or
// region that fits the answer. Otherwise it stays at its city.

/** Where a post's place text turned out to be. */
export interface PlacePosition extends LatLon {
  name: string;
  /** The town it is in, for the globe. */
  town: string;
  /** The full address, to show what was found. */
  address: string;
  /** False when only the town was found, not a spot in it. */
  exact: boolean;
}

const NEAR_CITY_KM = 60;
/** A place called only this could be anywhere. */
const VAGUE = new Set(
  'a an the my our in at of near home house villa flat apartment office space room hall kitchen studio shop store mall school college church temple mosque beach park garden lake hill hotel resort restaurant cafe station airport'.split(' ')
);

const words = (text: string) => normalize(text).split(' ').filter(Boolean);
const splitPlace = (text: string) => text.split(/[,;|/()\n]+/).map((part) => part.trim()).filter((part) => normalize(part));

/** The best answer of the phone's place lookup. Throws when it is not available, for example offline. */
async function ask(text: string): Promise<(LatLon & { address: string; first: string; city: string | null; country: string | null }) | null> {
  const [best] = await Location.geocode(text, { locale: 'en' });
  return best ? readAddress(best) : null;
}

function readAddress(found: Address) {
  const { latitude: lat, longitude: lon } = found.coordinates;
  const address = found.formattedAddress ?? [found.name, found.city, found.country].filter(Boolean).join(', ');
  return { lat, lon, address, first: address.split(/,| - /)[0].trim(), city: found.city, country: found.country };
}

/** Where a place text is, or null when that is not certain. Throws when the lookup is not available. */
export async function locateText(text: string): Promise<PlacePosition | null> {
  const parts = splitPlace(text);
  const city = findCity(text);
  // One name alone says too little, unless it holds a known city: "Marina Beach Chennai".
  if (parts.length === 0 || (parts.length === 1 && (!city || normalize(parts[0]) === normalize(city.name)))) return null;
  const found = await ask(text);
  if (!found) return null;

  const near = city !== null && distanceKm(city, found) < NEAR_CITY_KM;
  if (!near) {
    // "London, Ontario" is not our London: with more than one name, the lookup knows better.
    // For a town the app does not know, the address must hold the region that was typed.
    const address = new Set(words(`${found.address} ${found.country ?? ''}`));
    if (parts.length === 1 || (!city && !words(parts[parts.length - 1]).every((word) => address.has(word)))) return null;
  }
  const town = near ? city.name : (found.city ?? found.first);
  const isTown = [town, found.city, city?.name].some((name) => name && normalize(name) === normalize(found.first));
  const vague = words(parts[0]).every((word) => VAGUE.has(word) || (city && findCity(word)?.id === city.id));
  if (vague && !isTown) return null;
  // The address of a temple is often only its street, so a spot keeps the name its author gave it.
  return { lat: found.lat, lon: found.lon, name: isTown ? town : parts[0], town, address: found.address, exact: !isTown };
}

export type PlacePositions = Record<string, PlacePosition | null>;

const CACHE_KEY = 'boring360_place_positions_v1';
const CACHE_MAX = 500;
const ASK_EVERY_MS = 250;

/** Looks up the places of posts, one after another, and remembers the answers on the phone. */
export function usePlacePositions(texts: string[], enabled: boolean): PlacePositions {
  const [known, setKnown] = useState<PlacePositions | null>(null);
  const knownRef = useRef<PlacePositions>({});

  useEffect(() => {
    if (!enabled || known) return;
    let active = true;
    const use = (saved: PlacePositions) => {
      if (!active) return;
      knownRef.current = saved;
      setKnown(saved);
    };
    AsyncStorage.getItem(CACHE_KEY)
      .then((saved) => use(saved ? (JSON.parse(saved) as PlacePositions) : {}))
      .catch(() => use({}));
    return () => {
      active = false;
    };
  }, [enabled, known]);

  const wanted = JSON.stringify([...new Set(texts)]);
  const loaded = known !== null;
  useEffect(() => {
    if (!enabled || !loaded) return;
    let active = true;
    void (async () => {
      for (const text of JSON.parse(wanted) as string[]) {
        if (!active) return;
        if (text in knownRef.current) continue;
        let position: PlacePosition | null;
        try {
          position = await locateText(text);
        } catch {
          return; // offline: posts stay at their city until the globe is opened again
        }
        knownRef.current = Object.fromEntries([...Object.entries(knownRef.current), [text, position] as const].slice(-CACHE_MAX));
        if (active) setKnown(knownRef.current);
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify(knownRef.current)).catch(() => {});
        await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
      }
    })();
    return () => {
      active = false;
    };
  }, [enabled, loaded, wanted]);

  return known ?? NONE;
}
const NONE: PlacePositions = {};

/** Runs `look` on the text being typed, a moment after the typing pauses. */
function useLookup<T>(text: string, enabled: boolean, look: (text: string) => Promise<T>) {
  const typed = text.trim();
  const active = enabled && typed.length >= 3;
  const [answer, setAnswer] = useState<{ typed: string; result: T | null; failed: boolean }>({ typed: '', result: null, failed: false });
  const lookRef = useRef(look);
  lookRef.current = look;

  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      lookRef
        .current(typed)
        .then((result) => current && setAnswer({ typed, result, failed: false }))
        .catch(() => current && setAnswer({ typed, result: null, failed: true }));
    }, 500);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [active, typed]);

  const done = active && answer.typed === typed;
  return { result: done ? answer.result : null, busy: active && !done, failed: done && answer.failed };
}

/** The place found for a search on the map. Its address is shown, so the user can judge the answer. */
export interface FoundPlace extends LatLon {
  name: string;
  address: string;
}

export function usePlaceSearch(text: string, enabled: boolean) {
  return useLookup<FoundPlace | null>(text, enabled, async (typed) => {
    const found = await ask(typed);
    if (!found) return null;
    const { lat, lon, address, first } = found;
    // Prefer the proper name, "T. Nagar" for "t nag", when the address starts with what was typed.
    const same = normalize(first).startsWith(words(splitPlace(typed)[0] ?? typed)[0] ?? '');
    return { lat, lon, address, name: same ? first : typed };
  });
}

/** What the map will make of the place typed for a new post. */
export type PlaceCheck =
  | { kind: 'spot'; address: string }
  | { kind: 'town'; town: string }
  /** No town in the text. `better` is the same place with its town, when the lookup knows one. */
  | { kind: 'unknown'; better: string | null; address: string | null };

export function usePlaceCheck(text: string, enabled: boolean) {
  return useLookup<PlaceCheck>(text, enabled, async (typed) => {
    const position = await locateText(typed);
    if (position?.exact) return { kind: 'spot', address: position.address };
    const town = position?.town ?? findCity(typed)?.name;
    if (town) return { kind: 'town', town };
    const name = splitPlace(typed)[0] ?? typed;
    const found = words(name).every((word) => VAGUE.has(word)) ? null : await ask(typed);
    const better = found?.city ? [name, found.city, found.country].filter(Boolean).join(', ') : null;
    return { kind: 'unknown', better, address: better ? found!.address : null };
  });
}
