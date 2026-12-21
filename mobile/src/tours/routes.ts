import { graphEdges, reachableRooms, type Room, type Tour } from './model';

export function tourChecks(tour: Tour, hasScan: (room: Room) => boolean) {
  const scanned=tour.rooms.filter(hasScan);
  const ids=new Set(scanned.map(r=>r.id));
  const start=scanned.find(r=>r.id===tour.startRoomId) ?? scanned[0];
  const reachable=start ? reachableRooms({...tour,rooms:scanned},start.id) : new Set<string>();
  const missing=tour.rooms.filter(r=>!ids.has(r.id));
  const isolated=scanned.filter(r=>!reachable.has(r.id));
  return {start,scanned,missing,isolated,reachable};
}

// Merge reciprocal doorways without discarding the direction of a single link.
export function routes(tour:Tour) {
  const byPair=new Map<string,{from:string;to:string;both:boolean;stairs:boolean}>();
  for(const edge of graphEdges(tour)){
    if(edge.from===edge.to)continue;
    const key=JSON.stringify([edge.from,edge.to].sort());
    const prev=byPair.get(key);
    if(prev){
      if(prev.to===edge.from)prev.both=true;
      if(edge.kind==='stairs')prev.stairs=true;
    }else byPair.set(key,{from:edge.from,to:edge.to,both:false,stairs:edge.kind==='stairs'});
  }
  return Array.from(byPair.values());
}

// This layout is schematic. Never write its coordinates over the user's floor plan.
export function routePoints(rooms:Room[], startId:string|undefined, width:number) {
  const ordered=rooms.slice();
  const index=ordered.findIndex(r=>r.id===startId);
  if(index>0)ordered.unshift(...ordered.splice(index,1));
  const n=ordered.length;
  const presets:Record<number,number[][]>={
    1:[[.5,78]],2:[[.24,86],[.76,86]],
    3:[[.5,48],[.24,178],[.76,178]],
    4:[[.5,148],[.5,44],[.23,244],[.77,244]],
    5:[[.5,153],[.23,48],[.77,48],[.23,258],[.77,258]],
  };
  const cols=width>=365?3:2;
  const points=ordered.map((r,i)=>{
    const [x,y]=presets[n]?.[i]??[((i%cols)+.5)/cols,52+118*Math.floor(i/cols)];
    return {r,x:x*width,y};
  });
  return {points,height:Math.max(144,...points.map(p=>p.y+62))};
}

// A user-invoked tidy layout. An imported plan is never rearranged implicitly.
export function tidyFloor(tour:Tour,floorId:string):Tour {
  const count=tour.rooms.filter(r=>r.floorId===floorId).length;
  let i=0;
  return {...tour,rooms:tour.rooms.map(r=>{
    if(r.floorId!==floorId)return r;
    const index=i++;
    const last=count%2===1&&index===count-1;
    return {...r,x:last?.5:index%2?.76:.24,y:(Math.floor(index/2)+.5)/Math.ceil(count/2)};
  })};
}
