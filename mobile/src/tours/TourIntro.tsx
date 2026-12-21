import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Easing, Image, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PillButton } from '../components/ui';
import { colors as c } from '../theme';

/*
 * First-time intro to virtual tours, built like the "How to scan" guide: the same
 * 3D character clip, header and progress bars. Each instruction of the user manual
 * (TourManual.tsx) is one numbered step that names the screen and the exact button.
 * The boy explains it in his speech bubble while his phone's screen, shown large
 * beside him, plays it out: a finger taps the button and the result pops up.
 */

const CLIP = require('../../assets/video/scan-guide.mp4');
const CLIP_POSTER = require('../../assets/video/scan-guide-poster.jpg');
const CLIP_ASPECT = 960 / 1168;
const CLIP_BACKGROUND = '#06402C';
// Overlays are laid out on a 300 × 365 board that matches the clip, then scaled.
const BOARD_W = 300;
const BOARD_H = 365;
/** The clip moves left by this much (board units) to make room for his phone's screen. */
const SHIFT = -44;
/** His phone in the standing pose, after the shift (measured from the clip). */
const PHONE = { x: 164 + SHIFT, y: 176 };
/** The middle of his head, for the tail of his speech bubble. */
const HEAD_X = 150 + SHIFT;
/** His phone's screen, enlarged beside him. */
const SCREEN = { x: 164, y: 56, w: 134, h: 236 };
const BEZEL = 2;
const PAD = 6;
/** Width of the screen's content. */
const CW = SCREEN.w - BEZEL * 2 - PAD * 2;
/** How long one instruction plays, in ms. */
const SUB_MS = 5200;

const NATIVE = Platform.OS !== 'web';
const LIME = c.accent;
const CREAM = '#F1F3DC';
const INK = '#123222';
const SKY = '#8FDCCB';
const HILL = '#4FA83A';
const SUN = '#F2E56B';
const WALL = '#ECE5CC';
const FLOOR = '#B98B5B';
const DOOR = '#2E6B45';

// Clip parts (seconds): standing and facing us, and turning on the spot.
interface Part { from: number; to: number; loopFrom?: number }
const STAND: Part = { from: 0, to: 2.85 };
const TURN: Part = { from: 5.75, to: 11.43, loopFrom: 6.73 };

// Moments within one instruction (0 → 1).
const T_REACH = 0.36; // the finger reaches the button
const T_PRESS = 0.42; // and presses it
const T_RESULT = 0.52; // what it makes pops up

// ---------------------------------------------------------------- motion helpers

/** Moves the clip to a time, in seconds. */
function seek(player: VideoPlayer, seconds: number) {
  player.currentTime = seconds;
}

const clamp = 'clamp' as const;
const map = (v: Animated.Value, inputRange: number[], outputRange: number[]) =>
  v.interpolate({ inputRange, outputRange, extrapolate: clamp });

/** Pops in at `a`. */
const popIn = (u: Animated.Value, a: number) => ({
  opacity: map(u, [a, a + 0.05], [0, 1]),
  transform: [{ scale: map(u, [a, a + 0.06, a + 0.11], [0.6, 1.08, 1]) }],
});

/** Rises into place at `a`. */
const riseIn = (u: Animated.Value, a: number) => ({
  opacity: map(u, [a, a + 0.06], [0, 1]),
  transform: [{ translateY: map(u, [a, a + 0.08], [6, 0]) }],
});

function At({ x, y, children, style }: { x: number; y: number; children: React.ReactNode; style?: object }) {
  return <Animated.View style={[{ position: 'absolute', left: x, top: y }, style]}>{children}</Animated.View>;
}

// ---------------------------------------------------------------- what his phone's screen shows

type Icon = React.ComponentProps<typeof Ionicons>['name'];
/** A hotspot marker on a panorama, at a fraction of its width and height. */
interface Mark { x: number; y: number; icon: Icon; late?: boolean }
/** A room pin on a floor plan, at a fraction of its width and height. */
interface Pin { x: number; y: number; late?: boolean }
/** One element of the screen. `late` ones pop up as the result of the tap. */
type Item = { late?: boolean } & (
  | { k: 'label'; text: string }
  | { k: 'text'; text: string }
  | { k: 'row'; text: string; icon?: Icon; thumb?: boolean; note?: string; warn?: boolean; on?: boolean }
  | { k: 'btn'; text: string; icon?: Icon; main?: boolean }
  | { k: 'field'; label: string; value: string; type?: boolean }
  | { k: 'chips'; items: string[]; on?: number }
  | { k: 'pano'; h?: number; door?: boolean; stairs?: boolean; marks?: Mark[] }
  | { k: 'plan'; pins: Pin[] }
  | { k: 'cam' }
  | { k: 'share'; items: { icon: Icon; label: string }[] }
  | { k: 'done'; text: string }
);
/** Where the finger taps: item `i`, its part `p`, or a point (`x`, `y`) on a picture; `drag` drags it sideways. */
interface Tap { i: number; p?: number; x?: number; y?: number; drag?: number }
interface Screen { title: string; items: Item[]; tap?: Tap; /** Same id as the last step: no slide-in. */ id?: string }
interface Sub { text: string; say: string; screen: Screen }
interface Topic { title: string; part: Part; subs: Sub[] }

const label = (text: string, late?: boolean): Item => ({ k: 'label', text, late });
const text = (t: string, late?: boolean): Item => ({ k: 'text', text: t, late });
const row = (t: string, icon: Icon | 'thumb', extra?: { note?: string; warn?: boolean; on?: boolean; late?: boolean }): Item =>
  icon === 'thumb' ? { k: 'row', text: t, thumb: true, ...extra } : { k: 'row', text: t, icon, ...extra };
const btn = (t: string, extra?: { icon?: Icon; main?: boolean; late?: boolean }): Item => ({ k: 'btn', text: t, ...extra });
const field = (lbl: string, value: string, extra?: { type?: boolean; late?: boolean }): Item => ({ k: 'field', label: lbl, value, ...extra });
const chips = (items: string[], on?: number, late?: boolean): Item => ({ k: 'chips', items, on, late });
const pano = (extra?: { h?: number; door?: boolean; stairs?: boolean; marks?: Mark[]; late?: boolean }): Item => ({ k: 'pano', ...extra });
const plan = (pins: Pin[], late?: boolean): Item => ({ k: 'plan', pins, late });
const done = (t: string): Item => ({ k: 'done', text: t, late: true });
const cam: Item = { k: 'cam' };

const GF = 'Ground Floor';
const FF = 'First Floor';
const VILLA = 'Sky Garden Villa';
const LIVING: Icon = 'tv-outline';
const DINING: Icon = 'restaurant-outline';
const LANDING: Icon = 'footsteps-outline';
const BED: Icon = 'bed-outline';
/** The tabs inside a property. */
const SECTIONS = ['Rooms', 'Connect', 'Publish'];
/** Arrow options, under More. */
const ARROW = ['Door', 'Stairs', 'Note'];
const DOOR_AT = { x: 0.51, y: 0.55 };
const STAIRS_AT = { x: 0.8, y: 0.56 };
/** Floor plan pins: Living Room's starts top right and is dragged left; Dining Room's is moved by tapping. */
const LIVING_FROM = { x: 0.66, y: 0.3 };
const LIVING_PIN = { x: 0.27, y: 0.3 };
const DINING_FROM = { x: 0.3, y: 0.8 };
const DINING_PIN = { x: 0.75, y: 0.32 };
const needs = { note: 'Needs capture', warn: true };

