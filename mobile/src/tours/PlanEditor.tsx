import React, { useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../theme';
import { PillButton } from '../components/ui';
import { FloorPlan } from './FloorPlan';
import { tidyFloor } from './routes';
import { planChanged } from './planDraft';
import { updateRoom, type Floor, type Tour } from './model';

type Props = {
  tour: Tour; floor: Floor; initial?: string; insets: {top:number; bottom:number};
  save: (next: Tour) => Promise<boolean>; close: () => void;
  pickImage: () => Promise<string | undefined>; removeImage: (uri: string) => void;
};

export function PlanEditor({tour, floor, initial, insets, save, close, pickImage, removeImage}: Props) {
  const [history, setHistory] = useState<Tour[]>([]);
  const [current, select] = useState(initial);
  const [options, toggle] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pending = useRef(new Set<string>());
  const lock = useRef(false);
  const draft = history[history.length - 1] || tour;
  const rooms = draft.rooms.filter(r => r.floorId === floor.id);
  const active = rooms.find(r => r.id === current) || rooms[0];
  const uri = draft.floors.find(f => f.id === floor.id)?.planUri;
  const dirty = planChanged(tour, draft, floor.id);
  const edit = React.useCallback((next: Tour) => {
    toggle(false);
    if (!planChanged(draft, next, floor.id)) return;
    setSaved(false);
    setHistory(h => [...h, next]);
  },[draft,floor.id]);
  const image = (planUri?: string) => edit({
    ...draft, floors: draft.floors.map(f => f.id === floor.id ? {...f, planUri} : f),
  });
  const pick = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const path = await pickImage();
      if (path) { pending.current.add(path); image(path); }
    } finally { lock.current = false; setBusy(false); }
  };
  const cleanup = (keep?: string) => {
    for (const path of pending.current) if (path !== keep) removeImage(path);
    pending.current.clear();
  };
  const finish = async (exit = false) => {
    if (!dirty || lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      if (!await save(draft)) return;
      cleanup(uri);
      if (floor.planUri && floor.planUri !== uri) removeImage(floor.planUri);
      setHistory([]);
      toggle(false);
      setSaved(true);
      if (exit) close();
    } finally { lock.current = false; setBusy(false); }
  };
  const leave = () => {
    if (lock.current) return;
    const discard = () => { cleanup(); close(); };
    if (!dirty) return discard();
    Alert.alert('Save your floor plan?', 'Your changes are only on this screen.', [
      {text:'Keep editing', style:'cancel'},
      {text:'Discard', style:'destructive', onPress:discard},
      {text:'Save', onPress:() => void finish(true)},
    ]);
  };
  const move = React.useCallback((id: string, x: number, y: number) => {
    if (lock.current) return;
    select(id);
    edit(updateRoom(draft, id, {x,y}));
  },[draft,edit]);
  return <Modal visible onRequestClose={leave} statusBarTranslucent presentationStyle="fullScreen">
    <View style={[s.page,{paddingTop:insets.top+6,paddingBottom:Math.max(insets.bottom,12)}]}>
      <View style={s.row}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={leave} style={s.circle}>
          <Ionicons name="arrow-back" color={colors.textPrimary} size={24}/>
        </Pressable>
        <View style={{flex:1}}>
          <Text style={s.title}>Floor plan</Text>
          <Text numberOfLines={1} style={s.detail}>{floor.name} · {rooms.length} {rooms.length===1?'room':'rooms'}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Plan options" accessibilityState={{expanded:options}}
          disabled={busy} style={[s.circle,{backgroundColor:colors.elevated}]} onPress={()=>toggle(!options)}>
          <Ionicons name={options?'close':'ellipsis-horizontal'} color={colors.textPrimary} size={23}/>
        </Pressable>
      </View>
      <ScrollView scrollEnabled={!dragging} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {options && <View style={s.tools}>
          <PillButton disabled={busy} variant="secondary" icon="image-outline" label={uri?'Replace picture':'Add a picture'} onPress={()=>void pick()}/>
          {rooms.length>1 && <PillButton disabled={busy} variant="secondary" icon="grid-outline" label="Arrange rooms in rows" onPress={()=>edit(tidyFloor(draft,floor.id))}/>}
          {uri && <PillButton disabled={busy} variant="secondary" icon="trash-outline" label="Remove picture" onPress={()=>image()}/>}
        </View>}
        <Text style={s.hint}>{active?'Drag a pin to move it.':'Add rooms from the Rooms tab to place pins.'}</Text>
        <FloorPlan tour={draft} floorId={floor.id} current={active?.id} onRoom={r=>select(r.id)}
          onMove={move} onDrag={setDragging} onPosition={active?(x,y)=>move(active.id,x,y):undefined}/>
        {active && <View style={s.card}>
          <View style={s.row}>
            <Ionicons name="location" size={23} color={colors.accent}/>
            <Text style={[s.name,{flex:1}]}>{active.name}</Text>
          </View>
          <Text style={s.detail}>You can also tap a pin, then tap its new spot.</Text>
        </View>}
        {options && rooms.length>1 && <View style={s.tools}>
          <Text style={s.detail}>Select a hidden pin</Text>
          {rooms.map(r=><Pressable key={r.id} onPress={()=>{select(r.id);toggle(false);}} accessibilityRole="button" style={s.option}>
            <Text style={s.name}>{r.name}</Text>
          </Pressable>)}
        </View>}
      </ScrollView>
      {dirty ? <View style={[s.row,{paddingTop:12}]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Undo" disabled={busy} style={[s.row,{padding:12}]}
          onPress={()=>{setHistory(h=>h.slice(0,-1));toggle(false);}}>
          <Ionicons name="arrow-undo-outline" size={20} color={colors.textPrimary}/><Text style={s.name}>Undo</Text>
        </Pressable>
        <PillButton style={{flex:1}} icon="checkmark" disabled={busy} label={busy?'Please wait…':'Save floor plan'} onPress={()=>void finish()}/>
      </View> : saved ? <Text accessibilityLiveRegion="polite" style={s.success}>✓  Floor plan saved</Text> : null}
    </View>
  </Modal>;
}
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:colors.canvas,paddingHorizontal:16},
  row:{flexDirection:'row',gap:9,alignItems:'center'},
  content:{gap:16,paddingVertical:20},
  circle:{height:46,width:46,borderRadius:23,alignItems:'center',justifyContent:'center'},
  title:{fontWeight:'700',fontSize:22,color:colors.textPrimary},
  name:{fontSize:16,fontWeight:'600',color:colors.textPrimary},
  detail:{fontSize:14,lineHeight:21,color:colors.textSecondary},
  hint:{color:colors.textPrimary,fontWeight:'600',fontSize:18},
  card:{padding:16,borderRadius:20,backgroundColor:colors.elevated,gap:6},
  tools:{gap:8},option:{padding:14,backgroundColor:colors.elevated,borderRadius:15},
  success:{textAlign:'center',color:colors.accent,fontSize:16,fontWeight:'600',padding:16},
});
