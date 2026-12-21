import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { colors } from '../theme';
import type { Room, Tour } from './model';
import { routePoints, routes } from './routes';
import type { SavedPanoramaItem } from '../types';

export type ScanFor=(room:Room)=>SavedPanoramaItem|undefined;
export function RouteMap({tour,floorId,current,select,scan,guest=false}:{
  tour:Tour;floorId:string;current?:string;select:(r:Room)=>void;scan:ScanFor;guest?:boolean;
}) {
  const [width,setWidth]=useState(330);
  const rooms=tour.rooms.filter(r=>r.floorId===floorId&&(!guest||scan(r)));
  const {points,height}=routePoints(rooms,tour.startRoomId,width);
  const edges=routes(tour);
  const cardWidth=Math.min(126,width/(rooms.length>5&&width>=365?3:2)-10);
  if(!rooms.length)return <Text style={m.empty}>{guest?'No captured rooms on this floor.':'Add a room on this floor to start your map.'}</Text>;
  return <View style={m.map}>
    <View style={{height}} onLayout={event=>setWidth(event.nativeEvent.layout.width)}>
      <Svg width="100%" height="100%" pointerEvents="none">
        {Array.from({length:Math.ceil(height/18)},(_,i)=><Line key={i} x1={8} x2={width} y1={i*18+9} y2={i*18+9} stroke="#386852" strokeWidth={1.5} strokeDasharray="1.5 16.5"/>)}
        {edges.map(({from,to,both,stairs})=>{
          const a=points.find(p=>p.r.id===from),b=points.find(p=>p.r.id===to);
          if(!a||!b)return null;
          const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||1,ux=dx/d,uy=dy/d;
          const tone=stairs?'#6BE7E0':both?'#94CDAB':'#F9CA72';
          const x=a.x+dx*.55,y=a.y+dy*.55;
          return <React.Fragment key={JSON.stringify([from,to])}>
            <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={tone} strokeWidth={2.3} strokeDasharray={stairs?'6 4':undefined}/>
            {!both && <Path d={`M${x-ux*6-uy*5} ${y-uy*6+ux*5} L${x+ux*4} ${y+uy*4} L${x-ux*6+uy*5} ${y-uy*6-ux*5}`} stroke={tone} strokeWidth={2.6} fill="none" strokeLinecap="round"/>}
          </React.Fragment>;
        })}
        {points.map(({r,x,y})=>r.id===current?<Circle key={r.id} cx={x} cy={y} r={34} fill={colors.accentTint} stroke={colors.accentBorder}/>:null)}
      </Svg>
      {points.map(({r,x,y})=>{
        const active=r.id===current,uri=scan(r)?.thumbnailUri;
        return <Pressable key={r.id} accessibilityRole="button" accessibilityState={{selected:active}}
          accessibilityLabel={r.name+(active?(guest?', you are here':', selected'):'')}
          onPress={()=>select(r)} style={[m.node,{top:y-25,left:x-cardWidth/2,width:cardWidth}]}>
          <View style={[m.pin,active&&m.current]}>
            {uri?<Image style={m.picture} source={{uri}}/>:<Ionicons color={colors.textSecondary} size={21} name="camera-outline"/>}
            {active&&<View style={m.tick}><Ionicons name={guest?'location':'checkmark'} size={13} color={colors.accentInk}/></View>}
          </View>
          <Text style={[m.label,active&&m.selected]} numberOfLines={1} ellipsizeMode="middle">{r.name}</Text>
        </Pressable>;
      })}
    </View>
    <View style={m.legend}>
      <Text style={m.key}><Text style={{color:'#94CDAB'}}>━</Text> Two-way</Text>
      <Text style={m.key}><Text style={{color:'#F9CA72'}}>➜</Text> One-way</Text>
      {edges.some(e=>e.stairs)&&<Text style={m.key}><Text style={{color:'#6BE7E0'}}>┄</Text> Stairs</Text>}
    </View>
  </View>;
}
const m=StyleSheet.create({
  map:{borderRadius:21,overflow:'hidden',borderWidth:1,borderColor:'#387159',backgroundColor:'#082E24'},
  empty:{padding:18,color:colors.textSecondary,textAlign:'center'},
  node:{position:'absolute',alignItems:'center',gap:4},
  pin:{height:50,width:50,borderRadius:25,backgroundColor:'#17573D',borderWidth:2,borderColor:'#8CB9A5',alignItems:'center',justifyContent:'center'},
  current:{borderColor:colors.accent,borderWidth:3},picture:{height:40,width:40,borderRadius:20},
  tick:{position:'absolute',bottom:-2,right:-5,width:19,height:19,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:colors.accent},
  label:{fontWeight:'600',fontSize:12,color:colors.textPrimary,paddingVertical:4,paddingHorizontal:8,backgroundColor:'#19573E',borderRadius:9,overflow:'hidden',maxWidth:'100%'},
  selected:{backgroundColor:colors.accent,color:colors.accentInk},
  legend:{flexDirection:'row',flexWrap:'wrap',gap:16,justifyContent:'center',borderTopWidth:1,borderTopColor:colors.borderStrong,padding:10},
  key:{fontSize:12,color:'#D5E9D9'},
});