// One topic per manual page (TourManual.tsx `topics`), one step per instruction.
// Every button and heading named here is the real one in ToursModal, PropertyList,
// TourPanels, LinkEditor, PlanEditor and TourViewer.
const TOPICS: Topic[] = [
  {
    title: 'Plan your first tour', part: STAND, subs: [
      {
        text: 'Decide which rooms guests should visit.',
        say: 'Hi! First I decide which rooms guests will walk through.',
        screen: { title: 'Your plan', items: [label('Rooms to show'), row('Living Room', LIVING, { late: true }), row('Dining Room', DINING, { late: true }), row('Landing', LANDING, { late: true }), row('Bedroom', BED, { late: true })] },
      },
      {
        text: 'Plan one full 360° panorama for each room.',
        say: 'Each room gets one full 360° photo. Four rooms, four scans.',
        screen: { title: 'Your plan', items: [label('Rooms to show'), row('Living Room', LIVING, { note: '360°' }), row('Dining Room', DINING, { note: '360°' }), row('Landing', LANDING, { note: '360°' }), row('Bedroom', BED, { note: '360°' }), done('4 rooms, 4 scans')] },
      },
      {
        text: 'For a practice tour, put Living Room and Dining Room on Ground Floor.',
        say: 'For practice, Living Room and Dining Room go downstairs.',
        screen: { title: 'Your plan', items: [label(GF), row('Living Room', LIVING, { late: true }), row('Dining Room', DINING, { late: true })] },
      },
      {
        text: 'Put Landing and Bedroom on First Floor.',
        say: 'Landing and Bedroom go upstairs, on First Floor.',
        screen: { title: 'Your plan', items: [label(GF), row('Living Room', LIVING), row('Dining Room', DINING), label(FF, true), row('Landing', LANDING, { late: true }), row('Bedroom', BED, { late: true })] },
      },
      {
        text: 'Choose an inviting room for guests to start in, such as Living Room.',
        say: 'Guests start in the Living Room. It’s the most welcoming.',
        screen: { title: 'Your plan', tap: { i: 1 }, items: [label(GF), row('Living Room', LIVING), row('Dining Room', DINING), label(FF), row('Landing', LANDING), row('Bedroom', BED), done('Start: Living Room')] },
      },
      {
        text: 'Plan a way back through every doorway and staircase.',
        say: 'Every door and every stair needs a way back, too.',
        screen: { title: 'Your plan', items: [label('Routes, both ways'), row('Living ↔ Dining', 'swap-horizontal', { late: true }), row('Living ↕ Landing', 'swap-vertical', { late: true }), row('Landing ↔ Bedroom', 'swap-horizontal', { late: true })] },
      },
    ],
  },
  {
    title: 'Create a property', part: STAND, subs: [
      {
        text: 'On Home, tap Virtual tours. You can also open it from the Library.',
        say: 'I open Virtual tours from the Home screen.',
        screen: { title: 'Home', tap: { i: 2 }, items: [btn('New capture', { main: true }), btn('Explore'), btn('Virtual tours', { main: true })] },
      },
      {
        text: 'On Virtual tours, under Your properties, tap Create property.',
        say: 'Under Your properties, I tap Create property.',
        screen: { title: 'Virtual tours', tap: { i: 2 }, items: [label('Your properties'), text('Build your first tour'), btn('Create property', { main: true, icon: 'add' }), row('Virtual tour user manual', 'book-outline'), row('How virtual tours work', 'play-circle-outline')] },
      },
      {
        text: 'Tap Property name and type a name you will recognise, such as Sky Garden Villa.',
        say: 'I type a name I’ll recognise: Sky Garden Villa.',
        screen: { title: 'New property', tap: { i: 0 }, items: [field('Property name', VILLA, { type: true }), label('Property type'), chips(['Villa', 'Hotel', 'Resort']), text('We’ll add the ground floor.'), btn('Create tour', { main: true })] },
      },
      {
        text: 'Under Property type, tap Villa.',
        say: 'It’s a villa, so I tap Villa.',
        screen: { title: 'New property', tap: { i: 2, p: 0 }, items: [field('Property name', VILLA), label('Property type'), chips(['Villa', 'Hotel', 'Resort']), text('We’ll add the ground floor.'), btn('Create tour', { main: true })] },
      },
      {
        text: 'Tap Create tour.',
        say: 'Name and type are done, so I tap Create tour.',
        screen: { title: 'New property', tap: { i: 4 }, items: [field('Property name', VILLA), label('Property type'), chips(['Villa', 'Hotel', 'Resort'], 0), text('We’ll add the ground floor.'), btn('Create tour', { main: true })] },
      },
      {
        text: 'Your property opens on the Rooms tab. Ground Floor is already added.',
        say: 'My property is ready, and Ground Floor is already there!',
        screen: { title: VILLA, items: [text('Villa · 1 floor · 0/0 captured'), chips(SECTIONS, 0), chips([GF], 0, true), btn('Add room', { main: true, icon: 'add', late: true }), done('Ground Floor added for you')] },
      },
    ],
  },
  {
    title: 'Add floors and rooms', part: STAND, subs: [
      {
        text: 'In Rooms, tap the Ground Floor tab.',
        say: 'I start downstairs, so I tap Ground Floor.',
        screen: { title: VILLA, tap: { i: 1, p: 0 }, items: [chips(SECTIONS, 0), chips([GF]), text('Add your first room'), btn('Add room', { main: true, icon: 'add' })] },
      },
      {
        text: 'Tap Add room.',
        say: 'Now I tap Add room to put a room on this floor.',
        screen: { title: VILLA, tap: { i: 2 }, items: [chips(SECTIONS, 0), chips([GF], 0), btn('Add room', { main: true, icon: 'add' }), field('Room name', '', { late: true })] },
      },
      {
        text: 'In Room name, type Living Room, then tap Save.',
        say: 'I type Living Room and tap Save.',
        screen: { title: VILLA, tap: { i: 2 }, items: [chips([GF], 0), field('Room name', 'Living Room', { type: true }), btn('Save', { main: true }), row('Living Room', 'camera-outline', { ...needs, late: true })] },
      },
      {
        text: 'Tap Add room to Ground Floor, type Dining Room and tap Save.',
        say: 'Same again for the Dining Room.',
        screen: { title: VILLA, tap: { i: 3 }, items: [chips([GF], 0), row('Living Room', 'camera-outline', needs), field('Room name', 'Dining Room', { type: true }), btn('Save', { main: true }), row('Dining Room', 'camera-outline', { ...needs, late: true })] },
      },
      {
        text: 'At the bottom of Rooms, tap Add floor.',
        say: 'Time for upstairs: I tap Add floor.',
        screen: { title: VILLA, tap: { i: 4 }, items: [chips([GF], 0), row('Living Room', 'camera-outline', needs), row('Dining Room', 'camera-outline', needs), btn('Add room to Ground Floor', { icon: 'add' }), btn('Add floor', { icon: 'add' }), field('Floor name', FF, { late: true }), btn('Save', { main: true, late: true })] },
      },
      {
        text: 'Floor name already says First Floor. Tap Save.',
        say: 'It’s already called First Floor, so I tap Save.',
        screen: { title: VILLA, tap: { i: 2 }, items: [btn('Add floor', { icon: 'add' }), field('Floor name', FF), btn('Save', { main: true }), chips([GF, FF], 1, true), done('First Floor added')] },
      },
      {
        text: 'On the First Floor tab, tap Add room for Landing, then again for Bedroom.',
        say: 'On First Floor I add Landing and Bedroom.',
        screen: { title: VILLA, tap: { i: 1 }, items: [chips([GF, FF], 1), btn('Add room', { main: true, icon: 'add' }), row('Landing', 'camera-outline', { ...needs, late: true }), row('Bedroom', 'camera-outline', { ...needs, late: true })] },
      },
      {
        text: 'Room on the wrong floor? Tap the room, then tap the right floor under Move room to floor.',
        say: 'Wrong floor? I fix it under Move room to floor.',
        screen: { title: VILLA, tap: { i: 2, p: 0 }, items: [row('Bedroom', BED, { on: true, note: GF }), label('Move room to floor'), chips([FF]), done('Bedroom moved to First Floor')] },
      },
    ],
  },
  {
    title: 'Capture a full panorama', part: TURN, subs: [
      {
        text: 'Before you start, put away private items and check for mirrors and glare.',
        say: 'First I tidy away private things and check for mirrors.',
        screen: { title: 'Before you scan', items: [pano({ h: 70 }), row('Private items put away', 'eye-off-outline', { late: true }), row('Mirrors and glare checked', 'sunny-outline', { late: true })] },
      },
      {
        text: 'In Rooms, tap Living Room to open its panel.',
        say: 'Then I tap Living Room in the room list.',
        screen: { title: VILLA, tap: { i: 1 }, items: [chips([GF], 0), row('Living Room', 'camera-outline', needs), row('Dining Room', 'camera-outline', needs)] },
      },
      {
        text: 'In the room panel, tap Capture room.',
        say: 'In the room panel I tap Capture room.',
        screen: { title: VILLA, tap: { i: 2 }, items: [row('Living Room', 'camera-outline', { ...needs, on: true }), text('Capture or select a saved 360°'), btn('Capture room', { main: true, icon: 'camera-outline' }), btn('Choose from Library')] },
      },
      {
        text: 'When the phone asks to use the camera, allow it.',
        say: 'The phone asks about the camera. I allow it.',
        screen: { title: 'Camera access', tap: { i: 1 }, items: [text('Allow Boring360 to take pictures and record video?'), btn('While using the app', { main: true }), btn('Only this time'), btn('Don’t allow')] },
      },
      {
        text: 'Keep the phone over one spot and turn slowly on the spot, as the posture guide shows.',
        say: 'I keep the phone over one spot and turn slowly, feet and all.',
        screen: { title: 'Capture', items: [cam] },
      },
      {
        text: 'Line up the green dot with the circle. Stop and wait while Hold still shows.',
        say: 'I line up each green dot and hold still. Click!',
        screen: { title: 'Capture', items: [cam] },
      },
      {
        text: 'Cover the high and low angles too. If asked, tap Create when the sphere is complete.',
        say: 'Up high, down low, all around. Then I tap Create.',
        screen: { title: 'Capture', tap: { i: 1 }, items: [cam, btn('Create', { main: true })] },
      },
      {
        text: 'Wait for stitching to finish before you capture the next room.',
        say: 'I wait for stitching before I start the next room.',
        screen: { title: VILLA, items: [row('Living Room', 'sync-outline', { on: true, note: 'Capture pending' }), pano({ h: 70, late: true }), done('Full 360° attached')] },
      },
    ],
  },
  {
    title: 'Attach a saved scan', part: STAND, subs: [
      {
        text: 'In Rooms, tap a room marked Needs capture or Scan missing.',
        say: 'This room has no scan yet, so I tap it.',
        screen: { title: VILLA, tap: { i: 2 }, items: [chips([GF], 0), row('Living Room', 'thumb', { note: 'Captured' }), row('Dining Room', 'camera-outline', needs)] },
      },
      {
        text: 'In the room panel, tap Choose from Library.',
        say: 'I scanned it before, so I tap Choose from Library.',
        screen: { title: VILLA, tap: { i: 3 }, items: [row('Dining Room', 'camera-outline', { ...needs, on: true }), text('Capture or select a saved 360°'), btn('Capture room', { main: true }), btn('Choose from Library')] },
      },
      {
        text: 'In the list that opens, tap the full 360° scan that matches the room.',
        say: 'I pick the full 360° that matches the Dining Room.',
        screen: { title: VILLA, tap: { i: 2 }, items: [btn('Choose from Library'), row('Living room scan', 'thumb', { note: 'Full 360°' }), row('Dining room scan', 'thumb', { note: 'Full 360°' }), row('Bedroom scan', 'thumb', { note: 'Full 360°' })] },
      },
      {
        text: 'Check that the room panel now says Full 360° attached.',
        say: 'There it is: Full 360° attached!',
        screen: { title: VILLA, items: [row('Dining Room', 'thumb', { on: true, note: 'Captured' }), pano({ h: 70, late: true }), done('Full 360° attached')] },
      },
      {
        text: 'If the list says No full 360° scans, capture and stitch the room first. Partial scans can’t be used.',
        say: 'Only full spheres are listed. Partial scans can’t be used.',
        screen: { title: VILLA, tap: { i: 0 }, items: [btn('Choose from Library'), text('No full 360° scans. Capture and stitch a room first.', true)] },
      },
      {
        text: 'Repeat for each room, then check the count under the property name, such as 4/4 captured.',
        say: 'Then the other rooms, until every room is captured.',
        screen: { title: VILLA, items: [text('Villa · 2 floors · 4/4 captured'), row('Living Room', 'thumb'), row('Dining Room', 'thumb'), row('Landing', 'thumb'), row('Bedroom', 'thumb'), done('4/4 captured')] },
      },
    ],
  },
  {
    title: 'Link two rooms', part: STAND, subs: [
      {
        text: 'In Rooms, tap Living Room, then tap Add navigation.',
        say: 'In Living Room, I tap Add navigation.',
        screen: { title: VILLA, tap: { i: 2 }, items: [row('Living Room', 'thumb', { on: true, note: 'Captured' }), text('Full 360° attached'), btn('Add navigation', { main: true }), btn('Set as start')] },
      },
      {
        text: 'Drag the picture until the doorway to Dining Room is in view.',
        say: 'I drag the view round until I face the doorway.',
        screen: { title: 'Add navigation', tap: { i: 1, x: 0.78, y: 0.5, drag: -46 }, items: [text('Living Room · Ground Floor'), pano({ h: 96, door: true }), text('Tap a doorway to add an arrow.')] },
      },
      {
        text: 'Tap the doorway in the picture.',
        say: 'Then I tap right on the doorway.',
        screen: { title: 'Add navigation', tap: { i: 1, ...DOOR_AT }, items: [text('Living Room · Ground Floor'), pano({ h: 96, door: true, marks: [{ ...DOOR_AT, icon: 'arrow-up', late: true }] }), label('Where does it go?', true)] },
      },
      {
        text: 'Under Where does it go?, tap Dining Room.',
        say: 'This door leads to the Dining Room.',
        screen: { title: 'Add navigation', tap: { i: 2 }, items: [pano({ h: 64, door: true, marks: [{ ...DOOR_AT, icon: 'arrow-up' }] }), label('Where does it go?'), row('Dining Room', 'home-outline', { note: GF }), row('Landing', 'layers-outline', { note: FF })] },
      },
      {
        text: 'The room’s name becomes the arrow’s label. Tap Save arrow.',
        say: 'The label says Dining Room, so I tap Save arrow.',
        screen: { title: 'Add navigation', tap: { i: 2 }, items: [label('Where does it go?'), row('Dining Room', 'home-outline', { on: true, note: GF }), btn('Save arrow', { main: true, icon: 'checkmark' }), done('Arrow saved')] },
      },
      {
        text: 'To change an arrow later, tap it, then tap More to rename, move or delete it.',
        say: 'Need to change it? I tap the arrow, then More.',
        screen: { title: 'Add navigation', tap: { i: 1 }, items: [label('Where does it go?'), btn('More'), label('Arrow options', true), field('Arrow label', 'Dining Room', { late: true }), chips(['Move', 'Delete'], undefined, true)] },
      },
      {
        text: 'Open Dining Room’s Add navigation and tap its doorway to Living Room.',
        say: 'Each arrow works one way, so I add one back.',
        screen: { title: 'Add navigation', id: 'dining', tap: { i: 1, ...DOOR_AT }, items: [text('Dining Room · Ground Floor'), pano({ h: 96, door: true, marks: [{ ...DOOR_AT, icon: 'arrow-up', late: true }] }), label('Where does it go?', true)] },
      },
      {
        text: 'Tap Living Room, then tap Save arrow. Now guests can get back.',
        say: 'Back to the Living Room. Save arrow!',
        screen: { title: 'Add navigation', tap: { i: 2 }, items: [label('Where does it go?'), row('Living Room', 'home-outline', { on: true, note: GF }), btn('Save arrow', { main: true, icon: 'checkmark' }), done('Arrow back saved')] },
      },
    ],
  },
  {
    title: 'Add stairs and notes', part: STAND, subs: [
      {
        text: 'In Rooms, tap Living Room, then tap Add navigation.',
        say: 'Back in Living Room, I tap Add navigation.',
        screen: { title: VILLA, tap: { i: 1 }, items: [row('Living Room', 'thumb', { on: true, note: '1 hotspot' }), btn('Add navigation', { main: true }), btn('Set as start')] },
      },
      {
        text: 'Tap the stairs in the picture.',
        say: 'I tap right on the stairs.',
        screen: { title: 'Add navigation', tap: { i: 1, ...STAIRS_AT }, items: [text('Living Room · Ground Floor'), pano({ h: 96, stairs: true, marks: [{ ...STAIRS_AT, icon: 'arrow-up', late: true }] }), label('Where does it go?', true)] },
      },
      {
        text: 'Under Where does it go?, tap Landing on First Floor.',
        say: 'They go up to the Landing on First Floor.',
        screen: { title: 'Add navigation', tap: { i: 3 }, items: [pano({ h: 64, stairs: true, marks: [{ ...STAIRS_AT, icon: 'arrow-up' }] }), label('Where does it go?'), row('Dining Room', 'home-outline', { note: GF }), row('Landing', 'layers-outline', { note: FF })] },
      },
      {
        text: 'The app picks Stairs for you. Tap Save arrow.',
        say: 'Stairs is picked for me, so I tap Save arrow.',
        screen: { title: 'Add navigation', tap: { i: 2 }, items: [label('Where does it go?'), row('Landing', 'layers-outline', { on: true, note: 'Stairs' }), btn('Save arrow', { main: true, icon: 'checkmark' }), done('Stairs arrow saved')] },
      },
      {
        text: 'Open Landing’s Add navigation and add an arrow back down to Living Room.',
        say: 'Then an arrow from the Landing back down.',
        screen: { title: 'Add navigation', id: 'landing', tap: { i: 1, ...STAIRS_AT }, items: [text('Landing · First Floor'), pano({ h: 96, stairs: true, marks: [{ ...STAIRS_AT, icon: 'swap-vertical', late: true }] }), done('Arrow back saved')] },
      },
      {
        text: 'For a note, tap a spot in the picture, then tap More.',
        say: 'Now a note. I tap a spot, then More.',
        screen: { title: 'Add navigation', tap: { i: 2 }, items: [pano({ h: 64, marks: [{ x: 0.19, y: 0.4, icon: 'add' }] }), label('Where does it go?'), btn('More'), chips(ARROW, undefined, true)] },
      },
      {
        text: 'Under Arrow options, tap Note.',
        say: 'It’s a note, not a door, so I tap Note.',
        screen: { title: 'Add navigation', tap: { i: 1, p: 2 }, items: [label('Arrow options'), chips(ARROW), label('Add a note', true), field('Title', '', { late: true })] },
      },
      {
        text: 'Type a Title and Message, then tap Save note. Guests tap the note to read it.',
        say: '“Sea view from this window.” Save! Guests tap it to read.',
        screen: { title: 'Add navigation', tap: { i: 3 }, items: [label('Add a note'), field('Title', 'Sea view', { type: true }), field('Message', 'Sea view from this window', { type: true }), btn('Save note', { main: true, icon: 'checkmark' }), done('Note saved')] },
      },
    ],
  },
  {
    title: 'Set up the floor plan', part: STAND, subs: [
      {
        text: 'On your property, tap Connect.',
        say: 'For the map, I open the Connect tab.',
        screen: { title: VILLA, tap: { i: 0, p: 1 }, items: [chips(SECTIONS, 0), chips([GF, FF], 0, true), chips(['Route map', 'Floor plan'], 0, true)] },
      },
      {
        text: 'With the Ground Floor tab selected, tap Floor plan.',
        say: 'Ground Floor first. I tap Floor plan.',
        screen: { title: VILLA, tap: { i: 2, p: 1 }, items: [chips(SECTIONS, 1), chips([GF, FF], 0), chips(['Route map', 'Floor plan'], 0), plan([LIVING_FROM, DINING_FROM], true)] },
      },
      {
        text: 'To use your own picture, tap the three dots, then tap Add a picture.',
        say: 'I add a picture of my real floor plan.',
        screen: { title: 'Floor plan', tap: { i: 1 }, items: [text('Ground Floor · 2 rooms'), btn('Add a picture', { icon: 'image-outline' }), btn('Arrange rooms in rows', { icon: 'grid-outline' }), plan([LIVING_FROM, DINING_FROM], true)] },
      },
      {
        text: 'Drag Living Room’s pin to the spot where you took its photo.',
        say: 'I drag the Living Room pin to where I stood.',
        screen: { title: 'Floor plan', tap: { i: 1, ...LIVING_FROM, drag: -46 }, items: [text('Drag a pin to move it.'), plan([LIVING_FROM, DINING_FROM]), btn('Undo', { icon: 'arrow-undo-outline' }), btn('Save floor plan', { main: true, icon: 'checkmark' })] },
      },
      {
        text: 'Or tap a pin, then tap its new spot. Move Dining Room this way.',
        say: 'Or I tap the Dining Room pin, then its spot.',
        screen: { title: 'Floor plan', tap: { i: 1, ...DINING_PIN }, items: [text('You can also tap a pin, then tap its new spot.'), plan([LIVING_PIN, { ...DINING_PIN, late: true }]), btn('Undo', { icon: 'arrow-undo-outline' }), btn('Save floor plan', { main: true, icon: 'checkmark' })] },
      },
      {
        text: 'Moved the wrong pin? Tap Undo to reverse the move.',
        say: 'Oops? Undo puts the pin back.',
        screen: { title: 'Floor plan', tap: { i: 1 }, items: [plan([LIVING_PIN, DINING_PIN]), btn('Undo', { icon: 'arrow-undo-outline' }), btn('Save floor plan', { main: true, icon: 'checkmark' }), done('Move undone')] },
      },
      {
        text: 'Tap Save floor plan, then go back and do the next floor.',
        say: 'Saved! Then I go back and do First Floor.',
        screen: { title: 'Floor plan', tap: { i: 2 }, items: [plan([LIVING_PIN, DINING_PIN]), btn('Undo', { icon: 'arrow-undo-outline' }), btn('Save floor plan', { main: true, icon: 'checkmark' }), done('Floor plan saved')] },
      },
    ],
  },
  {
    title: 'Preview the guest route', part: STAND, subs: [
      {
        text: 'In Rooms, tap Living Room, then tap Set as start.',
        say: 'Guests begin in the Living Room: Set as start.',
        screen: { title: VILLA, tap: { i: 2 }, items: [row('Living Room', 'thumb', { on: true }), btn('Add navigation', { main: true }), btn('Set as start'), done('Living Room is the START')] },
      },
      {
        text: 'Tap Add navigation, face the way guests should look, then tap Set start view.',
        say: 'I face the doorway and tap Set start view.',
        screen: { title: 'Add navigation', tap: { i: 1 }, items: [pano({ h: 96, door: true }), btn('Set start view'), done('Start view saved')] },
      },
      {
        text: 'Go back to your property and tap the play button at the top.',
        say: 'I go back and tap play to preview.',
        screen: { title: VILLA, tap: { i: 1 }, items: [text('Villa · 2 floors · 4/4 captured'), btn('Preview tour', { main: true, icon: 'play' }), chips(SECTIONS, 0)] },
      },
      {
        text: 'Drag to look around the room.',
        say: 'I drag to look all around, just like a guest.',
        screen: { title: VILLA, id: 'preview', tap: { i: 0, x: 0.78, y: 0.5, drag: -46 }, items: [pano({ h: 110, door: true })] },
      },
      {
        text: 'Tap the door arrow to walk into Dining Room, then come back the same way.',
        say: 'I tap the arrow to walk through, then come back.',
        screen: { title: VILLA, id: 'preview', tap: { i: 0, ...DOOR_AT }, items: [pano({ h: 110, door: true, marks: [{ ...DOOR_AT, icon: 'arrow-up' }] }), done('Now in Dining Room')] },
      },
      {
        text: 'Tap Reset to return to the start view.',
        say: 'Reset takes me back to the start view.',
        screen: { title: VILLA, id: 'preview', tap: { i: 1, p: 1 }, items: [pano({ h: 110, door: true }), chips(['Tiny planet', 'Reset']), done('Back to the start view')] },
      },
      {
        text: 'Tap Map to see the route and change floors.',
        say: 'I tap Map to see the whole route.',
        screen: { title: VILLA, id: 'preview', tap: { i: 1 }, items: [text('Living Room · Ground Floor'), btn('Map', { main: true, icon: 'map-outline' }), label('Explore rooms', true), chips([GF, FF], 0, true), chips(['Route map', 'Floor plan'], 0, true)] },
      },
      {
        text: 'On Floor plan, tap each pin and check it opens the right room.',
        say: 'Every pin opens the right room. All connected!',
        screen: { title: VILLA, id: 'preview', tap: { i: 2, ...DINING_PIN }, items: [label('Explore rooms'), chips(['Route map', 'Floor plan'], 1), plan([LIVING_PIN, DINING_PIN]), done('Opened Dining Room')] },
      },
    ],
  },
  {
    title: 'Export and share', part: STAND, subs: [
      {
        text: 'On your property, tap Publish.',
        say: 'Time to share, so I open the Publish tab.',
        screen: { title: VILLA, tap: { i: 0, p: 2 }, items: [chips(SECTIONS, 0), label('Review your tour', true), row('Ready to share', 'checkmark-circle', { late: true })] },
      },
      {
        text: 'Under Review your tour, check it says Ready to share.',
        say: 'Every room is captured and reachable. Ready!',
        screen: { title: VILLA, items: [chips(SECTIONS, 2), label('Review your tour'), row('Ready to share', 'checkmark-circle', { on: true }), text('4 of 4 rooms reachable from Living Room'), done('Every room has a full 360°')] },
      },
      {
        text: 'Under Share your tour, tap Export offline HTML for one file that opens in any browser.',
        say: 'Export offline HTML makes one file for any browser.',
        screen: { title: VILLA, tap: { i: 2 }, items: [label('Share your tour'), text('Offline file'), btn('Export offline HTML', { main: true }), text('Website package'), btn('Export web ZIP'), done('HTML file ready to share')] },
      },
      {
        text: 'For a website, tap Export web ZIP instead.',
        say: 'For my website, I tap Export web ZIP.',
        screen: { title: VILLA, tap: { i: 4 }, items: [label('Share your tour'), text('Offline file'), btn('Export offline HTML', { main: true }), text('Website package'), btn('Export web ZIP'), done('ZIP ready to share')] },
      },
      {
        text: 'Extract the ZIP and upload everything to a static web host. Keep index.html and its folders together.',
        say: 'I unzip it and upload all of it, folders and all.',
        screen: { title: 'web ZIP', items: [row('index.html', 'document-text-outline', { late: true }), row('tour.json', 'document-outline', { late: true }), row('scenes', 'folder-outline', { late: true }), row('plans', 'folder-outline', { late: true }), done('Uploaded together')] },
      },
      {
        text: 'In the share sheet, choose where to save or send your export.',
        say: 'Then I choose where to send it in the share sheet.',
        screen: { title: 'Share', tap: { i: 1, p: 0 }, items: [row('Offline tour (.html)', 'document-outline'), { k: 'share', items: [{ icon: 'chatbubble-outline', label: 'Chat' }, { icon: 'mail-outline', label: 'Mail' }, { icon: 'cloud-upload-outline', label: 'Drive' }, { icon: 'folder-outline', label: 'Files' }] }, done('Sent')] },
      },
      {
        text: 'Open the export on another device and test it.',
        say: 'I open it on another phone. It works!',
        screen: { title: 'Browser', tap: { i: 0, ...DOOR_AT }, items: [pano({ h: 110, door: true, marks: [{ ...DOOR_AT, icon: 'arrow-up' }] }), done('Tour works offline')] },
      },
      {
        text: 'After you edit the tour, export a fresh copy.',
        say: 'Changed something? I export a fresh copy.',
        screen: { title: VILLA, tap: { i: 1 }, items: [label('Share your tour'), btn('Export offline HTML', { main: true }), btn('Export web ZIP'), done('Fresh copy ready')] },
      },
    ],
  },
];

