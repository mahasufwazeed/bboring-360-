import { MarkerIcon } from './MarkerIcon';
import { iconNames } from './markerIcons';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../theme';
import { PillButton } from '../components/ui';
import { destinationIcon, arrowDestinations, type Tour, type Room, type Hotspot } from './model';

type Props = {
  tour: Tour; room: Room; point: Hotspot; busy: boolean;
  change: (point: Hotspot) => void; save: () => void; cancel: () => void;
  move: () => void; remove: () => void;
};

export function LinkEditor({tour, room, point, busy, change, save, cancel, move, remove}: Props) {
  const [more, toggle] = useState(false);
  const {height} = useWindowDimensions();
  const note = point.kind === 'info';
  const existing = room.hotspots.some(h => h.id === point.id);
  const destinations = arrowDestinations(tour,room,point.id);
  const target = destinations.find(r=>r.id===point.targetRoomId);
  const ready = !!point.label.trim() && (note ? !!point.text?.trim() : !!target);
  const choose = (r:Room) => change({
    ...point, targetRoomId:r.id,
    kind:r.floorId===room.floorId?'room':'stairs',
    label:!point.label || point.label===target?.name ? r.name : point.label,
  });
  const field = (key:'label'|'text', title:string) => <View style={{gap:5}}>
    <Text style={s.meta}>{title}</Text>
    <TextInput accessibilityLabel={title} style={s.input} maxLength={key==='label'?80:500} multiline={key==='text'}
      placeholderTextColor={colors.textMuted} value={point[key]||''} onChangeText={value=>change({...point,[key]:value})}/>
  </View>;
  return <View style={[s.panel,{maxHeight:Math.max(194,Math.min(height*.5,420))}]}>
    <View style={s.row}>
      <Text style={[s.title,{flex:1}]}>{note?'Add a note':more?'Arrow options':'Where does it go?'}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{expanded:more}} onPress={()=>toggle(!more)} style={s.small}>
        <Text style={s.link}>{more?'Done':'More'}</Text>
      </Pressable>
    </View>
    <ScrollView key={String(more)+String(note)} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:8,paddingBottom:6}}>
      {!more && !note && destinations.map(r=>{
        const active=target?.id===r.id;
        const icon=destinationIcon(r,r.floorId!==room.floorId);
        return <Pressable key={r.id} accessibilityRole="radio" accessibilityState={{checked:active}} disabled={busy}
          onPress={()=>choose(r)} style={[s.destination,active && s.selected]}>
          <MarkerIcon icon={icon} size={28}/>
          <View style={{flex:1}}>
            <Text style={s.room}>{r.name}</Text>
            <Text style={s.meta}>{tour.floors.find(f=>f.id===r.floorId)?.name} · {iconNames[icon]}</Text>
          </View>
          <Ionicons name={active?'checkmark-circle':'ellipse-outline'} color={active?colors.accent:colors.textMuted} size={23}/>
        </Pressable>;
      })}
      {!more && !note && !destinations.length && <Text style={s.meta}>{tour.rooms.length<2?'Add another room first.':'No more arrows available. Tap an existing arrow to edit it.'}</Text>}
      {(more || note) && <>
        {more && <View style={[s.row,{flexWrap:'wrap'}]}>
          {(['room','stairs','info'] as const).map(kind=><Pressable key={kind} accessibilityRole="button"
            accessibilityState={{selected:kind===point.kind}} style={[s.choice,kind===point.kind&&s.selected]}
            onPress={()=>change({...point,kind})}>
            <Text style={s.room}>{kind==='info'?'Note':kind==='room'?'Room':'Stairs'}</Text>
          </Pressable>)}
        </View>}
        {field('label',note?'Title':'Arrow label')}
        {note && field('text','Message')}
        {more && <View style={[s.row,{justifyContent:'space-between'}]}>
          <Pressable accessibilityRole="button" style={s.small} onPress={move}><Text style={s.link}>Move</Text></Pressable>
          {existing && <Pressable accessibilityRole="button" disabled={busy} style={s.small}
            onPress={()=>Alert.alert('Delete this marker?', 'Your rooms will stay in the tour.', [
              {text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:remove},
            ])}><Text style={[s.link,{color:colors.danger}]}>Delete</Text></Pressable>}
        </View>}
      </>}
    </ScrollView>
    <View style={[s.row,{paddingTop:8}]}>
      <Pressable accessibilityRole="button" disabled={busy} onPress={cancel} style={s.small}><Text style={s.room}>Cancel</Text></Pressable>
      <PillButton label={note?'Save note':'Save arrow'} icon="checkmark" style={{flex:1}} onPress={save} disabled={busy||!ready}/>
    </View>
  </View>;
}
const s=StyleSheet.create({
  panel:{paddingHorizontal:16,paddingTop:4,paddingBottom:8,backgroundColor:colors.canvas},
  row:{flexDirection:'row',alignItems:'center',gap:10},
  title:{fontSize:20,fontWeight:'700',color:colors.textPrimary},
  small:{paddingHorizontal:12,minHeight:46,justifyContent:'center'},
  link:{fontSize:16,fontWeight:'600',color:colors.accent},
  destination:{flexDirection:'row',alignItems:'center',borderWidth:1,borderColor:colors.borderStrong,
    backgroundColor:colors.elevated,borderRadius:16,gap:12,paddingHorizontal:14,paddingVertical:10},
  selected:{backgroundColor:'#215932',borderColor:colors.accent},
  room:{fontSize:16,fontWeight:'600',color:colors.textPrimary},
  meta:{fontSize:14,lineHeight:20,color:colors.textSecondary},
  choice:{borderRadius:22,paddingHorizontal:16,paddingVertical:12,borderWidth:1,borderColor:colors.borderStrong},
  input:{paddingHorizontal:12,minHeight:46,color:colors.textPrimary,backgroundColor:colors.elevated,fontSize:16,borderRadius:14},
});
