import { Location, RequestPermissionsAccuracyOption } from 'expo-location/next';

// "Use my location" on the publish sheet, and "near me" on the community map. Asks for the approximate location only (about 3 km, no
// GPS) and keeps nothing. On the publish sheet it becomes a city name on the phone: only the name the user sees in
// the Place box is ever posted, never the coordinates. Photo GPS stays removed.

export class PlaceLookupError extends Error {}

async function findPosition() {
  const permission = await Location.requestForegroundPermissions({
    accuracy: RequestPermissionsAccuracyOption.REDUCED,
  });
  if (!permission.granted) {
    throw new PlaceLookupError('Location is off for Boring360. You can type the place instead.');
  }
  const position = await Location.getPosition({ timeout: 10 /* seconds */ }).catch(() => null);
  if (!position) throw new PlaceLookupError("Couldn't find where you are. Type the place instead.");
  return position;
}

/** Roughly where the phone is, for use on the phone only. `accuracy` is how far off it may be, in metres. */
export async function currentPosition(): Promise<{ lat: number; lon: number; accuracy: number }> {
  const { coordinates, horizontalAccuracy } = await findPosition();
  return { lat: coordinates.latitude, lon: coordinates.longitude, accuracy: horizontalAccuracy ?? 3000 };
}

export async function placeFromLocation(): Promise<string> {
  const position = await findPosition();

  const [address] = await Location.reverseGeocode(position.coordinates).catch(() => []);
  const place = [address?.city, address?.country].filter(Boolean).join(', ');
  if (!place) throw new PlaceLookupError("Couldn't name this place. Type it instead.");
  return place;
}