// ---------------------------------------------------------------- drawing the screen

const H: Record<Item['k'], number> = {
  label: 9, text: 20, row: 19, btn: 19, field: 28, chips: 17, pano: 62, plan: 78, cam: 120, share: 34, done: 18,
};
const heightOf = (it: Item) => (it.k === 'pano' ? it.h ?? H.pano : H[it.k]);
const GAP = 5;
/** Where items start, under the screen's title bar. */
const TOP = 30;
const FINGER = 22;
/** The pointer's fingertip, from its top-left corner. */
const TIP = { x: FINGER * 0.31, y: FINGER * 0.03 };

/** A room inside a 360° photo: a window, maybe a door, stairs or a sofa. */
function Room({ w, h, door, stairs }: { w: number; h: number; door?: boolean; stairs?: boolean }) {
  const X = (f: number) => f * w;
  const Y = (f: number) => f * h;
  return <Svg width={w} height={h}>
    <Rect x={0} y={0} width={w} height={h} fill={WALL} />
    <Rect x={0} y={Y(0.78)} width={w} height={Y(0.22)} fill={FLOOR} />
    <Rect x={0} y={Y(0.76)} width={w} height={Y(0.03)} fill={CREAM} />
    <Rect x={X(0.07)} y={Y(0.2)} width={X(0.24)} height={Y(0.38)} rx={2} fill={CREAM} />
    <Rect x={X(0.085)} y={Y(0.235)} width={X(0.21)} height={Y(0.31)} fill={SKY} />
    <Circle cx={X(0.25)} cy={Y(0.33)} r={Math.min(w, h) * 0.045} fill={SUN} />
    <Path d={`M${X(0.085)} ${Y(0.48)} Q${X(0.17)} ${Y(0.38)} ${X(0.295)} ${Y(0.46)} V${Y(0.545)} H${X(0.085)} Z`} fill={HILL} />
    {door && <>
      <Rect x={X(0.43)} y={Y(0.26)} width={X(0.16)} height={Y(0.52)} rx={2} fill={CREAM} />
      <Rect x={X(0.445)} y={Y(0.3)} width={X(0.13)} height={Y(0.48)} fill={DOOR} />
      <Circle cx={X(0.555)} cy={Y(0.56)} r={1.4} fill={SUN} />
    </>}
    {stairs
      ? [0, 1, 2, 3].map(i => <Rect key={i} x={X(0.64 + i * 0.08)} y={Y(0.78 - (i + 1) * 0.14)} width={X(0.36 - i * 0.08)} height={Y(0.14)} fill={i % 2 ? '#D9C9A0' : CREAM} />)
      : <>
        <Rect x={X(0.67)} y={Y(0.5)} width={X(0.28)} height={Y(0.12)} rx={3} fill="#8FCB37" />
        <Rect x={X(0.69)} y={Y(0.58)} width={X(0.24)} height={Y(0.18)} rx={3} fill={LIME} />
      </>}
  </Svg>;
}

