import React, { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../theme';
import { PillButton } from '../components/ui';
import { FloorPlan } from './FloorPlan';
import { RouteMap, type ScanFor } from './RouteMap';
import { routes, tourChecks } from './routes';
import type { Room, Tour } from './model';

export type Section='Rooms'|'Connect'|'Publish';
type Icon=React.ComponentProps<typeof Ionicons>['name'];
const tabs:Record<Section,Icon>={Rooms:'layers-outline',Connect:'git-network-outline',Publish:'paper-plane-outline'};
export function Sections({value,change}:{value:Section;change:(s:Section)=>void}){
  return <View style={t.tabs}>{(Object.keys(tabs) as Section[]).map(s=>{
    const active=value===s, color=active?colors.accentInk:colors.textPrimary;
    return <Pressable key={s} accessibilityRole="tab" accessibilityState={{selected:active}} onPress={()=>change(s)} style={[t.tab,active&&t.on]}>
      <Ionicons name={tabs[s]} color={color} size={16}/><Text style={{color,fontSize:14,fontWeight:'600',flexShrink:1}}>{s}</Text>
    </Pressable>;
  })}</View>;
}
export function Switcher({plan,change}:{plan:boolean;change:(p:boolean)=>void}){
  return <View style={t.row}>
    {['Route map','Floor plan'].map((name,i)=><Pressable accessibilityRole="tab" accessibilityState={{selected:plan===(i===1)}} key={name}
      style={[t.mode,plan===(i===1)&&t.modeOn]} onPress={()=>change(i===1)}>
      <Text style={plan===(i===1)?t.title:t.muted}>{name}</Text></Pressable>)}
  </View>;
}

export function CheckPanel({tour,scan,fix}:{tour:Tour;scan:ScanFor;fix:(r:Room,link:boolean)=>void}){
  const {missing,isolated,start,reachable}=tourChecks(tour,r=>!!scan(r));
  const issue=missing[0]||isolated[0];
  const ok=tour.rooms.length>0&&!issue;
  return <View style={t.panel}>
    <View style={t.row}>
      <Ionicons name={ok?'checkmark-circle':'alert-circle-outline'} size={24} color={ok?colors.accent:'#FFCF79'}/>
      <View style={t.flex}>
        <Text style={t.title}>{ok?'Ready to share':missing.length?`${missing.length} ${missing.length===1?'room needs':'rooms need'} a scan`:issue?'Check your links':'Add a room to get started'}</Text>
        <Text style={t.muted}>{start?`${reachable.size} of ${tour.rooms.length} rooms reachable from ${start.name}`:'Use a full 360° scan for each room.'}</Text>
      </View>
    </View>
    {issue&&<Pressable accessibilityRole="button" style={t.fix} onPress={()=>fix(missing.length?issue:start!,!missing.length)}>
      <Text style={[t.accent,{flex:1}]}>{missing.length?'Finish '+issue.name:'Add a link to '+issue.name}</Text>
      <Ionicons name="arrow-forward" size={19} color={colors.accent}/>
    </Pressable>}
  </View>;
}

export function Connections({tour,room,edit,scan,select}:{tour:Tour;room:Room;edit:(r:Room)=>void;scan:ScanFor;select:(r:Room)=>void}){
  const links=routes(tour).filter(l=>l.from===room.id||l.to===room.id);
  return <View style={t.panel}>
    <Text style={t.muted}>Selected room</Text>
    <Text style={t.heading}>{room.name}</Text>
    {links.map(l=>{
      const next=tour.rooms.find(r=>r.id===(l.from===room.id?l.to:l.from))!;
      const floor=tour.floors.find(f=>f.id===next.floorId);
      return <Pressable key={next.id} accessibilityRole="button" style={t.link} onPress={()=>select(next)}>
        <Ionicons name={l.both?'swap-horizontal':l.from===room.id?'arrow-forward':'arrow-back'} size={21} color={l.stairs?'#6BE7E0':l.both?colors.accent:'#FFCF79'}/>
        <View style={t.flex}><Text style={t.title}>{next.name}</Text><Text style={t.muted}>{l.both?'Two-way':l.from===room.id?'One-way out':'Incoming only'}{l.stairs?' · Stairs':''}{floor?.id!==room.floorId?' · '+floor?.name:''}</Text></View>
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/>
      </Pressable>;
    })}
    {!links.length&&<Text style={t.muted}>No links yet. Place a hotspot on a doorway or staircase.</Text>}
    <PillButton label={scan(room)?'Edit hotspots':'Add a scan'} trailingArrow onPress={()=>edit(room)}/>
  </View>;
}

export function GuestStrip({tour,room,scan,select,previous,onReturn,show,toggle}:{
  tour:Tour;room:Room;scan:ScanFor;select:(r:Room)=>void;previous?:Room;onReturn:()=>void;show:boolean;toggle:()=>void;
}){
  const [plan,setPlan]=useState(false);
  const [floorId,setFloor]=useState(room.floorId);
  const rooms=tour.rooms.filter(r=>!!scan(r));
  const missing=tour.rooms.length-rooms.length;
  const choose=(r:Room)=>{select(r);if(show)toggle();};
  return <>
    <View style={t.dock}>
      <View style={t.row}>
        <View style={t.flex}>
          <Text style={t.title} numberOfLines={2}>{room.name}</Text>
          <Text style={t.muted}>{tour.floors.find(f=>f.id===room.floorId)?.name}</Text>
        </View>
        {previous&&<Pressable accessibilityRole="button" accessibilityLabel={`Return to ${previous.name}`}
          style={t.mapButton} onPress={onReturn}>
          <Ionicons name="arrow-undo" color={colors.accentInk} size={18}/><Text style={t.ink}>Return</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" style={previous?t.secondaryMap:t.mapButton} onPress={()=>{setFloor(room.floorId);toggle();}}>
          <Ionicons name="map-outline" color={previous?colors.accent:colors.accentInk} size={18}/><Text style={previous?t.accent:t.ink}>Map</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:9}}>
        {rooms.map(r=><Pressable accessibilityRole="button" accessibilityLabel={r.name} accessibilityState={{selected:r.id===room.id}}
          onPress={()=>choose(r)} key={r.id} style={[t.thumb,r.id===room.id&&t.thumbActive]}>
          <Image source={{uri:scan(r)?.thumbnailUri}} style={{width:'100%',height:51}}/>
          <Text style={t.caption} numberOfLines={2} ellipsizeMode="middle">{r.name}</Text>
        </Pressable>)}
      </ScrollView>
      {!!missing&&<Text style={t.note}>{missing} {missing===1?'room is':'rooms are'} hidden until captured.</Text>}
    </View>
    {show&&<View style={t.overlay} accessibilityViewIsModal>
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss map" style={StyleSheet.absoluteFill} onPress={toggle}/>
      <View style={t.sheet}>
        <View style={t.row}><Text style={[t.heading,{flex:1}]}>Explore rooms</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close map" onPress={toggle} style={t.circle}><Ionicons name="close" size={22} color={colors.textPrimary}/></Pressable>
        </View>
        <ScrollView contentContainerStyle={{gap:12,paddingBottom:18}}>
          {tour.floors.length>1&&<ScrollView horizontal contentContainerStyle={{gap:8}}>{tour.floors.map(f=>
            <Pressable key={f.id} accessibilityRole="button" style={[t.floor,f.id===floorId&&t.on]} onPress={()=>setFloor(f.id)}>
              <Text style={f.id===floorId?t.ink:t.title}>{f.name}</Text>
            </Pressable>)}</ScrollView>}
          <Switcher plan={plan} change={setPlan}/>
          {plan?<FloorPlan tour={{...tour,rooms}} floorId={floorId} current={room.id} onRoom={choose}/>:
            <RouteMap tour={tour} guest floorId={floorId} scan={scan} current={room.id} select={choose}/>}
          <Text style={t.muted}>You’re in {room.name}. Tap a room to visit it.</Text>
        </ScrollView>
      </View>
    </View>}
  </>;
}

