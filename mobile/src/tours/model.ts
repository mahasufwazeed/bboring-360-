import type { RoomIcon } from './markerIcons';
/** Local virtual-tour schema. Images remain owned by the existing scan Library. */
export type PropertyType = 'Villa' | 'Hotel' | 'Resort' | 'Apartment' | 'Building' | 'Office' | 'Other';
export type ViewAngle = { yawDeg: number; pitchDeg: number; hfov?: number };
export type Hotspot = ViewAngle & { id: string; kind: 'room' | 'stairs' | 'info'; label: string; targetRoomId?: string; text?: string };
export type Room = { icon?: RoomIcon; id: string; name: string; floorId: string; scanId?: string; captureDraftId?: string; captureJobId?: string; opening: ViewAngle; hotspots: Hotspot[]; x: number; y: number };
export type Floor = { id: string; name: string; planUri?: string };
export type Tour = { id: string; name: string; propertyType: PropertyType; createdAt: number; updatedAt: number; floors: Floor[]; rooms: Room[]; startRoomId?: string };
export const PROPERTY_TYPES: PropertyType[] = ['Villa', 'Hotel', 'Resort', 'Apartment', 'Building', 'Office', 'Other'];
export const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
export const wrapYaw = (n: number) => ((n + 180) % 360 + 360) % 360 - 180;
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
export function angle(value: ViewAngle): ViewAngle {
  return { yawDeg: wrapYaw(Number.isFinite(value.yawDeg) ? value.yawDeg : 0), pitchDeg: clamp(Number.isFinite(value.pitchDeg) ? value.pitchDeg : 0, -90, 90), hfov: clamp(Number.isFinite(value.hfov) ? value.hfov! : 55, 35, 125) };
}
export function createTour(name: string, propertyType: PropertyType): Tour {
  const now = Date.now();
  return { id: newId(), name: name.trim(), propertyType, createdAt: now, updatedAt: now, floors: [{ id: newId(), name: 'Ground Floor' }], rooms: [] };
}
export function addFloor(tour: Tour, name: string): Tour {
  return { ...tour, floors: [...tour.floors, { id: newId(), name: name.trim() }] };
}
export function addRoom(tour: Tour, floorId: string, name: string, icon: RoomIcon = 'door'): Tour {
  if (!tour.floors.some(f => f.id === floorId)) return tour;
  const i = tour.rooms.filter(r => r.floorId === floorId).length;
  const room: Room = { icon, id: newId(), name: name.trim(), floorId, opening: angle({yawDeg:0,pitchDeg:0}), hotspots: [], x: 0.17 + (i % 3) * 0.33, y: 0.16 + (Math.floor(i / 3) % 4) * 0.22 };
  return { ...tour, rooms: [...tour.rooms, room], startRoomId: tour.startRoomId ?? room.id };
}
// A door and stairs to the same destination count as one route. Notes are independent.
export function uniqueArrows(tour: Tour): Tour {
  return {...tour, rooms: tour.rooms.map(room => {
    const seen = new Set<string>();
    const hotspots = room.hotspots.filter(h => {
      if (h.kind === 'info') return true;
      const id = h.targetRoomId;
      if (!id) return true;
      if (id === room.id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return hotspots.length === room.hotspots.length ? room : {...room, hotspots};
  })};
}

// Charge stairs to the floor where the marker is placed.
export function floorArrowUsage(tour: Tour, floorId: string) {
  const rooms = tour.rooms.filter(r => r.floorId === floorId);
  const used = rooms.reduce((n, r) => n + r.hotspots.filter(h => h.kind !== 'info' && h.targetRoomId).length, 0);
  // Each floor starts with one room, even when the tour starts elsewhere.
  return {used, limit: Math.max(0, rooms.length - 1)};
}

export function arrowDestinations(tour: Tour, room: Room, editingId?: string): Room[] {
  const editingArrow = room.hotspots.some(h => h.id === editingId && h.kind !== 'info' && h.targetRoomId);
  const {used, limit} = floorArrowUsage(tour, room.floorId);
  if (!editingArrow && used >= limit) return [];
  const linked = new Set(room.hotspots.filter(h => h.kind !== 'info' && h.id !== editingId).map(h => h.targetRoomId));
  return tour.rooms.filter(r => r.id !== room.id && !linked.has(r.id));
}

export function updateRoom(tour: Tour, id: string, update: Partial<Room>): Tour {
  return { ...tour, rooms: tour.rooms.map(r => r.id === id ? { ...r, ...update, id } : r) };
}
export function removeRooms(tour: Tour, ids: string[]): Tour {
  const gone = new Set(ids);
  const rooms = tour.rooms.filter(r => !gone.has(r.id)).map(r => ({ ...r, hotspots: r.hotspots.filter(h => !h.targetRoomId || !gone.has(h.targetRoomId)) }));
  return { ...tour, rooms, startRoomId: rooms.some(r => r.id === tour.startRoomId) ? tour.startRoomId : rooms[0]?.id };
}
export function removeFloor(tour: Tour, id: string): Tour {
  if (tour.floors.length <= 1) return tour;
  return { ...removeRooms(tour, tour.rooms.filter(r => r.floorId === id).map(r => r.id)), floors: tour.floors.filter(f => f.id !== id) };
}
export function reorder<T extends { id: string }>(items: T[], id: string, by: number): T[] {
  const a = [...items], i = a.findIndex(x => x.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= a.length) return a;
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}
export function graphEdges(tour: Tour) {
  return tour.rooms.flatMap(r => r.hotspots.filter(h => h.kind !== 'info' && tour.rooms.some(t => t.id === h.targetRoomId)).map(h => ({ from: r.id, to: h.targetRoomId!, kind: h.kind })));
}
export function reachableRooms(tour: Tour, start: string): Set<string> {
  const seen = new Set<string>(), pending = [start], edges = graphEdges(tour);
  while (pending.length) { const id = pending.pop()!; if (seen.has(id)) continue; seen.add(id); edges.filter(e => e.from === id).forEach(e => pending.push(e.to)); }
  return seen;
}
export function eligibleScan(scan: { isPartial: boolean; isFull360?: boolean; haov?: number; vaov?: number }) {
  return !scan.isPartial && scan.isFull360 !== false && (scan.haov == null || scan.haov >= 355) && (scan.vaov == null || scan.vaov >= 178);
}

// Resolve icons at display time so editing a destination updates incoming links.
// Old tours have no icon. Their door and staircase markers keep their meaning.
export function destinationIcon(target: Room | undefined, stairs: boolean): RoomIcon {
  if (target?.icon === 'lift' || target?.icon === 'hallway' || target?.icon === 'stairs') return target.icon;
  return stairs ? 'stairs' : 'door';
}

export function viewerRoom(tour: Tour, room: Room) {
  return {...room, hotspots:room.hotspots.map(h=>({
    ...h, displayIcon:h.kind==='info' ? 'info' as const :
      destinationIcon(tour.rooms.find(r=>r.id===h.targetRoomId),h.kind==='stairs'),
  }))};
}