/** A cartoon pointing hand; the fingertip is near its top-left. */
function Pointer({ size }: { size: number }) {
  return <Svg width={size} height={size * 1.25} viewBox="0 0 40 50">
    <Rect x={7} y={1} width={11} height={28} rx={5.5} fill={CREAM} stroke={INK} strokeWidth={2} />
    <Path d="M5 26 Q5 21 10 21 H30 Q37 21 37 28 V36 Q37 48 24 48 H16 Q5 48 5 37 Z" fill={CREAM} stroke={INK} strokeWidth={2} />
    <Path d="M18 21 V30 M24 22 V30 M30 22 V30" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
  </Svg>;
}

/** Where on the screen (inside the bezel) the finger taps. */
function spotOf(it: Item, top: number, tap: Tap) {
  const h = heightOf(it);
  const p = tap.p ?? 0;
  let x = PAD + CW / 2, y = top + h / 2;
  if (it.k === 'chips') { const w = (CW - 4 * (it.items.length - 1)) / it.items.length; x = PAD + p * (w + 4) + w / 2; }
  else if (it.k === 'share') { const w = CW / it.items.length; x = PAD + p * w + w / 2; y = top + 11; }
  else if (it.k === 'pano' || it.k === 'plan' || it.k === 'cam') { x = PAD + (tap.x ?? 0.5) * CW; y = top + (tap.y ?? 0.5) * h; }
  else if (it.k === 'field') { x = PAD + CW * 0.45; y = top + 18; }
  else if (it.k === 'row') x = PAD + CW * 0.42;
  return { x: x + BEZEL, y: y + BEZEL };
}

