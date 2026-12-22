import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { buildViewerHtml } from '../components/panoramaViewerHtml';
import { getTourTiles } from './tileCache';
import type { SavedPanoramaItem } from '../types';
import { viewerRoom, eligibleScan, type Tour, type Room } from './model';
import { crcUpdate, zipCentral, zipEnd, zipLocal } from './zip';
type Tile = { path: string; x: number; y: number; width: number; height: number };
type Scene = Omit<Room,'captureDraftId'|'captureJobId'|'scanId'> & { tileManifest: string; width:number; height:number; tiles:Tile[] };
export const safeJson=(v:unknown)=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
const textBytes=(s:string)=>{
  if(typeof TextEncoder!=='undefined')return new TextEncoder().encode(s);
  const result:number[]=[];
  for(const ch of s){const cp=ch.codePointAt(0)!;if(cp<128)result.push(cp);else if(cp<2048)result.push(192|(cp>>6),128|(cp&63));else if(cp<65536)result.push(224|(cp>>12),128|((cp>>6)&63),128|(cp&63));else result.push(240|(cp>>18),128|((cp>>12)&63),128|((cp>>6)&63),128|(cp&63));}
  return Uint8Array.from(result);
};
function cleanName(s:string){return s.replace(/[^a-zA-Z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50)||'tour';}
async function writeText(file:File,text:string){file.create({overwrite:true});await file.write(text);}
async function zipFiles(out:File,entries:{path:string;file:File}[]){
  if(entries.length>=65535)throw new Error('Too many files for ZIP.');
  out.create({overwrite:true});const dest=out.open();const central:Uint8Array[]=[];let offset=0;
  try {
    for(const e of entries){
      const size=e.file.size??0;if(size>=0xffffffff||offset+size>=0xffffffff)throw new Error('Export exceeds 4 GB ZIP limit.');
      const handle=e.file.open();let crc=0xffffffff;
      try{
        for(let n=0;n<size;){const b=await handle.readBytes(Math.min(1048576,size-n));if(!b.length)throw new Error('Incomplete export file.');crc=crcUpdate(crc,b);n+=b.length;}
        crc=(crc^0xffffffff)>>>0;
        const name=textBytes(e.path),local=zipLocal(name,size,crc);
        central.push(zipCentral(name,size,crc,offset));await dest.writeBytes(local);handle.offset=0;
        for(let n=0;n<size;){const b=await handle.readBytes(Math.min(1048576,size-n));if(!b.length)throw new Error('Incomplete export file.');await dest.writeBytes(b);n+=b.length;}
        offset+=local.length+size;
      }finally{handle.close();}
    }
    const start=offset;
    for(const b of central){await dest.writeBytes(b);offset+=b.length;}
    await dest.writeBytes(zipEnd(central.length,offset-start,start));
  }finally{dest.close();}
}
const marker={hotspots:[],opening:{yawDeg:0,pitchDeg:0,hfov:55}};
export const browserTemplate=()=>buildViewerHtml('__B360_IMAGE__',4096,2048,360,180,25000,marker).replace(JSON.stringify(marker),'__B360_TOUR_CONFIG__');
export const HTML_START='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Boring360 Tour</title><style>*{box-sizing:border-box}body{margin:0;background:#072c20;color:#f3f7ef;font:15px system-ui;display:flex;flex-direction:column;height:100dvh}header{padding:14px 18px;background:#0e5136;display:flex;gap:10px;align-items:center;flex-wrap:wrap}h1{font-size:18px;margin:0;flex:1}button,select{background:#175c40;color:white;border:1px solid #538267;border-radius:24px;padding:10px 14px;cursor:pointer;min-height:42px}#strip button{flex:none}button.active{background:#a6ea3f;color:#1b3324}#stage{flex:1;position:relative;min-height:180px}iframe{border:0;width:100%;height:100%;transition:opacity .2s}#status{position:absolute;top:12px;left:12px;pointer-events:none;background:#123e2d;padding:8px;border-radius:8px}#status:empty{display:none}#strip{display:flex;gap:7px;overflow:auto;padding:10px}#map{display:none;position:absolute;right:12px;top:12px;width:min(444px,calc(100% - 24px));height:min(330px,calc(100% - 24px));background:#082e24;border:1px solid #538267;border-radius:20px;box-shadow:0 12px 36px #0006;overflow:hidden}#map.show{display:block}#map svg{position:absolute;inset:0;width:100%;height:100%}#map button{position:absolute;transform:translate(-50%,-50%);padding:7px 9px;max-width:38%;overflow:hidden;text-overflow:ellipsis;white-space:normal;overflow-wrap:anywhere;font-size:13px;line-height:1.2;border-radius:14px;font-weight:600;box-shadow:0 2px 6px #0018}#note{white-space:pre-wrap;padding:10px 16px;display:none}.tools{display:flex;gap:6px;flex-wrap:wrap}</style><body><header><h1 id="title"></h1><select id="floors" aria-label="Floor"></select><div class="tools"><button id="returnRoom" class="active" hidden>↩ Return</button><button id="plan">Floor plan</button><button id="planet">Tiny planet</button><button id="reset">Reset</button></div></header><main id="stage"><iframe id="view" title="Interactive 360 room"></iframe><div id="status"></div><div id="map"></div></main><div id="note" role="status"></div><nav id="strip" aria-label="Rooms"></nav>';
export const HTML_RUN=String.raw`<script>
const data=JSON.parse(document.getElementById('tour-data').textContent), template=JSON.parse(document.getElementById('viewer-template').textContent);
const $=id=>document.getElementById(id), frame=$('view'), floors=$('floors'), strip=$('strip'), map=$('map');
let current=null, floorId=null, seq=0, planet=false, frameReady=false;
const getScene=id=>data.scenes.find(s=>s.id===id);
$('title').textContent=data.name;
data.floors.forEach(f=>{const o=document.createElement('option');o.value=f.id;o.textContent=f.name;floors.append(o);});
function roomButton(s,parent){const b=document.createElement('button');b.textContent=s.name;b.className=current===s.id?'active':'';b.onclick=()=>openRoom(s.id);parent.append(b);return b;}
function renderNavigation(){floors.value=floorId;strip.replaceChildren();map.replaceChildren();
 const rooms=data.scenes.filter(s=>s.floorId===floorId);
 const photo=document.getElementById('floor-'+floorId);map.style.backgroundImage=photo?'url(data:image/jpeg;base64,'+JSON.parse(photo.textContent)+')':'radial-gradient(#386852 1px, transparent 1px)';map.style.backgroundSize=photo?'100% 100%':'17px 17px';
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');map.append(svg);
 rooms.forEach(a=>a.hotspots.forEach(h=>{const b=rooms.find(r=>r.id===h.targetRoomId);if(!b)return;const l=document.createElementNS(svg.namespaceURI,'line');l.setAttribute('x1',a.x*100);l.setAttribute('y1',a.y*100);l.setAttribute('x2',b.x*100);l.setAttribute('y2',b.y*100);l.setAttribute('stroke','#a6ea3f');l.setAttribute('stroke-width','.6');svg.append(l);}));
 rooms.forEach(s=>{roomButton(s,strip);const b=roomButton(s,map);b.style.left='clamp(19%,'+(s.x*100)+'%,81%)';b.style.top='clamp(12%,'+(s.y*100)+'%,88%)';b.setAttribute('aria-label',s.name);b.onclick=()=>{map.classList.toggle('show',false);$('plan').textContent='Floor plan';openRoom(s.id);};});
}
const trail=[], returnRoom=$('returnRoom');
returnRoom.onclick=()=>{
 if(!trail.length)return;
 map.classList.toggle('show',false);
 $('plan').textContent='Floor plan';
 openRoom(trail.pop(),true);
};
async function openRoom(id,returning=false){
 const scene=getScene(id);if(!scene)return;
 if(current&&current!==id&&!returning)trail.push(current);
 const previous=getScene(trail[trail.length-1]);
 returnRoom.hidden=!previous;
 returnRoom.setAttribute('aria-label',previous?'Return to '+previous.name:'Return');
 const ticket=++seq;current=id;floorId=scene.floorId;planet=false;$('planet').textContent='Tiny planet';$('note').style.display='none';renderNavigation();
 // Once a room is showing, the open viewer walks into the next one with a cross-fade; it is only
 // rebuilt (blank, then load) the first time or after an error.
 const live=frameReady&&typeof frame.contentWindow?.__tourGoTo==='function';
 if(!live){$('status').textContent='Loading '+scene.name+'…';frame.style.opacity='0';frame.srcdoc='';frameReady=false;}
 try{
 const tiles=JSON.parse(document.getElementById('tiles-'+scene.id).textContent),canvas=document.createElement('canvas');canvas.width=scene.width;canvas.height=scene.height;const ctx=canvas.getContext('2d');
 for(let i=0;i<tiles.length;i++){const img=new Image();img.src='data:image/jpeg;base64,'+tiles[i];await img.decode();if(seq!==ticket)return;const t=scene.tiles[i];ctx.drawImage(img,t.x,t.y,t.width,t.height);}
 if(seq!==ticket)return;const url=canvas.toDataURL('image/jpeg',.93);canvas.width=canvas.height=1;
 if(live&&frame.contentWindow.__tourGoTo(url,{hotspots:scene.hotspots,opening:scene.opening}))return;
 frameReady=false;frame.style.opacity='0';
 const cfg=JSON.stringify({hotspots:scene.hotspots,opening:scene.opening}).replace(/</g,'\\u003c');
 frame.srcdoc=template.replace('"__B360_IMAGE__"',JSON.stringify(url)).replace('__B360_TOUR_CONFIG__',cfg);
 }catch(err){if(seq===ticket){$('status').textContent='Could not load this room. Select it again to retry.';frame.style.opacity='1';}}
}
window.addEventListener('message',e=>{if(e.source!==frame.contentWindow||!e.data||typeof e.data.type!=='string')return;const m=e.data;
 if(m.type==='loaded'||m.type==='roomLoaded'){frameReady=true;frame.style.opacity='1';$('status').textContent='';}
 if(m.type==='error'){frameReady=false;frame.style.opacity='1';$('status').textContent=m.message||'Viewer error';}
 if(m.type==='tourHotspot'){const h=getScene(current)?.hotspots.find(x=>x.id===m.id);if(!h)return;if(h.kind==='info'){$('note').textContent=h.label+': '+(h.text||'');$('note').style.display='block';}else openRoom(h.targetRoomId);}
});
floors.onchange=()=>{floorId=floors.value;renderNavigation();const room=data.scenes.find(s=>s.floorId===floorId);if(room)openRoom(room.id);};
$('plan').onclick=()=>{$('plan').textContent=map.classList.toggle('show')?'Close map':'Floor plan';};
$('planet').onclick=()=>{planet=!planet;$('planet').textContent=planet?'Sphere':'Tiny planet';frame.contentWindow?.__setTinyPlanet?.(planet);};
$('reset').onclick=()=>{planet=false;$('planet').textContent='Tiny planet';frame.contentWindow?.__tourSetView?.(getScene(current).opening);};
openRoom(data.startScene||data.scenes[0]?.id);
</script></body></html>`;
/** No external resources or account tokens are included. ZIP is a normal static hosting bundle;
 * index.html also runs as a standalone offline file, without CORS or a server. */
export async function exportTour(tour:Tour, scans:SavedPanoramaItem[], format:'html'|'zip', progress:(message:string)=>void):Promise<void>{
  if(Platform.OS==='web')throw new Error('Export is available in the installed Android/iOS app.');
  if(!tour.rooms.length)throw new Error('Add at least one room.');
  const missing=tour.rooms.find(r=>!scans.some(s=>s.id===r.scanId&&eligibleScan(s)));
  if(missing)throw new Error('Attach a full 360° scan to '+missing.name+' before exporting.');
  if(!await Sharing.isAvailableAsync())throw new Error('Sharing is not available on this device.');
  const dir=new Directory(Paths.cache,'tour-'+tour.id+'-'+Date.now());dir.create({intermediates:true});
  const html=new File(dir,format==='html'?cleanName(tour.name)+'.html':'index.html');html.create();
  const output=html.open();const scenes:Scene[]=[];const entries:{path:string;file:File}[]=[];
  try{
    await output.writeBytes(textBytes(HTML_START));
    await output.writeBytes(textBytes('<script type="application/json" id="viewer-template">'+safeJson(browserTemplate())+'</script>'));
    for(const [i,room] of tour.rooms.entries()){
      progress('Preparing room '+(i+1)+' of '+tour.rooms.length+' · '+room.name);
      const scan=scans.find(s=>s.id===room.scanId)!;
      const {directory:cache,manifest:cached}=await getTourTiles(scan);
      const sceneDir=new Directory(dir,'scenes',room.id);sceneDir.create({intermediates:true});
      const tiles:Tile[]=[];
      await output.writeBytes(textBytes('<script type="application/json" id="tiles-'+room.id+'">['));
      for(const t of cached.tiles){
        const path='scenes/'+room.id+'/'+t.name;
        const file=new File(sceneDir,t.name);await new File(cache,t.name).copy(file);
        const b64=await file.base64();
        await output.writeBytes(textBytes((tiles.length?',':'')+JSON.stringify(b64)));
        tiles.push({path,x:t.x,y:t.y,width:t.width,height:t.height});entries.push({path,file});
      }
      await output.writeBytes(textBytes(']</script>'));
      const tileManifest='scenes/'+room.id+'/manifest.json', manifest=new File(sceneDir,'manifest.json');
      const {scanId:_scan,captureDraftId:_draft,captureJobId:_job,...portable}=viewerRoom(tour,room);
      const scene:Scene={...portable,tileManifest,width:cached.width,height:cached.height,tiles};
      await writeText(manifest,JSON.stringify({projection:'equirectangular',columns:4,rows:2,width:cached.width,height:cached.height,tiles},null,2));
      entries.push({path:tileManifest,file:manifest});scenes.push(scene);
    }
    const floors=[];
    for(const f of tour.floors){
      let planPath:string|undefined;
      if(f.planUri&&new File(f.planUri).exists){
        const plans=new Directory(dir,'plans');if(!plans.exists)plans.create({intermediates:true});
        const name=f.id+'.jpg',file=new File(plans,name);await new File(f.planUri).copy(file);
        planPath='plans/'+name;entries.push({path:planPath,file});
        await output.writeBytes(textBytes('<script type="application/json" id="floor-'+f.id+'">'+JSON.stringify(await file.base64())+'</script>'));
      }
      floors.push({id:f.id,name:f.name,planPath});
    }
    const manifest={version:1,tourId:tour.id,name:tour.name,propertyType:tour.propertyType,startScene:tour.startRoomId||scenes[0].id,floors,scenes};
    await output.writeBytes(textBytes('<script id="tour-data" type="application/json">'+safeJson(manifest)+'</script>'+HTML_RUN));
    const json=new File(dir,'tour.json');await writeText(json,JSON.stringify(manifest,null,2));entries.push({path:'tour.json',file:json});
  }catch(e){output.close();dir.delete();throw e;}
  output.close();
  let result=html;
  if(format==='zip'){
    progress('Packaging web tour and tile manifests…');
    result=new File(Paths.cache,cleanName(tour.name)+'-'+Date.now()+'.zip');
    try{await zipFiles(result,[{path:'index.html',file:html},...entries]);}catch(e){if(result.exists)result.delete();dir.delete();throw e;}
  }
  try{await Sharing.shareAsync(result.uri,{mimeType:format==='zip'?'application/zip':'text/html',dialogTitle:'Export virtual tour'});}
  finally{if(format==='zip'){dir.delete();}else{new Directory(dir,'scenes').delete();const plans=new Directory(dir,'plans');if(plans.exists)plans.delete();const json=new File(dir,'tour.json');if(json.exists)json.delete();}}
}
