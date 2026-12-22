import { applyPlan } from './planDraft';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { uniqueArrows, eligibleScan, type Tour } from './model';
import type { SavedPanoramaItem } from '../types';
const KEY = '@boring360/virtual_tours_v1';
let queue: Promise<unknown> = Promise.resolve();
async function read(): Promise<Tour[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  const data = JSON.parse(raw);
  if (!Array.isArray(data) || data.some(t => !t || typeof t.id !== 'string' || !Array.isArray(t.floors) || !Array.isArray(t.rooms))) {
    throw new Error('Tour storage is invalid. No data was overwritten.');
  }
  return (data as Tour[]).map(uniqueArrows);
}
export async function loadTours(): Promise<Tour[]> { await queue.catch(() => {}); return read(); }
function transact(fn: (tours: Tour[]) => Tour[] | Promise<Tour[]>): Promise<Tour[]> {
  const next = queue.catch(() => {}).then(async () => {
    const updated = await fn(await read());
    await AsyncStorage.setItem(KEY, JSON.stringify(updated));
    return updated;
  });
  queue = next;
  return next;
}
export function saveTour(tour: Tour): Promise<Tour[]> {
  return transact(tours => [{ ...uniqueArrows(tour), updatedAt: Date.now() }, ...tours.filter(t => t.id !== tour.id)]);
}
export function deleteTour(id: string): Promise<Tour[]> { return transact(tours => tours.filter(t => t.id !== id)); }
/** Completion is keyed by the existing persisted capture draft/job, not the active screen. */
export function markTourCaptureJob(draftId: string | null, jobId: string): Promise<Tour[]> {
  if (!draftId) return loadTours();
  return transact(tours => tours.map(t => ({...t, rooms:t.rooms.map(r => r.captureDraftId===draftId?{...r,captureJobId:jobId}:r)})));
}
export function attachCompletedRoom(draftId: string | null | undefined, scan: SavedPanoramaItem): Promise<Tour[]> {
  return reconcileTourScans([scan],draftId);
}
export function reconcileTourScans(scans: SavedPanoramaItem[], draftId?: string | null): Promise<Tour[]> {
  return transact(tours => tours.map(t => {
    let changed=false;
    const rooms=t.rooms.map(r=>{
      const scan=scans.find(s=>(draftId&&r.captureDraftId===draftId)||r.captureJobId===s.jobId);
      if(!scan)return r;
      changed=true;
      return {...r,captureDraftId:undefined,captureJobId:undefined,...(eligibleScan(scan)?{scanId:scan.id}:{})};
    });
    return changed?{...t,updatedAt:Date.now(),rooms}:t;
  }));
}

export function saveFloorPlan(draft: Tour, floorId: string): Promise<Tour[]> {
  return transact(tours => {
    const current = tours.find(t => t.id === draft.id);
    if (!current) throw new Error('The property could not be found.');
    const next = applyPlan(current, draft, floorId);
    return [next, ...tours.filter(t => t.id !== draft.id)];
  });
}