/** The capture camera: the room drifts by as he turns, the green dot settles in the circle, "Hold still". */
function Cam({ u }: { u: Animated.Value }) {
  const w = CW, h = H.cam;
  const turn = map(u, [0, 0.34, 0.52, 0.8, 1], [0, -w * 0.3, -w * 0.3, -w * 0.6, -w * 0.6]);
  const dotX = map(u, [0.06, 0.34, 0.5, 0.52, 0.56, 0.8, 1], [w * 0.4, 0, 0, w * 0.4, w * 0.4, 0, 0]);
  const dotO = map(u, [0.06, 0.1, 0.5, 0.52, 0.56, 0.6], [0, 1, 1, 0, 0, 1]);
  const hold = map(u, [0.34, 0.37, 0.5, 0.52, 0.8, 0.83, 0.97, 1], [0, 1, 1, 0, 0, 1, 1, 0]);
  return <View style={[st.cam, { height: h }]}>
    <Animated.View style={{ opacity: 0.5, transform: [{ translateX: turn }] }}><Room w={w * 1.7} h={h} door /></Animated.View>
    <View style={[st.reticle, { left: w / 2 - 12, top: h / 2 - 12 }]} />
    <At x={w / 2 - 12} y={h / 2 - 12} style={{ opacity: hold }}><View style={[st.reticle, st.reticleOn]} /></At>
    <At x={w / 2 - 6} y={h / 2 - 6} style={{ opacity: dotO, transform: [{ translateX: dotX }] }}><View style={st.camDot} /></At>
    <At x={w / 2 - 28} y={10} style={{ opacity: hold }}><View style={st.holdPill}><Text style={st.holdText}>Hold still</Text></View></At>
    <View style={st.camHint}><Ionicons name="sync" size={8} color={c.textPrimary} /><Text style={st.camHintText}>Turn slowly on the spot</Text></View>
  </View>;
}

