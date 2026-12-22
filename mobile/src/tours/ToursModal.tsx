import { MarkerIcon, RoomIconPicker } from './MarkerIcon';
import type { RoomIcon } from './markerIcons';
import { PlanEditor } from './PlanEditor';
import { LinkEditor } from './LinkEditor';
import { CheckPanel, Sections, Switcher, Connections, GuestStrip, t, type Section } from './TourPanels';
import { RouteMap } from './RouteMap';
import { Action, EmptyFloor, e } from './EditorControls';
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
import { viewerRoom, floorArrowUsage, arrowDestinations, addFloor, addRoom, angle, createTour, eligibleScan, newId, PROPERTY_TYPES, removeFloor, removeRooms, reorder, updateRoom, type Hotspot, type PropertyType, type Room, type Tour, type ViewAngle } from './model';
import { deleteTour, loadTours, saveTour, saveFloorPlan } from './storage';
import { PropertyList } from './PropertyList';
import { PillButton } from '../components/ui';
import { TourManual } from './TourManual';
import { TourIntro } from './TourIntro';
import { loadTourIntroSeen, saveTourIntroSeen } from '../services/firstRun';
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
function NameForm({title,initial='',roomIcon,onSave,onCancel}: {title:string;initial?:string;roomIcon?:RoomIcon;onSave:(name:string,icon:RoomIcon)=>void;onCancel:()=>void}) {
  const [value,setValue]=useState(initial);
  const [icon,setIcon]=useState<RoomIcon>(roomIcon??'door');
  return <View style={s.panel}><Field label={title} value={value} onChange={setValue}/>
    {roomIcon&&<RoomIconPicker value={icon} onChange={setIcon}/>}
    <View style={s.row}><Btn label="Cancel" onPress={onCancel}/><Btn label="Save" primary disabled={!value.trim()} onPress={()=>onSave(value.trim(),icon)}/></View></View>;
}
function confirm(title:string,desc:string,action:()=>void){Alert.alert(title,desc,[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:action}]);}
type Form = 'floor'|'renameFloor'|'room'|'renameRoom'|'renameTour'|null;
export function ToursModal({visible,scans,captureDisabled,onClose,onCapture}: {
  visible:boolean; scans:SavedPanoramaItem[]; captureDisabled:boolean; onClose:()=>void; onCapture:(draftId:string)=>void;
}) {
  const insets=useSafeAreaInsets();
  const [manual,setManual]=useState<number|null>(null);
  const openManual=(topic:number)=>{Keyboard.dismiss();setManual(topic);};
  const [section,setSection]=useState<Section>('Rooms');
  const [plan,setPlan]=useState(false);
  const [menu,setMenu]=useState<'property'|'floor'|null>(null);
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
  const [notice, setNotice] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const notify = (text: string) => {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = setTimeout(()=>setNotice(''), 2200);
  };
  const [placing,setPlacing]=useState(false);
  const [hotspot,setHotspot]=useState<Hotspot|null>(null);
  const [trail,setTrail]=useState<string[]>([]);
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
  const commit=async(next:Tour,planFloorId?:string)=>{
    if(lock.current)return false;lock.current=true;setBusy(true);
    try{const data=planFloorId?await saveFloorPlan(next,planFloorId):await saveTour(next);setTours(data);return true;}
    catch(e){Alert.alert('Not saved',e instanceof Error?e.message:'Could not save this tour.');return false;}
    finally{lock.current=false;setBusy(false);}
  };
  const change=(next:Tour)=>void commit(next);
  const open=(t:Tour)=>{setSection('Rooms');setPlan(false);setMenu(null);setSelected(t.id);setFloorId(t.floors[0]?.id||'');setRoomId('');setForm(null);setPicker(false);setPage('edit');setShowPlan(false);setNewProperty(false);};
  const chooseRoom=(r:Room)=>{setRoomId(r.id);setFloorId(r.floorId);setForm(null);setPicker(false);setHotspot(null);setPlacing(false);};
  const chooseFloor=(id:string)=>{setMenu(null);setFloorId(id);setRoomId('');setForm(null);setPicker(false);};
  const back=()=>{if(lock.current||exportMessage)return;if(page==='hotspots'&&hotspot){if(placing)setPlacing(false);else setHotspot(null);return;}setNotice('');if(showPlan){setShowPlan(false);return;}if(page!=='edit'){setPage('edit');setPlacing(false);setHotspot(null);setShowPlan(false);setPlan(false);}else if(picker){setPicker(false);}else if(form){setForm(null);}else if(menu){setMenu(null);}else if(plan){setPlan(false);}else if(section!=='Rooms'){setSection('Rooms');setRoomId('');}else if(selected){setSelected(null);setRoomId('');}else if(newProperty){setNewProperty(false);}else onClose();};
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
    setTrail([]);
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
      return target.uri;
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
    if(hotspot.kind!=='info'&&!arrowDestinations(tour,room,hotspot.id).some(r=>r.id===hotspot.targetRoomId)){
      Alert.alert('Arrow unavailable','Choose a room that is not already linked.');
      return;
    }
    if(hotspot.kind==='info'&&!hotspot.text?.trim())return;
    const h={...hotspot,label:hotspot.label.trim(),targetRoomId:hotspot.kind==='info'?undefined:hotspot.targetRoomId,text:hotspot.kind==='info'?hotspot.text?.trim():undefined};
    if(await commit(updateRoom(tour,room.id,{hotspots:[...room.hotspots.filter(x=>x.id!==h.id),h]}))){notify(h.kind==='info'?'Note saved':'Arrow saved');setHotspot(null);setPlacing(false);}
  };
  // Keep preview history separate from the editor and saved hotspots.
  const previous=tour?.rooms.find(r=>r.id===trail[trail.length-1]&&roomScan(r));
  const visit=(next:Room)=>{
    if(!room||next.id===room.id)return;
    setTrail(ids=>[...ids,room.id]);
    chooseRoom(next);
  };
  const returnToRoom=()=>{
    if(!previous)return;
    setTrail(ids=>ids.slice(0,-1));
    chooseRoom(previous);
  };
  const hotspotTap=(h:Hotspot)=>{
    if(page==='hotspots'){if(hotspot||lock.current)return;setNotice('');setHotspot(h);setPlacing(false);return;}
    if(h.kind==='info'){Alert.alert(h.label,h.text||'');return;}
    const target=tour?.rooms.find(r=>r.id===h.targetRoomId);
    if(!target||!roomScan(target)){Alert.alert('Room unavailable','This room’s scan is missing. Reattach it in the editor.');return;}
    visit(target);
  };
  const usage=page==='hotspots'&&tour&&room?floorArrowUsage(tour,room.floorId):null;
  const canAddArrow=!!(page==='hotspots'&&tour&&room&&arrowDestinations(tour,room).length);
  const place=(a:ViewAngle)=>{
    if(lock.current)return;
    setNotice('');
    setPlacing(false);
    setHotspot(h=>h?{...h,...a}:{...a,id:newId(),kind:canAddArrow?'room':'info',label:''});
  };
  const floorRooms=tour?.rooms.filter(r=>r.floorId===floor?.id)||[];
  const previewRoom=page==='preview'&&room&&tour
    ? {...room,hotspots:room.hotspots.filter(h=>h.kind==='info'||tour.rooms.some(r=>r.id===h.targetRoomId&&roomScan(r)))}
    : page==='hotspots'&&room&&hotspot
      ? {...room,hotspots:placing?[]:[{...hotspot,label:hotspot.label||(hotspot.kind==='info'?'New note':'New arrow')}]}
      : room;
  // previewRoom owns a filtered copy. Never add the return link to the saved tour.
  const returnId = 'preview-return-' + room?.id;
  if (page==='preview' && previewRoom && previous) {
    const backLink = {
      ...previewRoom.opening, id:returnId, kind:'room' as const, previewReturn:true,
      label:'Return to ' + previous.name, targetRoomId:previous.id,
    };
    previewRoom.hotspots.push(backLink);
  }
  const readyCount=tour?.rooms.filter(roomScan).length||0;
  const focus=floorRooms.find(r=>r.id===roomId) || floorRooms.find(r=>r.id===tour?.startRoomId) || floorRooms[0];
  const switchSection=(key:Section)=>{if(key===section)return;setSection(key);setMenu(null);setForm(null);setPicker(false);setPlan(false);if(key==='Rooms')setRoomId('');};
  const editRoom=(target:Room,link=true)=>{
    chooseRoom(target);
    if(link&&roomScan(target))setPage('hotspots');
    else {setSection('Rooms');setPlan(false);}
  };
  const title=page==='hotspots'?'Add navigation':page==='preview'?tour?.name||'Preview':tour?.name||(newProperty?'New property':'Virtual tours');
  const floorTabs=tour?<ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>{tour.floors.map(f=><Pressable key={f.id} onPress={()=>{
    if(page==='preview'){const next=tour.rooms.find(r=>r.floorId===f.id&&roomScan(r));if(next)visit(next);else Alert.alert('No ready room on this floor');}else chooseFloor(f.id);
  }} accessibilityRole="tab" accessibilityState={{selected:f.id===floor?.id}} style={[s.chip,{minHeight:44,justifyContent:"center",borderRadius:22},f.id===floor?.id&&s.chipOn]}><Text style={[s.btnText,f.id===floor?.id&&{color:colors.accentInk}]}>{f.name}</Text></Pressable>)}</ScrollView>:null;
  if(!visible)return null;
  if(plan && tour && floor && section==='Connect' && page==='edit') {
    return <PlanEditor key={floor.id} tour={tour} floor={floor} initial={focus?.id} insets={insets}
      save={next=>commit(next,floor.id)} close={()=>setPlan(false)} pickImage={importPlan}
      removeImage={uri=>{try{new File(uri).delete();}catch{/* Best-effort cleanup after save or discard. */}}}/>;
  }
  return <Modal visible={visible} animationType="slide" onRequestClose={back} presentationStyle="fullScreen" statusBarTranslucent>
    <View style={[s.root,{paddingTop:insets.top+6,paddingBottom:Math.max(10,insets.bottom)}]}>
      <View style={s.header}><Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={12}><Ionicons name="arrow-back" size={24} color={colors.textPrimary}/></Pressable><View style={{flex:1,gap:3}}>
          <Text numberOfLines={1} style={{fontSize:21,fontWeight:'700',color:colors.textPrimary}}>{title}</Text>
          {room&&page==='hotspots'&&<Text numberOfLines={1} style={s.meta}>{room.name} · {getFloorName(room.floorId)}</Text>}
          {tour&&page==='edit'&&<Text style={s.meta}>{tour.propertyType} · {tour.floors.length} {tour.floors.length===1?'floor':'floors'} · {readyCount}/{tour.rooms.length} captured</Text>}
        </View>
        {tour&&page==='edit'&&<>
          <Pressable accessibilityLabel="Property options" accessibilityRole="button" style={t.circle} onPress={()=>{setForm(null);setMenu(menu==='property'?null:'property');}}>
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.textPrimary}/>
          </Pressable>
          {!!readyCount&&<Pressable accessibilityLabel="Preview tour" accessibilityRole="button" style={[t.circle,t.on]} disabled={busy} onPress={preview}>
            <Ionicons name="play" color={colors.accentInk} size={21}/>
          </Pressable>}
        </>}{busy?<ActivityIndicator color={colors.accent}/>:null}
        {(!tour||page!=='edit')&&<Btn label="Help" onPress={()=>openManual(page==='preview'?8:page==='hotspots'?5:!tour?(newProperty?1:0):plan?7:!room?2:!scan?3:5)}/>}
      </View>
      {tour&&page==='edit'&&<View style={{paddingHorizontal:16,paddingTop:10}}>
        <Sections value={section} change={switchSection}/>
        {menu==='property'&&<View style={[s.row,{marginTop:8}]}><Btn label="Help" onPress={()=>openManual(section==='Publish'?9:section==='Connect'?7:2)}/><Btn label="Rename property" onPress={()=>{setForm('renameTour');setMenu(null);}}/><Btn label="Delete" danger disabled={busy} onPress={()=>confirm('Delete property?','The original scans stay in your Library.',()=>{void deleteTour(tour.id).then(d=>{setTours(d);setSelected(null);}).catch(e=>Alert.alert('Not deleted',String(e)));})}/></View>}
        {form==='renameTour'&&<NameForm title="Property name" initial={tour.name} onCancel={()=>setForm(null)} onSave={v=>{change({...tour,name:v});setForm(null);}}/>}
      </View>}
      {manual!==null?<TourManual initial={manual} close={()=>setManual(null)}/>:null}
      {intro?<TourIntro onDone={closeIntro}/>:null}
      {loadError?<View style={s.content}><Text style={s.error}>{loadError}</Text><Btn label="Close" onPress={onClose}/></View>:loading?<ActivityIndicator style={{margin:20}} color={colors.accent}/>:null}
      {!loadError&&!loading&&page!=='edit'&&tour&&room?<>
        <TourViewer room={viewerRoom(tour,previewRoom||room)} scan={scan} editing={page==='hotspots'} placing={page==='hotspots'&&(!hotspot||placing)}
          idle={!hotspot} onPlace={place} onHotspot={point=>{
            if(page==='preview' && point.id===returnId){returnToRoom();return;}
            const saved=room.hotspots.find(h=>h.id===point.id);if(saved)hotspotTap(saved);}}
          onOpening={async a=>{
            if(await commit(updateRoom(tour,room.id,{opening:angle(a)})))notify('Start view saved');
          }}/>
        {page==='preview'?<GuestStrip tour={tour} room={room} scan={roomScan} select={visit} previous={previous} onReturn={returnToRoom} show={showPlan} toggle={()=>setShowPlan(v=>!v)}/>:
          hotspot&&!placing?<LinkEditor key={hotspot.id} tour={tour} room={room} point={hotspot} busy={busy}
            change={setHotspot} save={()=>void saveHotspot()} cancel={()=>setHotspot(null)} move={()=>setPlacing(true)}
            remove={async()=>{
              if(await commit(updateRoom(tour,room.id,{hotspots:room.hotspots.filter(h=>h.id!==hotspot.id)}))){
                setHotspot(null);notify('Marker deleted');
              }
            }}/>:
          <View style={{alignItems:'center',gap:6,padding:16}}>
            {usage&&!placing&&<Text style={s.meta}>{getFloorName(room.floorId)} · {usage.used}/{usage.limit} arrows</Text>}
            <Text accessibilityLiveRegion="polite" style={{color:notice?colors.accent:colors.textPrimary,fontWeight:'700',fontSize:18,textAlign:'center'}}>
              {notice|| (placing?'Tap the new spot.':canAddArrow?'Tap a doorway to add an arrow.':usage?.limit===0?'Add another room on this floor.':usage&&usage.used>=usage.limit?'Floor arrow limit reached.':'All destinations linked.')}
            </Text>
            {placing?<Btn label="Cancel" onPress={()=>setPlacing(false)}/>:<Text style={[s.meta,{textAlign:'center'}]}>
              {!canAddArrow?'Tap a marker to edit it or an empty spot to add a note.':room.hotspots.length?'Drag to look around. Tap an arrow to edit it.':'Drag to look around.'}
            </Text>}
          </View>}
      </>:!loadError&&!loading?<ScrollView key={tour ? tour.id+section+(form==='floor'||form==='room'?form:'') : (newProperty?'create':'list')} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {!tour?newProperty?(
          <View style={{gap:18,padding:4}}>
            <Field label="Property name" value={name} onChange={setName} placeholder="Sky Garden Villa"/>
            <View style={{gap:10}}>
              <Text style={s.meta}>Property type</Text>
              <View style={s.row}>{PROPERTY_TYPES.map(k=>(
                <Pressable key={k} onPress={()=>setKind(k)} accessibilityRole="button" accessibilityState={{selected:kind===k}}
                  style={[s.chip,{borderRadius:24,minHeight:44,justifyContent:'center'},kind===k&&s.chipOn]}>
                  <Text style={[s.btnText,kind===k&&{color:colors.accentInk}]}>{k}</Text>
                </Pressable>
              ))}</View>
            </View>
            <Text style={s.meta}>We’ll add the ground floor. You can add more floors later.</Text>
            <PillButton label="Create tour" trailingArrow disabled={!name.trim()||busy} onPress={()=>void create()}/>
            <PillButton label="Cancel" variant="secondary" disabled={busy} onPress={back}/>
          </View>
        ):(
          <PropertyList tours={tours} roomScan={roomScan} open={t=>{open(t);if(!t.rooms.length)setForm('room');}}
            create={()=>setNewProperty(true)} help={()=>openManual(0)} intro={()=>{Keyboard.dismiss();setIntro(true);}}/>
        ):<>
          {section!=='Publish' && <>
          <View style={e.line}>
            <View style={{flex:1}}>{floorTabs}</View>
            <Action compact icon="options-outline" label="Floor options" expanded={menu==='floor'}
              onPress={()=>{setForm(null);setMenu(menu==='floor'?null:'floor');}}/>
          </View>
          {menu==='floor' && floor && <View style={s.row}><Btn label="Rename" onPress={()=>{setForm('renameFloor');setMenu(null);}}/><Btn disabled={tour.floors[0]===floor||busy} label="Move up" onPress={()=>change({...tour,floors:reorder(tour.floors,floor.id,-1)})}/><Btn disabled={tour.floors[tour.floors.length-1]===floor||busy} label="Move down" onPress={()=>change({...tour,floors:reorder(tour.floors,floor.id,1)})}/><Btn danger label="Delete floor" disabled={tour.floors.length<2||busy} onPress={()=>confirm('Delete floor?','Rooms and their links will be removed from this tour, not the Library.',()=>{change(removeFloor(tour,floor.id));setRoomId('');setFloorId('');setMenu(null);})}/></View>}
          {form==='floor'||form==='renameFloor'?<NameForm key={form} title="Floor name" initial={form==='renameFloor'?floor?.name:tour.floors.length===1?'First Floor':''} onCancel={()=>setForm(null)} onSave={v=>{if(form==='floor'){const next=addFloor(tour,v);void commit(next).then(ok=>{if(ok)chooseFloor(next.floors[next.floors.length-1]!.id);});}else if(floor)change({...tour,floors:tour.floors.map(f=>f.id===floor.id?{...f,name:v}:f)});setForm(null);}}/>:null}
          {section==='Rooms' ? <>
          {form!=='room'&&!floorRooms.length&&<EmptyFloor onAdd={()=>{setRoomId('');setPicker(false);setForm('room');setMenu(null);}}/>}
          {form==='room'&&floor?<NameForm roomIcon="door" title="Room name" onCancel={()=>setForm(null)} onSave={(v,icon)=>{const next=addRoom(tour,floor.id,v,icon);void commit(next).then(ok=>{if(ok)chooseRoom(next.rooms[next.rooms.length-1]!);});setForm(null);}}/>:null}
          {floorRooms.map(r=>{const pano=roomScan(r);return <React.Fragment key={r.id}>
            <View style={[e.room,e.line,r.id===roomId&&s.selected]}>
            <Pressable accessibilityRole="button" accessibilityState={{expanded:r.id===roomId}} style={[e.line,{flex:1}]} onPress={()=>{if(r.id===roomId){setRoomId('');setForm(null);setPicker(false);}else chooseRoom(r);}}>
            {pano?<Image source={{uri:pano.thumbnailUri}} style={s.thumb}/>:<View style={s.icon}><Ionicons name="camera-outline" color={colors.textSecondary} size={22}/></View>}
            <View style={{flex:1,gap:5}}>
              <View style={{flexDirection:'row',gap:6,alignItems:'center',flexWrap:'wrap'}}>
                <MarkerIcon icon={r.icon??'door'} size={20}/><Text style={[s.itemTitle,{flexShrink:1}]}>{r.name}</Text>
                {r.id===tour.startRoomId&&<View style={t.badge}><Text style={{color:colors.accentInk,fontWeight:'700',fontSize:10}}>START</Text></View>}
              </View>
              <View style={{flexDirection:'row',gap:4,alignItems:'center'}}>
                <Ionicons name={pano?'checkmark-circle':'ellipse-outline'} color={pano?colors.accent:colors.warn} size={15}/>
                <Text style={s.meta}>{pano?'Captured · '+r.hotspots.length+(r.hotspots.length===1?' hotspot':' hotspots'):r.scanId?'Scan missing':r.captureDraftId?'Capture pending':'Needs capture'}</Text>
              </View>
            </View></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={(pano?'Edit hotspots for ':'Add scan for ')+r.name}
              style={[t.circle,!pano&&t.on]} onPress={()=>editRoom(r)}>
              <Ionicons name={pano?'git-network-outline':'camera'} size={21} color={pano?colors.textPrimary:colors.accentInk}/>
            </Pressable>
            </View>
          {room&&room.id===r.id?<View style={s.panel}>
            <Text style={s.itemTitle}>{room.name}</Text><Text style={s.meta}>{scan?'Full 360° attached':room.scanId?'Scan deleted or unavailable':'Capture or select a saved 360°'}</Text>
            <View style={s.row}><Btn label={scan?'Recapture':'Capture room'} primary disabled={captureDisabled||busy} onPress={()=>void startCapture()}/><Btn label="Choose from Library" disabled={busy} onPress={()=>setPicker(v=>!v)}/></View>
            {picker?<View style={{gap:8}}>{available.length===0?<Text style={s.meta}>No full 360° scans. Capture and stitch a room first.</Text>:available.map(p=><Pressable key={p.id} style={s.listItem} onPress={()=>{change(updateRoom(tour,room.id,{scanId:p.id,captureDraftId:undefined,captureJobId:undefined}));setPicker(false);}}><Image source={{uri:p.thumbnailUri}} style={s.thumb}/><View style={{flex:1}}><Text style={s.itemTitle}>{p.title}</Text><Text style={s.meta}>{p.qualityLabel} · {new Date(p.createdAt).toLocaleDateString()}</Text></View><Ionicons name="add-circle-outline" size={23} color={colors.accent}/></Pressable>)}</View>:null}
            <View style={s.row}><Btn label="Add navigation" primary disabled={!scan||busy} onPress={()=>{setPage('hotspots');setPlacing(false);setHotspot(null);}}/><Btn label="Set as start" disabled={busy||room.id===tour.startRoomId} onPress={()=>change({...tour,startRoomId:room.id})}/></View>
            <View style={s.row}><Btn label="Edit room" onPress={()=>setForm('renameRoom')}/><Btn label="↑" onPress={()=>change({...tour,rooms:reorder(tour.rooms,room.id,-1)})}/><Btn label="↓" onPress={()=>change({...tour,rooms:reorder(tour.rooms,room.id,1)})}/><Btn label="Remove room" danger onPress={()=>confirm('Remove room?','The scan stays in the Library. Links to this room are removed.',()=>{change(removeRooms(tour,[room.id]));setRoomId('');})}/></View>
            {form==='renameRoom'?<NameForm key={room.id} roomIcon={room.icon??'door'} title="Room name" initial={room.name} onCancel={()=>setForm(null)} onSave={(v,icon)=>{change(updateRoom(tour,room.id,{name:v,icon}));setForm(null);}}/>:null}
            {tour.floors.length>1&&<><Text style={s.meta}>Move room to floor</Text><ScrollView horizontal contentContainerStyle={s.chips}>{tour.floors.filter(f=>f.id!==room.floorId).map(f=><Btn key={f.id} label={f.name} onPress={()=>{change(updateRoom(tour,room.id,{floorId:f.id}));setFloorId(f.id);}}/>)}</ScrollView>
            </>}
          </View>:null}
          </React.Fragment>;})}
          {!!floorRooms.length&&form!=='room'&&<Pressable accessibilityRole="button" style={t.dashed} onPress={()=>{setRoomId('');setPicker(false);setForm('room');setMenu(null);}}>
            <MarkerIcon icon="add"/><Text style={[t.accent,{flexShrink:1}]}>Add room to {floor?.name}</Text>
          </Pressable>}
          {form!=='floor'&&<PillButton variant="secondary" icon="add" label="Add floor" onPress={()=>{setMenu(null);setForm('floor');}}/>}
          </> : <>
          <Switcher plan={plan} change={setPlan}/>
          {!plan&&floor&&<>
            <RouteMap tour={tour} floorId={floor.id} scan={roomScan} current={focus?.id} select={chooseRoom}/>
            <CheckPanel tour={tour} scan={roomScan} fix={editRoom}/>
            {focus?<Connections tour={tour} room={focus} scan={roomScan} edit={editRoom} select={chooseRoom}/>:
              <PillButton label="Add room" icon="add" onPress={()=>{switchSection('Rooms');setForm('room');}}/>}
          </>}
          </>}
          </>}
          {section==='Publish' && <>
            <Text style={t.heading}>Review your tour</Text>
            <CheckPanel tour={tour} scan={roomScan} fix={editRoom}/>
            {tour.rooms.length===0&&<PillButton icon="add" label="Add room" onPress={()=>{switchSection('Rooms');setForm('room');}}/>}
            {!!readyCount&&<PillButton label="Preview tour" icon="play" variant="secondary" onPress={preview} disabled={busy}/>}
            <Text style={[t.heading,{marginTop:8}]}>Share your tour</Text>
            {readyCount!==tour.rooms.length&&<Text style={t.muted}>Add all missing scans to enable export.</Text>}
            {(['html','zip'] as const).map(fmt=>(
              <View style={t.panel} key={fmt}>
                <View style={t.row}><Ionicons size={23} name={fmt==='html'?'download-outline':'globe-outline'} color={colors.accent}/>
                  <Text style={t.title}>{fmt==='html'?'Offline file':'Website package'}</Text></View>
                <Text style={t.muted}>{fmt==='html'?'Save one file that opens in a browser, even offline.':'Extract the ZIP and upload its contents together to your web host.'}</Text>
                <PillButton label={fmt==='html'?'Export offline HTML':'Export web ZIP'} trailingArrow variant={fmt==='html'?'primary':'secondary'} disabled={busy||!readyCount||readyCount!==tour.rooms.length} onPress={()=>void runExport(fmt)}/>
              </View>
            ))}
            {!!exportMessage&&<Text accessibilityLiveRegion="polite" style={t.accent}>{exportMessage}</Text>}
          </>}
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
  thumb:{width:62,height:50,borderRadius:8,backgroundColor:colors.elevated},itemTitle:{fontSize:16,color:colors.textPrimary,fontWeight:'600'},
  chips:{gap:8,paddingVertical:4,alignItems:'center'},chip:{borderRadius:11,paddingHorizontal:12,paddingVertical:10,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.borderStrong},chipOn:{backgroundColor:colors.accent},
  roomStrip:{width:104,padding:5,gap:4,borderRadius:10,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.borderStrong},stripImage:{width:92,height:50,borderRadius:6},
});
