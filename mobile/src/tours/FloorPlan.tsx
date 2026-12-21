import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect, Circle } from 'react-native-svg';
import { colors } from '../theme';
import { clamp, graphEdges, type Tour, type Room } from './model';

export function FloorPlan({tour, floorId, current, onRoom, onPosition}: {tour: Tour; floorId: string; current?: string; onRoom:(r:Room)=>void; onPosition?:(x:number,y:number)=>void}) {
  const rooms=tour.rooms.filter(r=>r.floorId===floorId);
  const edges=graphEdges(tour);
  const planUri=tour.floors.find(f=>f.id===floorId)?.planUri;
  const [size,setSize]=React.useState({width:1,height:220});
  return <View style={styles.plan} onLayout={e=>setSize(e.nativeEvent.layout)}>
    {planUri?<Image source={{uri:planUri}} resizeMode="stretch" style={[StyleSheet.absoluteFill,{opacity:.72}]} pointerEvents="none"/>:null}
    <Pressable style={StyleSheet.absoluteFill} onPress={e => onPosition?.(clamp(e.nativeEvent.locationX/size.width,.10,.90),clamp(e.nativeEvent.locationY/size.height,.12,.88))} accessibilityLabel="Floor layout; tap to move selected room">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" pointerEvents="none">
        {!planUri&&[20,40,60,80].map(n=><React.Fragment key={n}><Line x1={n} y1={0} x2={n} y2={100} stroke={colors.borderStrong} strokeWidth={.3}/><Line x1={0} y1={n} x2={100} y2={n} stroke={colors.borderStrong} strokeWidth={.3}/></React.Fragment>)}
        <Rect x={2} y={2} width={96} height={96} rx={2} fill="none" stroke={colors.textMuted} strokeWidth={.4}/>
        {edges.map((e,i)=>{const a=rooms.find(r=>r.id===e.from), b=rooms.find(r=>r.id===e.to);return a&&b?<Line key={i} x1={a.x*100} y1={a.y*100} x2={b.x*100} y2={b.y*100} stroke={colors.accent} strokeWidth={.65} strokeDasharray={e.kind==='stairs'?'2 2':undefined}/>:null;})}
        {rooms.map(r=><Circle key={r.id} cx={r.x*100} cy={r.y*100} r={1.5} fill={colors.accent}/>)}
      </Svg>
    </Pressable>
    {rooms.map(r=><Pressable key={r.id} onPress={()=>onRoom(r)} style={[styles.pin,{left:clamp(r.x*size.width-42,0,Math.max(0,size.width-84)),top:clamp(r.y*size.height-15,0,size.height-30)},r.id===current&&styles.selected]}>
      <Text numberOfLines={1} style={[styles.label,r.id===current&&{color:colors.accentInk}]}>{r.name}</Text>
    </Pressable>)}
    {rooms.length===0?<View pointerEvents="none" style={styles.empty}><Text style={styles.label}>Add a room to this floor</Text></View>:null}
  </View>;
}
const styles=StyleSheet.create({
  plan:{height:220,borderRadius:12,borderWidth:1,borderColor:colors.borderStrong,backgroundColor:'#092d21',overflow:'hidden'},
  pin:{position:'absolute',width:84,height:30,borderRadius:7,backgroundColor:colors.panel,borderWidth:1,borderColor:colors.accentBorder,justifyContent:'center',paddingHorizontal:5},
  selected:{backgroundColor:colors.accent},label:{color:colors.textPrimary,fontSize:11,fontWeight:'700',textAlign:'center'},empty:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center'}
});