/** One element of the screen. `tap` is set when the finger taps it; `typeAt` is when its text is typed. */
function ItemView({ it, u, tap, typeAt, popAt }: { it: Item; u: Animated.Value; tap?: Tap; typeAt: number; popAt: number }) {
  const lit = map(u, [T_PRESS, T_PRESS + 0.04], [0, 1]);
  const ring = tap ? <Animated.View pointerEvents="none" style={[st.ring, { opacity: lit }]} /> : null;
  switch (it.k) {
    case 'label': return <Text style={st.mLabel} numberOfLines={1}>{it.text}</Text>;
    case 'text': return <Text style={st.mText} numberOfLines={2}>{it.text}</Text>;
    case 'row': return <View>
      <View style={[st.mRow, it.on && st.mRowOn]}>
        {it.thumb ? <View style={st.mThumb}><Room w={20} h={13} door /></View> : <Ionicons name={it.icon ?? 'ellipse-outline'} size={9} color={LIME} />}
        <Text style={st.mRowText} numberOfLines={1}>{it.text}</Text>
        {it.note ? <Text style={[st.mNote, it.warn && { color: c.warn }]} numberOfLines={1}>{it.note}</Text> : <Ionicons name="chevron-forward" size={8} color={c.textMuted} />}
      </View>
      {ring}
    </View>;
    case 'btn': return <View>
      <View style={[st.mBtn, it.main && st.mBtnMain]}>
        {it.icon ? <Ionicons name={it.icon} size={9} color={it.main ? INK : c.textPrimary} /> : null}
        <Text style={[st.mBtnText, it.main && { color: INK }]} numberOfLines={1}>{it.text}</Text>
      </View>
      {ring}
    </View>;
    case 'field': {
      const reveal = Math.min(CW - 10, it.value.length * 4.1 + 2);
      const typing = map(u, [typeAt, typeAt + 0.26], [0, reveal]);
      return <View>
        <Text style={st.mLabel}>{it.label}</Text>
        <View style={st.mField}>
          <Text style={st.mFieldText} numberOfLines={1}>{it.value}</Text>
          {it.type ? <>
            <Animated.View style={[st.mCover, { transform: [{ translateX: typing }] }]} />
            <Animated.View style={[st.mCaret, { opacity: map(u, [typeAt - 0.02, typeAt, typeAt + 0.3, typeAt + 0.34], [0, 1, 1, 0]), transform: [{ translateX: typing }] }]} />
          </> : null}
          {ring}
        </View>
      </View>;
    }
    case 'chips': {
      const n = it.items.length;
      const w = (CW - 4 * (n - 1)) / n;
      const p = tap?.p ?? 0;
      return <View style={st.mChips}>
        {it.items.map((s, k) => <View key={s} style={[st.mChip, k === it.on && st.mChipOn]}>
          <Text style={[st.mChipText, k === it.on && { color: INK }]} numberOfLines={1}>{s}</Text>
        </View>)}
        {tap && it.on !== undefined && it.on !== p ? <Animated.View style={[st.mChip, { position: 'absolute', left: it.on * (w + 4), width: w, opacity: lit }]}>
          <Text style={st.mChipText} numberOfLines={1}>{it.items[it.on]}</Text>
        </Animated.View> : null}
        {tap ? <Animated.View style={[st.mChip, st.mChipOn, { position: 'absolute', left: p * (w + 4), width: w, opacity: lit }]}>
          <Text style={[st.mChipText, { color: INK }]} numberOfLines={1}>{it.items[p]}</Text>
        </Animated.View> : null}
      </View>;
    }
    case 'pano': {
      const h = heightOf(it);
      const drag = tap?.drag;
      return <View style={[st.mPano, { height: h }]}>
        <Animated.View style={drag ? { transform: [{ translateX: map(u, [0.44, 0.72], [0, drag]) }] } : undefined}>
          <Room w={drag ? CW * 1.7 : CW} h={h} door={it.door} stairs={it.stairs} />
        </Animated.View>
        {it.marks?.map(m => <At key={`${m.x}-${m.y}`} x={m.x * CW - 7} y={m.y * h - 7} style={m.late ? popIn(u, popAt) : undefined}>
          <View style={st.mMark}><Ionicons name={m.icon} size={8} color={INK} /></View>
        </At>)}
      </View>;
    }
    case 'plan': {
      const w = CW, h = H.plan;
      return <View style={st.mPlan}>
        <Svg width={w} height={h}>
          {[1, 2, 3, 4, 5, 6, 7].map(i => <Line key={`v${i}`} x1={(w * i) / 8} y1={0} x2={(w * i) / 8} y2={h} stroke={INK} strokeOpacity={0.08} />)}
          {[1, 2, 3, 4].map(i => <Line key={`h${i}`} x1={0} y1={(h * i) / 5} x2={w} y2={(h * i) / 5} stroke={INK} strokeOpacity={0.08} />)}
          <Rect x={4} y={4} width={w - 8} height={h - 8} fill="none" stroke={INK} strokeWidth={2} />
          <Line x1={w * 0.52} y1={4} x2={w * 0.52} y2={h * 0.58} stroke={INK} strokeWidth={1.5} />
          <Line x1={4} y1={h * 0.58} x2={w * 0.36} y2={h * 0.58} stroke={INK} strokeWidth={1.5} />
          <Line x1={w * 0.5} y1={h * 0.58} x2={w - 4} y2={h * 0.58} stroke={INK} strokeWidth={1.5} />
        </Svg>
        {it.pins.map((pin, k) => <At key={`${pin.x}-${pin.y}`} x={pin.x * w - 6} y={pin.y * h - 6}
          style={pin.late ? popIn(u, popAt + k * 0.1) : tap?.drag && pin.x === tap.x && pin.y === tap.y ? { transform: [{ translateX: map(u, [0.44, 0.72], [0, tap.drag]) }] } : undefined}>
          <View style={st.mPin} />
        </At>)}
      </View>;
    }
    case 'cam': return <Cam u={u} />;
    case 'share': return <View style={st.mShare}>
      {it.items.map((s, k) => <View key={s.label} style={st.mShareItem}>
        <View style={[st.mShareIcon, tap && tap.p === k && st.mShareOn]}><Ionicons name={s.icon} size={11} color={c.textPrimary} /></View>
        <Text style={st.mShareText}>{s.label}</Text>
      </View>)}
    </View>;
    case 'done': return <View style={st.mDone}>
      <Ionicons name="checkmark-circle" size={10} color={INK} />
      <Text style={st.mDoneText} numberOfLines={1}>{it.text}</Text>
    </View>;
  }
}

/** The finger: comes in, taps (or drags) the spot, leaves; a ripple where it taps. */
function Finger({ u, spot, drag }: { u: Animated.Value; spot: { x: number; y: number }; drag?: number }) {
  const from = { x: SCREEN.w - 4, y: SCREEN.h + 8 };
  const times = drag ? [0.12, T_REACH, 0.44, 0.72, 0.86] : [0.12, T_REACH, 0.7, 0.86];
  const xs = drag ? [from.x, spot.x, spot.x, spot.x + drag, from.x] : [from.x, spot.x, spot.x, from.x];
  const ys = drag ? [from.y, spot.y, spot.y, spot.y, from.y] : [from.y, spot.y, spot.y, from.y];
  const press = drag ? map(u, [0.38, 0.43, 0.72, 0.76], [1, 0.86, 0.86, 1]) : map(u, [0.38, T_PRESS, 0.48], [1, 0.8, 1]);
  return <>
    <At x={spot.x - 9} y={spot.y - 9} style={{ opacity: map(u, [T_PRESS, T_PRESS + 0.03, 0.64], [0, 0.85, 0]), transform: [{ scale: map(u, [T_PRESS, 0.64], [0.4, 2.2]) }] }}>
      <View style={st.ripple} />
    </At>
    <At x={-TIP.x} y={-TIP.y} style={{ opacity: map(u, [0.12, 0.18, 0.78, 0.86], [0, 1, 1, 0]), transform: [{ translateX: map(u, times, xs) }, { translateY: map(u, times, ys) }, { scale: press }] }}>
      <Pointer size={FINGER} />
    </At>
  </>;
}

/** His phone's screen for one instruction. `fresh` slides it in when the screen changes. */
function AppScreen({ screen, u, fresh }: { screen: Screen; u: Animated.Value; fresh: boolean }) {
  const { items, tap } = screen;
  const tops: number[] = [];
  const typeAt: number[] = [];
  const popAt: number[] = [];
  let y = TOP, lateN = 0, typedN = 0;
  for (const it of items) { tops.push(y); y += heightOf(it) + GAP; }
  items.forEach((it, i) => {
    popAt.push(it.late ? (tap ? T_RESULT + lateN * 0.08 : 0.16 + lateN * 0.14) : 0);
    if (it.late) lateN += 1;
    const typed = it.k === 'field' && it.type;
    typeAt.push(!typed ? 0 : it.late ? popAt[i]! + 0.04 : tap?.i === i ? 0.46 : 0.1 + typedN * 0.16);
    if (typed && !it.late && tap?.i !== i) typedN += 1;
  });
  const spot = tap ? spotOf(items[tap.i]!, tops[tap.i]!, tap) : undefined;
  return <Animated.View style={[st.screenWrap, fresh
    ? { opacity: map(u, [0, 0.06], [0, 1]), transform: [{ translateX: map(u, [0, 0.08], [16, 0]) }] }
    : { opacity: map(u, [0, 0.04], [0.55, 1]) }]}>
    <View style={st.screen}>
      <View style={st.notch} />
      <View style={st.screenBar}>
        <Ionicons name="arrow-back" size={9} color={c.textPrimary} />
        <Text style={st.screenTitle} numberOfLines={1}>{screen.title}</Text>
      </View>
      {items.map((it, i) => <Animated.View key={`${it.k}-${i}`}
        style={[{ position: 'absolute', left: PAD, top: tops[i], width: CW, height: heightOf(it) }, it.late ? popIn(u, popAt[i]!) : fresh ? riseIn(u, 0.03 + i * 0.03) : null]}>
        <ItemView it={it} u={u} tap={tap?.i === i ? tap : undefined} typeAt={typeAt[i]!} popAt={tap ? 0.46 : 0.2} />
      </Animated.View>)}
    </View>
    {spot ? <Finger u={u} spot={spot} drag={tap?.drag} /> : null}
  </Animated.View>;
}

// ---------------------------------------------------------------- around the boy

/** His speech bubble, above his head. It pops each time he starts a new line. */
function Speech({ text: line, pop }: { text: string; pop: Animated.Value }) {
  return <Animated.View style={[st.speech, {
    opacity: map(pop, [0, 0.2], [0.4, 1]),
    transform: [{ scale: map(pop, [0, 0.35, 1], [0.92, 1.03, 1]) }],
  }]}>
    <Text style={st.speechText} numberOfLines={2}>{line}</Text>
    <View style={[st.speechTail, { left: HEAD_X - 4 - 6 }]} />
  </Animated.View>;
}

