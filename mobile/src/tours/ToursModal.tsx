import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { renderAndRelease } from '../utils/imageManip';
import type { SavedPanoramaItem } from '../types';
import { newDraftId } from '../services/captureDrafts';
import { addFloor, addRoom, angle, createTour, eligibleScan, graphEdges, newId, PROPERTY_TYPES, reachableRooms, removeFloor, removeRooms, reorder, updateRoom, type Hotspot, type PropertyType, type Room, type Tour, type ViewAngle } from './model';
import { deleteTour, loadTours, saveTour } from './storage';
import { TourManual } from './TourManual';
import { TourIntro } from './TourIntro';
import { loadTourIntroSeen, saveTourIntroSeen } from '../services/firstRun';
import { FloorPlan } from './FloorPlan';
import { TourViewer } from './TourViewer';
import { exportTour } from './exportTour';

function Btn({label,onPress,primary=false,disabled=false,danger=false}: {label:string;onPress:()=>void;primary?:boolean;disabled?:boolean;danger?:boolean}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({pressed})=>[s.btn,primary&&s.primary,danger&&s.danger, (pressed||disabled)&&{opacity:.5}]}>
    <Text style={[s.btnText,primary&&{color:colors.accentInk},danger&&{color:colors.danger}]}>{label}</Text>
  </Pressable>;
}
function Field({label,value,onChange,placeholder}: {label:string;value:string;onChange:(v:string)=>void;placeholder?:string}) {
  return <View style={{gap:5}}><Text style={s.meta}>{label}</Text><TextInput style={s.input} placeholderTextColor={colors.textMuted} placeholder={placeholder||label} value={value} onChangeText={onChange} maxLength={label==='Information'?500:80}/></View>;
}
function NameForm({title,initial='',onSave,onCancel}: {title:string;initial?:string;onSave:(name:string)=>void;onCancel:()=>void}) {
  const [value,setValue]=useState(initial);
  return <View style={s.panel}><Field label={title} value={value} onChange={setValue}/><View style={s.row}><Btn label="Cancel" onPress={onCancel}/><Btn label="Save" primary disabled={!value.trim()} onPress={()=>onSave(value.trim())}/></View></View>;
}
function confirm(title:string,desc:string,action:()=>void){Alert.alert(title,desc,[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:action}]);}
type Form = 'floor'|'renameFloor'|'room'|'renameRoom'|'renameTour'|null;
export function ToursModal({visible,scans,captureDisabled,onClose,onCapture}: {
  visible:boolean; scans:SavedPanoramaItem[]; captureDisabled:boolean; onClose:()=>void; onCapture:(draftId:string)=>void;
}) {
  const insets=useSafeAreaInsets();
  const [manual,setManual]=useState<number|null>(null);
  const openManual=(topic:number)=>{Keyboard.dismiss();setManual(topic);};
  const [tours,setTours]=useState<Tour[]>([]);
  const [selected,setSelected]=useState<string|null>(null);
  const [floorId,setFloorId]=useState('');
  const [roomId,setRoomId]=useState('');
  const [newProperty,setNewProperty]=useState(false);
  const [name,setName]=useState('');
  const [kind,setKind]=useState<PropertyType>('Villa');
  const [form,setForm]=useState<Form>(null);
  const [picker,setPicker]=useState(false);
  const [page,setPage]=useState<'edit'|'hotspots'|'preview'>('edit');
  const [placing,setPlacing]=useState(false);
  const [hotspot,setHotspot]=useState<Hotspot|null>(null);
  const [showPlan,setShowPlan]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [exportMessage,setExportMessage]=useState('');
  const lock=useRef(false);
  const [loadError,setLoadError]=useState('');
  useEffect(()=>{
    if(!visible)return;
    let active=true;
    void (async()=>{
      await Promise.resolve();
      if(!active)return;
      setLoading(true);setLoadError('');
      try{const data=await loadTours();if(active)setTours(data);}
      catch(e){if(active)setLoadError(e instanceof Error?e.message:String(e));}
      finally{if(active)setLoading(false);}
    })();
    return()=>{active=false;};
  },[visible,scans.length]);
  // First visit: play the cartoon intro once.
  const [intro,setIntro]=useState(false);
  useEffect(()=>{
    if(!visible)return;
    let live=true;
    void loadTourIntroSeen().then(seen=>{if(live&&!seen)setIntro(true);});
    return()=>{live=false;};
  },[visible]);
  const closeIntro=(start:boolean)=>{setIntro(false);void saveTourIntroSeen();if(start){setSelected(null);setNewProperty(true);}};
  const tour=tours.find(t=>t.id===selected);
  const floor=tour?.floors.find(f=>f.id===floorId)||tour?.floors[0];
  const room=tour?.rooms.find(r=>r.id===roomId);
  const scan=room?scans.find(p=>p.id===room.scanId&&eligibleScan(p)):undefined;
  const available=scans.filter(eligibleScan);
  const roomScan=(r:Room)=>scans.find(p=>p.id===r.scanId&&eligibleScan(p));
  const commit=async(next:Tour)=>{
    if(lock.current)return false;lock.current=true;setBusy(true);
    try{const data=await saveTour(next);setTours(data);return true;}
    catch(e){Alert.alert('Not saved',e instanceof Error?e.message:'Could not save this tour.');return false;}
    finally{lock.current=false;setBusy(false);}
  };
  const change=(next:Tour)=>void commit(next);
  const open=(t:Tour)=>{setSelected(t.id);setFloorId(t.floors[0]?.id||'');setRoomId('');setForm(null);setPicker(false);setPage('edit');setShowPlan(false);setNewProperty(false);};
  const chooseRoom=(r:Room)=>{setRoomId(r.id);setFloorId(r.floorId);setForm(null);setPicker(false);setHotspot(null);setPlacing(false);};
  const chooseFloor=(id:string)=>{setFloorId(id);setRoomId('');setForm(null);setPicker(false);};
  const back=()=>{if(lock.current||exportMessage)return;if(page!=='edit'){setPage('edit');setPlacing(false);setHotspot(null);setShowPlan(false);}else if(picker){setPicker(false);}else if(form){setForm(null);}else if(selected){setSelected(null);setRoomId('');}else if(newProperty){setNewProperty(false);}else onClose();};
  const create=async()=>{if(!name.trim())return;const fresh=createTour(name,kind);if(await commit(fresh)){open(fresh);setName('');}};
  const startCapture=async()=>{
    if(!tour||!room||captureDisabled||lock.current)return;
    const draft=newDraftId();
    if(await commit(updateRoom(tour,room.id,{captureDraftId:draft,captureJobId:undefined})))onCapture(draft);
  };
  const preview=()=>{
    if(!tour)return;
    const first=tour.rooms.find(r=>r.id===tour.startRoomId&&roomScan(r))||tour.rooms.find(roomScan);
    if(!first){Alert.alert('No ready rooms','Attach a full 360° panorama to at least one room.');return;}
    chooseRoom(first);setPage('preview');setShowPlan(false);
  };
  const importPlan=async()=>{
    if(!tour||!floor||lock.current)return;
    try{
      const picked=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:.9,allowsMultipleSelection:false});
      if(picked.canceled||!picked.assets[0])return;
      const asset=picked.assets[0],dir=new Directory(Paths.document,'tour-plans');
      if(!dir.exists)dir.create({intermediates:true,idempotent:true});
      const resized=await renderAndRelease(ImageManipulator.manipulate(asset.uri).resize({width:Math.min(1600,asset.width||1600)}),img=>img.saveAsync({format:SaveFormat.JPEG,compress:.9}));
      const local=new File(resized.uri),target=new File(dir,tour.id+'-'+floor.id+'-'+newId()+'.jpg');
      await local.copy(target);try{local.delete();}catch{}
      const ok=await commit({...tour,floors:tour.floors.map(f=>f.id===floor.id?{...f,planUri:target.uri}:f)});
      if(!ok)target.delete();
      else if(floor.planUri)try{new File(floor.planUri).delete();}catch{}
    }catch(e){Alert.alert('Floor plan import failed',e instanceof Error?e.message:String(e));}
  };
  const runExport=async(format:'html'|'zip')=>{
    if(!tour||lock.current)return;
    lock.current=true;setBusy(true);setExportMessage('Preparing tour…');
    try{await exportTour(tour,scans,format,setExportMessage);}
    catch(e){Alert.alert('Export failed',e instanceof Error?e.message:'Unable to export the tour.');}
    finally{lock.current=false;setBusy(false);setExportMessage('');}
  };
  const getFloorName=(id:string)=>tour?.floors.find(f=>f.id===id)?.name||'Floor';
  const saveHotspot=async()=>{
    if(!tour||!room||!hotspot||!hotspot.label.trim())return;
    if(hotspot.kind!=='info'&&(!hotspot.targetRoomId||hotspot.targetRoomId===room.id||!tour.rooms.some(r=>r.id===hotspot.targetRoomId)))return;
    if(hotspot.kind==='info'&&!hotspot.text?.trim())return;
    const h={...hotspot,label:hotspot.label.trim(),targetRoomId:hotspot.kind==='info'?undefined:hotspot.targetRoomId,text:hotspot.kind==='info'?hotspot.text?.trim():undefined};
    if(await commit(updateRoom(tour,room.id,{hotspots:[...room.hotspots.filter(x=>x.id!==h.id),h]}))){setHotspot(null);setPlacing(false);}
  };
  const hotspotTap=(h:Hotspot)=>{
    if(page==='hotspots'){setHotspot(h);setPlacing(false);return;}
    if(h.kind==='info'){Alert.alert(h.label,h.text||'');return;}
    const target=tour?.rooms.find(r=>r.id===h.targetRoomId);
    if(!target||!roomScan(target)){Alert.alert('Room unavailable','This room’s scan is missing. Reattach it in the editor.');return;}
    chooseRoom(target);
  };
  const place=(a:ViewAngle)=>{setPlacing(false);setHotspot(h=>h?{...h,...a}:{...a,id:newId(),kind:'room',label:'',targetRoomId:undefined});};
  const readyCount=tour?.rooms.filter(roomScan).length||0;
  const disconnected=tour&&tour.startRoomId?tour.rooms.filter(r=>!reachableRooms(tour,tour.startRoomId!).has(r.id)).length:0;
  const title=page==='hotspots'?'Navigation hotspots':page==='preview'?tour?.name||'Preview':tour?.name||'Virtual tours';
  const floorTabs=tour?<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{tour.floors.map(f=><Pressable key={f.id} onPress={()=>{
    if(page==='preview'){const next=tour.rooms.find(r=>r.floorId===f.id&&roomScan(r));if(next)chooseRoom(next);else Alert.alert('No ready room on this floor');}else chooseFloor(f.id);
  }} style={[s.chip,f.id===floor?.id&&s.chipOn]}><Text style={[s.btnText,f.id===floor?.id&&{color:colors.accentInk}]}>{f.name}</Text></Pressable>)}</ScrollView>:null;
  if(!visible)return null;
  return <Modal visible={visible} animationType="slide" onRequestClose={back} presentationStyle="fullScreen" statusBarTranslucent>
    <View style={[s.root,{paddingTop:insets.top+6,paddingBottom:Math.max(10,insets.bottom)}]}>
      <View style={s.header}><Pressable accessibilityLabel="Back" onPress={back} hitSlop={12}><Ionicons name="arrow-back" size={24} color={colors.textPrimary}/></Pressable><Text numberOfLines={1} style={s.title}>{title}</Text>{busy?<ActivityIndicator color={colors.accent}/>:null}
        <Btn label="Help" onPress={()=>openManual(page==='preview'?8:page==='hotspots'?5:!tour?0:!room?2:!scan?3:5)}/>
      </View>
      {manual!==null?<TourManual initial={manual} close={()=>setManual(null)}/>:null}
      {intro?<TourIntro onDone={closeIntro}/>:null}
      {loadError?<View style={s.content}><Text style={s.error}>{loadError}</Text><Btn label="Close" onPress={onClose}/></View>:loading?<ActivityIndicator style={{margin:20}} color={colors.accent}/>:null}
      {!loadError&&!loading&&page!=='edit'&&tour&&room?<>
        <Text style={[s.meta,{paddingHorizontal:16,paddingBottom:8}]}>{getFloorName(room.floorId)} · {room.name}</Text>
        <TourViewer room={room} scan={scan} editing={page==='hotspots'} placing={placing} onPlace={place}
          onOpening={a=>{change(updateRoom(tour,room.id,{opening:angle(a)}));}} onHotspot={hotspotTap}/>
        {page==='preview'?<View style={{padding:12,gap:8}}>
          <View style={s.row}><Btn label={showPlan?'Hide floor plan':'Floor plan'} onPress={()=>setShowPlan(v=>!v)}/><Text style={s.meta}>Choose a room or tap a hotspot</Text></View>
          {floorTabs}
          {showPlan&&floor?<FloorPlan tour={tour} floorId={floor.id} current={room.id} onRoom={r=>roomScan(r)?chooseRoom(r):Alert.alert('Room scan missing')}/>:null}
          <ScrollView horizontal contentContainerStyle={s.chips}>{tour.rooms.filter(r=>r.floorId===floor?.id).map(r=><Pressable key={r.id} disabled={!roomScan(r)} onPress={()=>chooseRoom(r)} style={[s.roomStrip,r.id===room.id&&s.selected]}>{roomScan(r)?<Image source={{uri:roomScan(r)!.thumbnailUri}} style={s.stripImage}/>:null}<Text style={s.btnText} numberOfLines={1}>{r.name}</Text></Pressable>)}</ScrollView>
        </View>:<ScrollView style={{maxHeight:hotspot?300:155}} contentContainerStyle={{padding:12,gap:8}} keyboardShouldPersistTaps="handled">
          <View style={s.row}><Btn label={placing?'Cancel placement':'+ Place hotspot'} primary onPress={()=>{setHotspot(null);setPlacing(v=>!v);}} disabled={busy}/><Text style={s.meta}>{placing?'Tap the doorway or point in the panorama.':'Tap a hotspot to edit.'}</Text></View>
          {hotspot?<View style={s.panel}>
            <Text style={s.meta}>{hotspot.yawDeg.toFixed(1)}° yaw · {hotspot.pitchDeg.toFixed(1)}° pitch</Text>
            <View style={s.row}>{(['room','stairs','info'] as const).map(k=><Btn key={k} label={k==='room'?'Door':k==='stairs'?'Stair':'Info'} primary={hotspot.kind===k} onPress={()=>setHotspot({...hotspot,kind:k})}/>)}</View>
            {hotspot.kind==='info'?<Field label="Information" value={hotspot.text||''} onChange={v=>setHotspot({...hotspot,text:v})}/>:<><Text style={s.meta}>Destination room</Text><ScrollView horizontal contentContainerStyle={s.chips}>{tour.rooms.filter(r=>r.id!==room.id).map(r=><Btn key={r.id} label={r.name+' · '+getFloorName(r.floorId)} primary={hotspot.targetRoomId===r.id} onPress={()=>setHotspot({...hotspot,targetRoomId:r.id,label:hotspot.label||r.name})}/>)}</ScrollView></>}
            <Field label="Label" value={hotspot.label} onChange={v=>setHotspot({...hotspot,label:v})}/>
            <View style={s.row}><Btn label="Move point" onPress={()=>setPlacing(true)}/><Btn label="Cancel" onPress={()=>{setHotspot(null);setPlacing(false);}}/><Btn label="Save" primary disabled={busy||!hotspot.label.trim()||(hotspot.kind==='info'?!hotspot.text?.trim():!hotspot.targetRoomId)} onPress={()=>void saveHotspot()}/></View>
            {room.hotspots.some(h=>h.id===hotspot.id)?<Btn danger label="Delete hotspot" onPress={()=>{change(updateRoom(tour,room.id,{hotspots:room.hotspots.filter(h=>h.id!==hotspot.id)}));setHotspot(null);setPlacing(false);}}/>:null}
          </View>:<ScrollView horizontal contentContainerStyle={s.chips}>{room.hotspots.map(h=><Btn key={h.id} label={h.label} onPress={()=>setHotspot(h)}/>)}</ScrollView>}
        </ScrollView>}
      </>:!loadError&&!loading?<ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!tour?<>
          <Text style={s.heading}>Your properties</Text><Text style={s.meta}>Create connected room-by-room 360° experiences.</Text>
          <Pressable accessibilityRole="button" onPress={()=>openManual(0)} style={s.listItem}>
            <Ionicons name="book-outline" color={colors.accent} size={23}/>
            <Text style={[s.itemTitle,{flex:1}]}>Virtual tour user manual</Text>
            <Ionicons name="chevron-forward" color={colors.textSecondary} size={19}/>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={()=>{Keyboard.dismiss();setIntro(true);}} style={s.listItem}>
            <Ionicons name="play-circle-outline" color={colors.accent} size={23}/>
            <Text style={[s.itemTitle,{flex:1}]}>How virtual tours work</Text>
            <Ionicons name="chevron-forward" color={colors.textSecondary} size={19}/>
          </Pressable>
          <Btn primary label="+ Create property" onPress={()=>setNewProperty(true)}/>
          {newProperty?<View style={s.panel}><Field label="Property name" value={name} onChange={setName} placeholder="Sky Garden Villa"/><Text style={s.meta}>Property type</Text><View style={s.row}>{PROPERTY_TYPES.map(k=><Btn key={k} label={k} primary={kind===k} onPress={()=>setKind(k)}/>)}</View><Btn primary label="Create tour" disabled={!name.trim()||busy} onPress={()=>void create()}/></View>:null}
          {tours.map(t=><Pressable key={t.id} style={s.listItem} onPress={()=>open(t)}>
            {t.rooms.map(roomScan).find(Boolean)?<Image style={s.thumb} source={{uri:t.rooms.map(roomScan).find(Boolean)!.thumbnailUri}}/>:<View style={s.icon}><Ionicons name="business-outline" size={24} color={colors.accent}/></View>}<View style={{flex:1,gap:4}}><Text style={s.itemTitle}>{t.name}</Text><Text style={s.meta}>{t.propertyType} · {t.floors.length} floors · {t.rooms.length} rooms</Text></View><Ionicons name="chevron-forward" size={20} color={colors.textSecondary}/>
          </Pressable>)}
          {!tours.length&&!newProperty?<Text style={s.meta}>No tours yet. Create a property to begin.</Text>:null}
        </>:<>
          <Text style={s.meta}>{tour.propertyType} · {tour.floors.length} floors · {readyCount}/{tour.rooms.length} rooms ready</Text>
          <View style={s.row}><Btn label="Preview tour" primary disabled={!readyCount||busy} onPress={preview}/><Btn label="Rename property" onPress={()=>setForm('renameTour')}/><Btn label="Delete" danger disabled={busy} onPress={()=>confirm('Delete property?','The original scans stay in your Library.',()=>{void deleteTour(tour.id).then(d=>{setTours(d);setSelected(null);}).catch(e=>Alert.alert('Not deleted',String(e)));})}/></View>
          {form==='renameTour'?<NameForm title="Property name" initial={tour.name} onCancel={()=>setForm(null)} onSave={v=>{change({...tour,name:v});setForm(null);}}/>:null}
          <Text style={s.heading}>Floors</Text>{floorTabs}
          <View style={s.row}><Btn label="+ Floor" onPress={()=>setForm('floor')}/>{floor?<><Btn label="Rename" onPress={()=>setForm('renameFloor')}/><Btn label="Move up" onPress={()=>change({...tour,floors:reorder(tour.floors,floor.id,-1)})}/><Btn label="Move down" onPress={()=>change({...tour,floors:reorder(tour.floors,floor.id,1)})}/><Btn danger label="Delete floor" disabled={tour.floors.length<2||busy} onPress={()=>confirm('Delete floor?','Rooms and their links will be removed from this tour, not the Library.',()=>{change(removeFloor(tour,floor.id));setRoomId('');setFloorId('');})}/></>:null}</View>
          {form==='floor'||form==='renameFloor'?<NameForm key={form} title="Floor name" initial={form==='renameFloor'?floor?.name:tour.floors.length===1?'First Floor':''} onCancel={()=>setForm(null)} onSave={v=>{if(form==='floor'){const next=addFloor(tour,v);void commit(next).then(ok=>{if(ok)chooseFloor(next.floors[next.floors.length-1]!.id);});}else if(floor)change({...tour,floors:tour.floors.map(f=>f.id===floor.id?{...f,name:v}:f)});setForm(null);}}/>:null}
          <View style={s.between}><Text style={s.heading}>{floor?.name||'Rooms'}</Text><Btn label="+ Room" primary onPress={()=>setForm('room')}/></View>
          {form==='room'&&floor?<NameForm title="Room name" onCancel={()=>setForm(null)} onSave={v=>{const next=addRoom(tour,floor.id,v);void commit(next).then(ok=>{if(ok)chooseRoom(next.rooms[next.rooms.length-1]!);});setForm(null);}}/>:null}
          {tour.rooms.filter(r=>r.floorId===floor?.id).map(r=>{const pano=roomScan(r);return <Pressable key={r.id} style={[s.listItem,r.id===roomId&&s.selected]} onPress={()=>chooseRoom(r)}>
            {pano?<Image source={{uri:pano.thumbnailUri}} style={s.thumb}/>:<View style={s.icon}><Ionicons name="camera-outline" color={colors.textSecondary} size={22}/></View>}
            <View style={{flex:1,gap:4}}><Text style={s.itemTitle}>{r.name}{r.id===tour.startRoomId?' · Start':''}</Text><Text style={pano?s.meta:s.warn}>{pano?pano.qualityLabel+' · '+r.hotspots.length+' hotspots':r.scanId?'Scan missing':r.captureDraftId?'Capture pending · pick saved scan if needed':'Needs capture'}</Text></View><Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/></Pressable>;})}
          {room&&room.floorId===floor?.id?<View style={s.panel}>
            <Text style={s.itemTitle}>{room.name}</Text><Text style={s.meta}>{scan?'Full 360° attached':room.scanId?'Scan deleted or unavailable':'Capture or select a saved 360°'}</Text>
            <View style={s.row}><Btn label={scan?'Recapture':'Capture room'} primary disabled={captureDisabled||busy} onPress={()=>void startCapture()}/><Btn label="Choose from Library" disabled={busy} onPress={()=>setPicker(v=>!v)}/></View>
            {picker?<View style={{gap:8}}>{available.length===0?<Text style={s.meta}>No full 360° scans. Capture and stitch a room first.</Text>:available.map(p=><Pressable key={p.id} style={s.listItem} onPress={()=>{change(updateRoom(tour,room.id,{scanId:p.id,captureDraftId:undefined,captureJobId:undefined}));setPicker(false);}}><Image source={{uri:p.thumbnailUri}} style={s.thumb}/><View style={{flex:1}}><Text style={s.itemTitle}>{p.title}</Text><Text style={s.meta}>{p.qualityLabel} · {new Date(p.createdAt).toLocaleDateString()}</Text></View><Ionicons name="add-circle-outline" size={23} color={colors.accent}/></Pressable>)}</View>:null}
            <View style={s.row}><Btn label="Navigation hotspots" primary disabled={!scan||busy} onPress={()=>{setPage('hotspots');setPlacing(false);setHotspot(null);}}/><Btn label="Set as start" disabled={busy||room.id===tour.startRoomId} onPress={()=>change({...tour,startRoomId:room.id})}/></View>
            <View style={s.row}><Btn label="Rename room" onPress={()=>setForm('renameRoom')}/><Btn label="↑" onPress={()=>change({...tour,rooms:reorder(tour.rooms,room.id,-1)})}/><Btn label="↓" onPress={()=>change({...tour,rooms:reorder(tour.rooms,room.id,1)})}/><Btn label="Remove room" danger onPress={()=>confirm('Remove room?','The scan stays in the Library. Links to this room are removed.',()=>{change(removeRooms(tour,[room.id]));setRoomId('');})}/></View>
            {form==='renameRoom'?<NameForm title="Room name" initial={room.name} onCancel={()=>setForm(null)} onSave={v=>{change(updateRoom(tour,room.id,{name:v}));setForm(null);}}/>:null}
            <Text style={s.meta}>Move room to floor</Text><ScrollView horizontal contentContainerStyle={s.chips}>{tour.floors.filter(f=>f.id!==room.floorId).map(f=><Btn key={f.id} label={f.name} onPress={()=>{change(updateRoom(tour,room.id,{floorId:f.id}));setFloorId(f.id);}}/>)}</ScrollView>
          </View>:null}
          <Text style={s.heading}>Interactive floor plan</Text><Text style={s.meta}>Import a floor plan or use the grid. Select a room, then tap the plan to position it. Lines show navigation links.</Text>
          {floor?<View style={s.row}><Btn label={floor.planUri?'Replace floor plan':'Import floor plan image'} disabled={busy} onPress={()=>void importPlan()}/>{floor.planUri?<Btn label="Remove image" onPress={()=>{const uri=floor.planUri;void commit({...tour,floors:tour.floors.map(f=>f.id===floor.id?{...f,planUri:undefined}:f)}).then(ok=>{if(ok&&uri)try{new File(uri).delete();}catch{}});}}/>:null}</View>:null}
          {floor?<FloorPlan tour={tour} floorId={floor.id} current={roomId} onRoom={chooseRoom} onPosition={room&&room.floorId===floor.id&&!busy?(x,y)=>change(updateRoom(tour,room.id,{x,y})):undefined}/>:null}
          <Text style={s.heading}>Room connections</Text>
          {graphEdges(tour).length?graphEdges(tour).map((e,i)=>{const a=tour.rooms.find(r=>r.id===e.from)!,b=tour.rooms.find(r=>r.id===e.to)!;return <Text key={i} style={s.meta}>{a.name} ({getFloorName(a.floorId)}) → {b.name} ({getFloorName(b.floorId)}){e.kind==='stairs'?' · Stair':''}</Text>;}):<Text style={s.meta}>Connect rooms by placing door or stair hotspots.</Text>}
          {disconnected>0?<Text style={s.warn}>{disconnected} room(s) are not reachable by hotspots from the opening room. Guests can still use the room list.</Text>:null}
          <Text style={s.heading}>Export & publish</Text><Text style={s.meta}>HTML opens offline. ZIP includes the web viewer, tour.json and eight JPEG tiles for each room. Upload the ZIP contents to your static web host to publish a link.</Text>
          {exportMessage?<View style={s.row}><ActivityIndicator color={colors.accent}/><Text style={s.meta}>{exportMessage}</Text></View>:null}
          <View style={s.row}><Btn label="Export offline HTML" primary disabled={busy||!tour.rooms.length||readyCount!==tour.rooms.length} onPress={()=>void runExport('html')}/><Btn label="Export web ZIP" disabled={busy||!tour.rooms.length||readyCount!==tour.rooms.length} onPress={()=>void runExport('zip')}/></View>
        </>}
      </ScrollView>:null}
    </View>
  </Modal>;
}
const s=StyleSheet.create({
  root:{flex:1,backgroundColor:colors.canvas},header:{paddingHorizontal:16,paddingVertical:12,flexDirection:'row',alignItems:'center',gap:12,borderBottomWidth:1,borderBottomColor:colors.borderStrong},
  title:{fontSize:22,color:colors.textPrimary,fontWeight:'700',flex:1},content:{padding:16,gap:12,paddingBottom:40},heading:{fontSize:19,color:colors.textPrimary,fontWeight:'700',marginTop:7},
  meta:{color:colors.textSecondary,fontSize:13,flexShrink:1},warn:{color:colors.warn,fontSize:13,flexShrink:1},error:{color:colors.danger,fontSize:14},
  row:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},between:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:10},
  btn:{minHeight:40,justifyContent:'center',paddingHorizontal:12,paddingVertical:9,borderRadius:10,borderWidth:1,borderColor:colors.borderStrong,backgroundColor:colors.elevated},
  primary:{backgroundColor:colors.accent,borderColor:colors.accent},danger:{backgroundColor:colors.dangerTint,borderColor:colors.dangerBorder},btnText:{color:colors.textPrimary,fontSize:13,fontWeight:'700'},
  panel:{padding:12,gap:10,borderRadius:12,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.borderStrong},
  input:{color:colors.textPrimary,backgroundColor:colors.canvas,borderWidth:1,borderColor:colors.borderStrong,borderRadius:8,padding:10,fontSize:15},
  listItem:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:10,paddingHorizontal:8,borderBottomWidth:1,borderBottomColor:colors.borderStrong,borderRadius:8},
  selected:{backgroundColor:colors.accentTint,borderColor:colors.accent,borderWidth:1},icon:{width:58,height:54,alignItems:'center',justifyContent:'center',backgroundColor:colors.panel,borderRadius:10},
  thumb:{width:82,height:52,borderRadius:8,backgroundColor:colors.elevated},itemTitle:{fontSize:16,color:colors.textPrimary,fontWeight:'600'},
  chips:{gap:8,paddingVertical:4,alignItems:'center'},chip:{borderRadius:11,paddingHorizontal:12,paddingVertical:10,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.borderStrong},chipOn:{backgroundColor:colors.accent},
  roomStrip:{width:104,padding:5,gap:4,borderRadius:10,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.borderStrong},stripImage:{width:92,height:50,borderRadius:6},
});
