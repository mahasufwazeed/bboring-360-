import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { configureNotificationHandler } from './backgroundStitchService';

// One short fact or tip a day at 6:30 pm, turned on and off in Settings > Notifications.
// A repeating notification would show the same words every day, so the next DAYS_AHEAD days are
// scheduled one by one, each with its own tip, and rescheduled every time the app opens.

const CHANNEL_ID = 'boring360-daily';
const ID_PREFIX = 'daily-tip-';
const DAYS_AHEAD = 14;
const HOUR = 18;
const MINUTE = 30;

const TIPS: { title: string; body: string }[] = [
  { title: 'Where the word comes from', body: 'Painter Robert Barker coined "panorama" around 1790 for his giant 360° paintings. Yours takes a few minutes.' },
  { title: 'Scan tip', body: 'Turn around the phone, not around yourself. Keep the phone in the same spot and your 360° stitches cleaner.' },
  { title: 'Light tip', body: 'Cloudy days are great for 360°s: soft, even light and no harsh shadows on one side.' },
  { title: 'Did you know?', body: 'A full 360° is saved as a picture exactly twice as wide as it is tall. The viewer wraps it into a sphere.' },
  { title: 'Scan tip', body: 'Hold still for each shot. Moving people and cars are the main cause of ghosts in a 360°.' },
  { title: 'Did you know?', body: 'Google Street View began in 2007 with just five US cities. Now anyone can capture a street in 360°.' },
  { title: 'Community', body: 'See what others captured today: open Explore and watch the 360°s turn.' },
  { title: 'Scan tip', body: 'Indoors, stand in the middle of the room. Being too close to a wall makes the stitch harder.' },
  { title: 'Scan tip', body: 'Move your chair and bag a few steps away before you scan, or bits of them can be left on the floor.' },
  { title: 'Did you know?', body: 'Your eyes see about 200° side to side. A 360° shows everything, behind you included.' },
  { title: 'Scan tip', body: "Don't skip the floor and ceiling shots: they close the sphere so there is no hole under your feet." },
  { title: 'Share a place', body: 'A temple, a market, your street: post a 360° and add the place so people can find it.' },
  { title: 'Light tip', body: 'Avoid pointing straight at the sun. Turn so it sits beside you when you start the scan.' },
  { title: 'Did you know?', body: 'Estate agents, hotels and museums use 360°s so people can look around before they visit.' },
  { title: 'Scan tip', body: 'Wipe the camera lens before you start. One fingerprint can blur every shot.' },
  { title: 'Community', body: 'Like and comment on 360°s you enjoy: it helps creators keep sharing places.' },
  { title: 'Scan tip', body: 'Night scans need steady hands. Brace your arms against your body for sharper shots.' },
  { title: 'Did you know?', body: 'A 360° viewer lets you look around by tilting your phone, using the same motion sensors that count your steps.' },
  { title: 'Scan tip', body: 'Keep the same height for every shot. Bending your knees halfway through shifts the view.' },
  { title: 'Memories', body: 'Capture your home or a favourite place in 360° today. In a few years you will be glad you did.' },
  { title: 'Scan tip', body: 'Choose 8K in Settings for the sharpest result, or 4K for quicker sharing.' },
  { title: 'Community', body: 'Search Explore by place or #tag to visit somewhere new in 360°.' },
];

/** The tip for a calendar day: the same day always gets the same tip, and the list cycles. */
function tipFor(date: Date) {
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  return TIPS[day % TIPS.length];
}

async function cancelTips(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(ID_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );
}

/**
 * Schedule (or clear) the next two weeks of tips. Only schedules when the phone already lets the
 * app show notifications: it never asks for that permission by itself. Never throws.
 */
export async function syncDailyTips(enabled: boolean): Promise<void> {
  try {
    await cancelTips();
    if (!enabled) return;
    const { granted } = await Notifications.getPermissionsAsync();
    if (!granted) return;
    configureNotificationHandler();
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Daily tips',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const now = new Date();
    for (let i = 0; i <= DAYS_AHEAD; i++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, HOUR, MINUTE);
      if (at.getTime() <= now.getTime() + 60_000) continue;
      const tip = tipFor(at);
      await Notifications.scheduleNotificationAsync({
        identifier: `${ID_PREFIX}${at.toISOString().slice(0, 10)}`,
        content: { title: tip.title, body: tip.body, data: { kind: 'daily-tip' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL_ID },
      });
    }
  } catch {
    // Notifications are a nice extra: never stop the app over them.
  }
}

/** Turning tips on from Settings may ask for permission. False when the phone still says no. */
export async function enableDailyTips(): Promise<boolean> {
  try {
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
    await syncDailyTips(granted);
    return granted;
  } catch {
    return false;
  }
}