/** A flash on his phone when the finger taps, so he is the one doing it. */
function PhoneTap({ u }: { u: Animated.Value }) {
  return <>
    <At x={PHONE.x - 14} y={PHONE.y - 14} style={{ opacity: map(u, [0.4, 0.44, 0.66], [0, 0.9, 0]), transform: [{ scale: map(u, [0.4, 0.66], [0.5, 2.3]) }] }}>
      <View style={st.phoneRing} />
    </At>
    <At x={PHONE.x - 6} y={PHONE.y - 6} style={{ opacity: map(u, [0.4, 0.43, 0.55, 0.66], [0, 1, 0.7, 0]) }}>
      <View style={st.phoneDot} />
    </At>
  </>;
}

/** Faint lines from his phone to its enlarged screen. */
function Callout() {
  const a = { x: PHONE.x + 8, y: PHONE.y - 6 }, b = { x: PHONE.x + 8, y: PHONE.y + 8 };
  const top = { x: SCREEN.x + 1, y: SCREEN.y + 18 }, bottom = { x: SCREEN.x + 1, y: SCREEN.y + SCREEN.h - 18 };
  return <Svg width={BOARD_W} height={BOARD_H} style={StyleSheet.absoluteFill}>
    <Path d={`M${a.x} ${a.y} L${top.x} ${top.y} L${bottom.x} ${bottom.y} L${b.x} ${b.y} Z`} fill={LIME} opacity={0.08} />
    <Line x1={a.x} y1={a.y} x2={top.x} y2={top.y} stroke={LIME} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="3 3" />
    <Line x1={b.x} y1={b.y} x2={bottom.x} y2={bottom.y} stroke={LIME} strokeOpacity={0.45} strokeWidth={1} strokeDasharray="3 3" />
  </Svg>;
}

/** Blends an edge of the clip into the page. */
function EdgeFade({ edge }: { edge: 'top' | 'bottom' | 'right' }) {
  const id = `tour-fade-${edge}`;
  const side = edge === 'right';
  const box = side ? st.edgeSide : [st.edge, edge === 'top' ? { top: 0 } : { bottom: 0 }];
  return <View style={box} pointerEvents="none">
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id={id} x1={side ? '1' : '0'} y1={edge === 'bottom' ? '1' : '0'} x2="0" y2={edge === 'top' ? '1' : '0'}>
          <Stop offset="0" stopColor={CLIP_BACKGROUND} stopOpacity="1" />
          <Stop offset="1" stopColor={CLIP_BACKGROUND} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  </View>;
}

/**
 * Shown the first time someone opens Virtual tours, from "How virtual tours work",
 * and from "Watch" on a manual page (which opens it at that topic).
 * `onDone(true)` means they pressed the last button.
 */
