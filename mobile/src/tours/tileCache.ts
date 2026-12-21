import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { renderAndRelease } from '../utils/imageManip';
import type { SavedPanoramaItem } from '../types';

export type CachedTile = { name:string; x:number; y:number; width:number; height:number };
type TileManifest = { width:number; height:number; tiles:CachedTile[] };
const pending = new Map<string,Promise<{directory:Directory;manifest:TileManifest}>>();
/** Real 4x2 JPEG tile pyramid base (up to 4096px). Only loaded/generated for the room being
 * processed; the original panorama and the existing single-scan export are not modified. */
export function getTourTiles(scan:SavedPanoramaItem):Promise<{directory:Directory;manifest:TileManifest}>{
  const key=scan.id.replace(/[^a-zA-Z0-9_-]/g,'_');
  const previous=pending.get(key);if(previous)return previous;
  const job=makeTiles(scan,key).finally(()=>pending.delete(key));pending.set(key,job);return job;
}
async function makeTiles(scan:SavedPanoramaItem,key:string){
  const directory=new Directory(Paths.cache,'tour_tiles_v1',key);
  if(!directory.exists)directory.create({intermediates:true,idempotent:true});
  const file=new File(directory,'manifest.json');
  try{
    if(file.exists){
      const manifest=JSON.parse(await file.text()) as TileManifest;
      if(manifest.width>0&&manifest.height>0&&manifest.tiles.length===8&&manifest.tiles.every(t=>new File(directory,t.name).exists))return {directory,manifest};
    }
  }catch{/* incomplete cache: rebuild */}
  if(file.exists)file.delete();
  const source=scan.fileUri4k||scan.fileUri;
  const scaled=await renderAndRelease(ImageManipulator.manipulate(source).resize({width:Math.min(4096,scan.fileUri4k?4096:scan.width||4096)}),async img=>({width:img.width,height:img.height,uri:(await img.saveAsync({format:SaveFormat.JPEG,compress:.92})).uri}));
  const tiles:CachedTile[]=[];
  try{
    for(let row=0;row<2;row++)for(let col=0;col<4;col++){
      const x=Math.floor(col*scaled.width/4),y=Math.floor(row*scaled.height/2),width=Math.floor((col+1)*scaled.width/4)-x,height=Math.floor((row+1)*scaled.height/2)-y;
      const name='tile-'+row+'-'+col+'.jpg';
      const tile=await renderAndRelease(ImageManipulator.manipulate(scaled.uri).crop({originX:x,originY:y,width,height}),img=>img.saveAsync({format:SaveFormat.JPEG,compress:.9}));
      const local=new File(tile.uri),target=new File(directory,name);
      if(target.exists)target.delete();
      try{await local.copy(target);}finally{try{local.delete();}catch{}}
      tiles.push({name,x,y,width,height});
    }
  }finally{try{new File(scaled.uri).delete();}catch{}}
  const manifest={width:scaled.width,height:scaled.height,tiles};
  file.create();await file.write(JSON.stringify(manifest));
  return {directory,manifest};
}
