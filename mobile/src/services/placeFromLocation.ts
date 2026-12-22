import { Location, RequestPermissionsAccuracyOption } from 'expo-location/next';

// "Use my location" on the publish sheet. Asks for the approximate location only (about 3 km, no
// GPS), turns it into a city name on the phone, and keeps nothing: only the name the user sees in
// the Place box is ever posted, never the coordinates. Photo GPS stays removed.

export class PlaceLookupError extends Error {}

export async function placeFromLocation(): Promise<string> {
  const permission = await Location.requestForegroundPermissions({
    accuracy: RequestPermissionsAccuracyOption.REDUCED,
  });
  if (!permission.granted) {
    throw new PlaceLookupError('Location is off for Boring360. You can type the place instead.');
  }
  const position = await Location.getPosition({ timeout: 10000 }).catch(() => null);
  if (!position) throw new PlaceLookupError("Couldn't find where you are. Type the place instead.");

  const [address] = await Location.reverseGeocode(position.coordinates).catch(() => []);
  const place = [address?.city, address?.country].filter(Boolean).join(', ');
  if (!place) throw new PlaceLookupError("Couldn't name this place. Type it instead.");
  return place;
}