export function TourIntro({ onDone, initial = 0, doneLabel }: { onDone: (start: boolean) => void; initial?: number; doneLabel?: string }) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(Math.min(Math.max(initial, 0), TOPICS.length - 1));
  const [sub, setSub] = useState(0);
  // Bumped to replay the same instruction.
  const [run, setRun] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const [still, setStill] = useState(false);
  const [clipW, setClipW] = useState(0);
  const [u] = useState(() => new Animated.Value(0));
  const [prog] = useState(() => new Animated.Value(0));
  const [pop] = useState(() => new Animated.Value(1));
  const [card] = useState(() => new Animated.Value(1));
  const [pulse] = useState(() => new Animated.Value(0));
  const topic = TOPICS[index]!;
  const count = topic.subs.length;
  const step = topic.subs[sub]!;
  const before = sub > 0 ? topic.subs[sub - 1]!.screen : undefined;
  const fresh = !before || (before.id ?? before.title) !== (step.screen.id ?? step.screen.title);
  const lastSub = sub === count - 1;
  const isLast = index === TOPICS.length - 1 && lastSub;

  const player = useVideoPlayer(CLIP, p => {
    p.loop = false;
    p.muted = true;
    p.keepScreenOnWhilePlaying = false;
    p.timeUpdateEventInterval = 0.05;
  });

  /** Clears the stage before the next instruction draws, so it never flashes its end state. */
  const reset = () => { if (!still) { u.setValue(0); pop.setValue(0); card.setValue(0); } };
  const show = (i: number, k: number) => { reset(); setIndex(i); setSub(k); setRun(r => r + 1); };
  const next = () => {
    if (!lastSub) show(index, sub + 1);
    else if (isLast) onDone(true);
    else show(index + 1, 0);
  };
  const back = () => {
    if (sub > 0) show(index, sub - 1);
    else if (index > 0) show(index - 1, TOPICS[index - 1]!.subs.length - 1);
    else onDone(false);
  };

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(r => { if (active) setStill(r); }).catch(() => {});
    return () => { active = false; };
  }, []);

  // Play this topic's part of the clip; turning keeps turning, standing holds its last frame.
  useEffect(() => {
    const { part } = TOPICS[index]!;
    if (still) { player.pause(); seek(player, (part.from + part.to) / 2); return; }
    seek(player, part.from);
    player.play();
    const subscription = player.addListener('timeUpdate', ({ currentTime }) => {
      if (currentTime < part.to) return;
      if (part.loopFrom === undefined) player.pause();
      else seek(player, part.loopFrom);
    });
    return () => subscription.remove();
  }, [player, index, still]);

  // Play one instruction, then move on to the next one in this topic.
  useEffect(() => {
    const n = TOPICS[index]!.subs.length;
    if (still) { u.setValue(1); pop.setValue(1); card.setValue(1); prog.setValue((sub + 1) / n); return; }
    u.setValue(0); pop.setValue(0); card.setValue(0); prog.setValue(sub / n);
    const anim = Animated.parallel([
      Animated.timing(u, { toValue: 1, duration: SUB_MS, easing: Easing.linear, useNativeDriver: NATIVE }),
      Animated.timing(prog, { toValue: (sub + 1) / n, duration: SUB_MS, easing: Easing.linear, useNativeDriver: false }),
      Animated.timing(pop, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
      Animated.timing(card, { toValue: 1, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
    ]);
    anim.start(({ finished }) => {
      if (!finished || sub >= n - 1) return;
      u.setValue(0); pop.setValue(0); card.setValue(0);
      setSub(sub + 1);
    });
    return () => anim.stop();
  }, [index, sub, run, still, u, prog, pop, card]);

  // After the topic's last instruction, the Next button pulses.
  useEffect(() => {
    pulse.setValue(0);
    if (still || sub < TOPICS[index]!.subs.length - 1) return;
    const a = Animated.sequence([
      Animated.delay(SUB_MS),
      Animated.loop(Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
        Animated.timing(pulse, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: NATIVE }),
      ])),
    ]);
    a.start();
    return () => a.stop();
  }, [index, sub, run, still, pulse]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  });

  const scale = clipW / BOARD_W;
  const barWidth = prog.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={() => onDone(false)}>
    <View style={[st.root, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 18 }]}>
      <View style={st.header}>
        <Text style={st.title} accessibilityRole="header">How virtual tours work</Text>
        <Pressable onPress={() => onDone(false)} hitSlop={14} accessibilityRole="button">
          <Text style={st.skip}>Skip</Text>
        </Pressable>
      </View>

      <View style={st.bars} accessibilityLabel={`Topic ${index + 1} of ${TOPICS.length}`}>
        {TOPICS.map((t, i) => <View key={t.title} style={st.bar}>
          <Animated.View style={[st.barFill, { width: i < index ? '100%' : i > index ? '0%' : barWidth }]} />
        </View>)}
      </View>

      <View style={st.stage}>
        <View style={st.clip} onLayout={e => setClipW(e.nativeEvent.layout.width)}>
          <Animated.View style={[StyleSheet.absoluteFill, { transform: [
            { translateX: SHIFT * scale },
            { translateY: map(pop, [0, 0.25, 0.6, 1], [0, -7, 1, 0]) },
            { scale: map(pop, [0, 0.25, 1], [1, 1.015, 1]) },
          ] }]}>
            <VideoView player={player} style={[StyleSheet.absoluteFill, st.fill]} contentFit="contain" nativeControls={false}
              playsInline surfaceType="textureView" useExoShutter={false} onFirstFrameRender={() => setDrawn(true)} />
            {drawn ? null : <Image source={CLIP_POSTER} style={[StyleSheet.absoluteFill, st.fill]} resizeMode="contain" fadeDuration={0} />}
            <EdgeFade edge="right" />
          </Animated.View>
          <EdgeFade edge="top" />
          <EdgeFade edge="bottom" />
          {clipW > 0 && <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
            style={[st.board, { left: (clipW - BOARD_W) / 2, top: (clipW / CLIP_ASPECT - BOARD_H) / 2, transform: [{ scale }] }]}>
            <Callout />
            {step.screen.tap && topic.part.loopFrom === undefined ? <PhoneTap u={u} /> : null}
            <AppScreen key={`${index}-${sub}-${run}`} screen={step.screen} u={u} fresh={fresh} />
            <Speech text={step.say} pop={pop} />
          </View>}
        </View>
      </View>

      <View style={st.texts}>
        <Text style={st.count}>STEP {index + 1} / {TOPICS.length}</Text>
        <Text style={st.stepTitle} accessibilityRole="header">{topic.title}</Text>
        <View style={st.dots}>
          {topic.subs.map((s, k) => <Pressable key={s.text} onPress={() => show(index, k)} hitSlop={{ top: 12, bottom: 12, left: 3, right: 3 }}
            accessibilityRole="button" accessibilityLabel={`Instruction ${k + 1} of ${count}`} accessibilityState={{ selected: k === sub }}>
            <View style={[st.dot, k < sub && st.dotDone, k === sub && st.dotOn]} />
          </Pressable>)}
        </View>
        <Animated.View style={[st.card, { opacity: card, transform: [{ translateY: map(card, [0, 1], [8, 0]) }] }]}
          accessibilityLiveRegion="polite">
          <View style={st.cardNum}><Text style={st.cardNumText}>{sub + 1}</Text></View>
          <View style={st.cardBody}>
            <Text style={st.cardOf}>Instruction {sub + 1} of {count}</Text>
            <Text style={st.cardText}>{step.text}</Text>
          </View>
        </Animated.View>
      </View>

      <View style={st.actions}>
        {index > 0 || sub > 0 ? <Pressable onPress={back} hitSlop={6} accessibilityRole="button" accessibilityLabel="Previous instruction"
          style={({ pressed }) => [st.back, pressed && { opacity: 0.7 }]}>
          <Ionicons name="chevron-back" size={22} color={c.textPrimary} />
        </Pressable> : null}
        <Animated.View style={[st.nextWrap, { transform: [{ scale: map(pulse, [0, 1], [1, 1.04]) }] }]}>
          <PillButton label={isLast ? doneLabel ?? 'Create my first tour' : lastSub ? 'Next topic' : 'Next'} trailingArrow onPress={next} />
        </Animated.View>
      </View>
      {isLast && !doneLabel && <Pressable onPress={() => onDone(false)} hitSlop={10} accessibilityRole="button" style={st.later}>
        <Text style={st.laterText}>Maybe later</Text>
      </Pressable>}
    </View>
  </Modal>;
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: CLIP_BACKGROUND },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 24 },
  title: { color: c.textPrimary, fontSize: 21, fontWeight: '700' },
  skip: { color: c.accent, fontSize: 15, fontWeight: '500' },
  bars: { flexDirection: 'row', gap: 4, marginTop: 8, paddingHorizontal: 24 },
  bar: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: c.accent },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  clip: { width: '100%', maxHeight: '100%', aspectRatio: CLIP_ASPECT, overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  edge: { position: 'absolute', left: 0, right: 0, height: 28 },
  edgeSide: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 36 },
  board: { position: 'absolute', width: BOARD_W, height: BOARD_H },

  texts: { alignItems: 'center', gap: 7, paddingHorizontal: 20 },
  count: { color: c.accent, fontSize: 12.5, fontWeight: '700', letterSpacing: 1.2 },
  stepTitle: { color: c.textPrimary, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255, 255, 255, 0.25)' },
  dotDone: { backgroundColor: 'rgba(166, 234, 63, 0.55)' },
  dotOn: { width: 22, backgroundColor: LIME },
  card: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.07)', borderWidth: 1, borderColor: 'rgba(166, 234, 63, 0.35)' },
  cardNum: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: LIME },
  cardNumText: { fontSize: 15, fontWeight: '800', color: INK },
  cardBody: { flex: 1, gap: 2 },
  cardOf: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.4, color: c.textSecondary },
  cardText: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: c.textPrimary },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, marginHorizontal: 24 },
  back: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'rgba(255, 255, 255, 0.28)' },
  nextWrap: { flex: 1 },
  later: { alignSelf: 'center', minHeight: 40, justifyContent: 'center', marginTop: 4 },
  laterText: { color: c.textSecondary, fontSize: 14.5, fontWeight: '500' },

  speech: { position: 'absolute', left: 4, top: 0, width: 292, minHeight: 40, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: CREAM },
  speechText: { fontSize: 11.5, lineHeight: 14.5, fontWeight: '700', color: INK, textAlign: 'center' },
  speechTail: { position: 'absolute', bottom: -5, width: 12, height: 12, backgroundColor: CREAM, transform: [{ rotate: '45deg' }] },
  phoneRing: { width: 28, height: 28, borderRadius: 14, borderWidth: 3, borderColor: LIME },
  phoneDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: LIME },

  screenWrap: { position: 'absolute', left: SCREEN.x, top: SCREEN.y, width: SCREEN.w, height: SCREEN.h },
  screen: { flex: 1, borderRadius: 16, borderWidth: BEZEL, borderColor: '#DCE4C6', backgroundColor: c.canvas, overflow: 'hidden' },
  notch: { position: 'absolute', top: 4, left: SCREEN.w / 2 - BEZEL - 14, width: 28, height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.22)' },
  screenBar: { position: 'absolute', top: 12, left: PAD, right: PAD, flexDirection: 'row', alignItems: 'center', gap: 5 },
  screenTitle: { flex: 1, fontSize: 8.5, fontWeight: '800', color: c.textPrimary },
  ring: { position: 'absolute', left: -2, top: -2, right: -2, bottom: -2, borderRadius: 10, borderWidth: 1.5, borderColor: LIME },
  mLabel: { fontSize: 6.5, fontWeight: '800', letterSpacing: 0.3, color: c.textSecondary },
  mText: { fontSize: 6.8, lineHeight: 9, color: c.textSecondary },
  mRow: { height: H.row, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 6, borderRadius: 7, backgroundColor: c.panel, borderWidth: 1, borderColor: 'transparent' },
  mRowOn: { borderColor: LIME },
  mThumb: { width: 20, height: 13, borderRadius: 3, overflow: 'hidden' },
  mRowText: { flex: 1, fontSize: 7.3, fontWeight: '700', color: c.textPrimary },
  mNote: { fontSize: 6, fontWeight: '700', color: LIME },
  mBtn: { height: H.btn, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.3)' },
  mBtnMain: { backgroundColor: LIME, borderColor: LIME },
  mBtnText: { fontSize: 7.3, fontWeight: '800', color: c.textPrimary },
  mField: { marginTop: 2, height: 17, justifyContent: 'center', paddingHorizontal: 5, borderRadius: 5, backgroundColor: c.elevated, overflow: 'hidden' },
  mFieldText: { fontSize: 7.3, color: c.textPrimary },
  mCover: { position: 'absolute', left: 5, top: 0, bottom: 0, width: CW, backgroundColor: c.elevated },
  mCaret: { position: 'absolute', left: 5, top: 4, width: 1, height: 9, backgroundColor: LIME },
  mChips: { height: H.chips, flexDirection: 'row', gap: 4 },
  mChip: { flex: 1, height: H.chips, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3, borderRadius: 9, backgroundColor: c.interactive },
  mChipOn: { backgroundColor: LIME },
  mChipText: { fontSize: 6.6, fontWeight: '800', color: c.textPrimary },
  mPano: { borderRadius: 6, overflow: 'hidden' },
  mMark: { width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderWidth: 1.5, borderColor: LIME },
  mPlan: { height: H.plan, borderRadius: 6, overflow: 'hidden', backgroundColor: CREAM },
  mPin: { width: 12, height: 12, borderRadius: 6, backgroundColor: LIME, borderWidth: 2.5, borderColor: INK },
  mShare: { flexDirection: 'row' },
  mShareItem: { flex: 1, alignItems: 'center', gap: 3 },
  mShareIcon: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.interactive },
  mShareOn: { borderWidth: 1.5, borderColor: LIME },
  mShareText: { fontSize: 6, color: c.textSecondary },
  mDone: { height: H.done, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, borderRadius: 9, backgroundColor: LIME },
  mDoneText: { flex: 1, fontSize: 7.3, fontWeight: '800', color: INK },
  cam: { borderRadius: 6, overflow: 'hidden', backgroundColor: '#0B1F16' },
  reticle: { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: 'rgba(255, 255, 255, 0.85)' },
  reticleOn: { position: 'relative', borderColor: LIME },
  camDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: LIME },
  holdPill: { width: 56, height: 15, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: LIME },
  holdText: { fontSize: 7, fontWeight: '800', color: INK },
  camHint: { position: 'absolute', bottom: 6, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  camHintText: { fontSize: 6.5, fontWeight: '700', color: c.textPrimary },
  ripple: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: LIME },
});