export const t=StyleSheet.create({
  flex:{flex:1,gap:4},row:{flexDirection:'row',alignItems:'center',gap:10},
  tabs:{flexDirection:'row',gap:6,paddingTop:2},tab:{borderRadius:26,backgroundColor:'#15583D',borderColor:colors.borderStrong,borderWidth:1,justifyContent:'center',flex:1,flexDirection:'row',alignItems:'center',gap:5,paddingVertical:10,minHeight:45},
  on:{backgroundColor:colors.accent,borderColor:colors.accent},
  panel:{backgroundColor:colors.panel,borderColor:colors.borderStrong,borderWidth:1,borderRadius:20,padding:16,gap:9},
  mode:{minHeight:42,justifyContent:'center',paddingHorizontal:5,borderBottomWidth:2,borderBottomColor:'transparent'},
  modeOn:{borderBottomColor:colors.accent},
  title:{fontSize:16,fontWeight:'600',color:colors.textPrimary},
  heading:{fontSize:21,fontWeight:'700',color:colors.textPrimary,letterSpacing:-.5},
  muted:{fontSize:14,lineHeight:19,color:'#BCD6C9'},accent:{fontWeight:'600',color:colors.accent,fontSize:15},
  fix:{flexDirection:'row',alignItems:'center',minHeight:44,borderTopColor:colors.borderStrong,borderTopWidth:1,paddingTop:7},
  link:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:9,borderTopColor:colors.borderStrong,borderTopWidth:1},
  overlay:{...StyleSheet.absoluteFill,backgroundColor:'#001B1280',justifyContent:'flex-end',zIndex:10},
  sheet:{backgroundColor:colors.canvas,maxHeight:'91%',padding:18,paddingBottom:24,borderTopLeftRadius:26,borderTopRightRadius:26,gap:10},
  dock:{paddingHorizontal:16,paddingTop:12,gap:10},
  secondaryMap:{borderWidth:1,borderColor:colors.accentBorder,borderRadius:25,paddingHorizontal:10,flexDirection:'row',gap:4,alignItems:'center',minHeight:44},
  mapButton:{backgroundColor:colors.accent,borderRadius:25,paddingHorizontal:17,flexDirection:'row',gap:6,alignItems:'center',minHeight:44},
  ink:{color:colors.accentInk,fontWeight:'600',fontSize:15},
  thumb:{borderRadius:13,overflow:'hidden',width:112,borderWidth:2,borderColor:'transparent',backgroundColor:colors.panel},
  thumbActive:{borderColor:colors.accent},caption:{color:colors.textPrimary,fontSize:13,padding:6,fontWeight:'600'},
  note:{fontSize:13,color:colors.textSecondary,textAlign:'center'},
  circle:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22,backgroundColor:colors.elevated},
  floor:{paddingHorizontal:14,borderRadius:24,justifyContent:'center',minHeight:44,backgroundColor:colors.elevated},
  badge:{paddingVertical:3,paddingHorizontal:7,backgroundColor:colors.accent,borderRadius:12},
  dashed:{alignItems:'center',justifyContent:'center',flexDirection:'row',gap:7,borderStyle:'dashed',borderColor:colors.accentBorder,borderWidth:1.5,borderRadius:16,minHeight:54,padding:10},
});
