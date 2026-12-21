import type { Tour } from './model';

export function planChanged(before: Tour, draft: Tour, floorId: string) {
  if (before.floors.find(f => f.id === floorId)?.planUri !== draft.floors.find(f => f.id === floorId)?.planUri) return true;
  const positions = new Map(before.rooms.map(r => [r.id, r]));
  return draft.rooms.some(r => {
    const prev = positions.get(r.id);
    return r.floorId === floorId && (prev?.x !== r.x || prev?.y !== r.y);
  });
}

// A capture can finish while the plan is open. Apply only this floor's layout to the latest tour.
export function applyPlan(current: Tour, draft: Tour, floorId: string): Tour {
  const floor = draft.floors.find(f => f.id === floorId);
  if (current.id !== draft.id || !floor || !current.floors.some(f => f.id === floorId)) {
    throw new Error('This floor no longer exists. Reopen the tour to check your floors.');
  }
  const pins = new Map(draft.rooms.filter(r => r.floorId === floorId).map(r => [r.id, r]));
  return {
    ...current, updatedAt: Date.now(),
    floors: current.floors.map(f => f.id === floorId ? {...f, planUri: floor.planUri} : f),
    rooms: current.rooms.map(r => {
      const pin = pins.get(r.id);
      return r.floorId === floorId && pin ? {...r, x: pin.x, y: pin.y} : r;
    }),
  };
}
