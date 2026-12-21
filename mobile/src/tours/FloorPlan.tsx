import React from 'react';
import { Image, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect, Circle } from 'react-native-svg';
import { colors } from '../theme';
import { clamp, graphEdges, type Tour, type Room } from './model';

type Move = (id:string, x:number, y:number) => void;
function Pin({room, selected, width, height, pinWidth, onRoom, onMove, onDrag}: {
  room:Room; selected:boolean; width:number; height:number; pinWidth:number;
  onRoom:(r:Room)=>void; onMove?:Move; onDrag?:(moving:boolean)=>void;
}) {
  const [offset, shift] = React.useState({x:0,y:0});
  const pan = React.useMemo(()=>PanResponder.create({
    onMoveShouldSetPanResponderCapture:(_,g)=>Math.hypot(g.dx,g.dy)>5,
    onPanResponderMove:(_,g)=>shift({x:g.dx,y:g.dy}),
    onPanResponderTerminationRequest:()=>false,
    onPanResponderTerminate:()=>{shift({x:0,y:0}); onDrag?.(false);},
    onPanResponderRelease:(_,g)=>{
      shift({x:0,y:0});
      onDrag?.(false);
      onMove?.(room.id,clamp(room.x+g.dx/width,.05,.95),clamp(room.y+g.dy/height,.06,.94));
    },
  }),[room,width,height,onMove,onDrag]);
  const x=clamp(room.x*width+offset.x,14,Math.max(14,width-14));
  const y=clamp(room.y*height+offset.y,14,height-14);
  const left=clamp(x-pinWidth/2,0,Math.max(0,width-pinWidth));
  const above=y>height-60;
  const active=!!(offset.x||offset.y)||selected;
  return <View {...(onMove?pan.panHandlers:{})} onTouchStart={()=>onDrag?.(true)}
    onTouchEnd={()=>onDrag?.(false)} onTouchCancel={()=>onDrag?.(false)}
    style={[styles.pin,{left,top:y-13,width:pinWidth,zIndex:offset.x||offset.y?3:selected?2:1}]}>
    <Pressable accessibilityRole="button" accessibilityLabel={room.name} accessibilityState={{selected}}
      hitSlop={6} onPress={()=>onRoom(room)} style={{alignItems:'center',width:pinWidth}}>
      <View style={[styles.dot,active&&styles.selected,{alignSelf:'flex-start',marginLeft:x-left-13}]}>
        <View style={[styles.core,active&&{backgroundColor:colors.accentInk}]}/>
      </View>
      <Text numberOfLines={2} ellipsizeMode="middle" style={[styles.label,active&&styles.selected,
        above?{position:'absolute',bottom:30}:{marginTop:4}]}>{room.name}</Text>
    </Pressable>
  </View>;
}

export function FloorPlan({tour, floorId, current, onRoom, onPosition, onMove, onDrag}: {tour: Tour; floorId: string; current?: string; onRoom:(r:Room)=>void; onPosition?:(x:number,y:number)=>void; onMove?:Move; onDrag?:(moving:boolean)=>void}) {
  const rooms=tour.rooms.filter(r=>r.floorId===floorId);
  const edges=graphEdges(tour);
  const planUri=tour.floors.find(f=>f.id===floorId)?.planUri;
  const [size,setSize]=React.useState({width:1,height:220});
  const pinWidth=Math.min(132,Math.max(90,size.width*.44));
  return <View style={[styles.plan,onMove?{height:Math.max(350,Math.ceil(rooms.length/2)*90)}:!planUri&&{height:Math.max(278,Math.ceil(rooms.length/2)*86)}]} onLayout={e=>setSize(e.nativeEvent.layout)}>
    {planUri?<Image source={{uri:planUri}} resizeMode="stretch" style={[StyleSheet.absoluteFill,{opacity:.72}]} pointerEvents="none"/>:null}
    <Pressable style={StyleSheet.absoluteFill} onPress={e=>{
      const event=e.nativeEvent as typeof e.nativeEvent & {offsetX?:number;offsetY?:number};
      const x=event.locationX??event.offsetX, y=event.locationY??event.offsetY;
      if(Number.isFinite(x)&&Number.isFinite(y)&&size.width>1){
        onPosition?.(clamp(x/size.width,.05,.95),clamp(y/size.height,.06,.94));
      }
    }} disabled={!onPosition} accessibilityLabel="Floor layout, tap to move selected room">
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" pointerEvents="none">
        {!planUri&&[10,20,30,40,50,60,70,80,90].map(n=><React.Fragment key={n}><Line x1={n} y1={0} x2={n} y2={100} stroke={colors.borderStrong} strokeWidth={.12} opacity={.6}/><Line x1={0} y1={n} x2={100} y2={n} stroke={colors.borderStrong} strokeWidth={.12} opacity={.6}/></React.Fragment>)}
        <Rect x={2} y={2} width={96} height={96} rx={2} fill="none" stroke={colors.borderStrong} strokeWidth={.4}/>
        {edges.map((e,i)=>{const a=rooms.find(r=>r.id===e.from), b=rooms.find(r=>r.id===e.to);return a&&b?<Line key={i} x1={a.x*100} y1={a.y*100} x2={b.x*100} y2={b.y*100} stroke={colors.accent} strokeWidth={.58} opacity={.8} strokeDasharray={e.kind==='stairs'?'2 2':undefined}/>:null;})}
        {rooms.map(r=><Circle key={r.id} cx={r.x*100} cy={r.y*100} r={1.5} fill={colors.accent}/>)}
      </Svg>
    </Pressable>
    {rooms.map(r=><Pin key={r.id} room={r} selected={current===r.id} width={size.width} height={size.height}
      pinWidth={pinWidth} onRoom={onRoom} onMove={onMove} onDrag={onDrag}/>)}
    {rooms.length===0?<View pointerEvents="none" style={styles.empty}><Text style={styles.label}>Add a room to this floor</Text></View>:null}
  </View>;
}
const styles=StyleSheet.create({
  plan:{height:220,borderRadius:20,borderWidth:1,borderColor:colors.borderStrong,backgroundColor:'#092d21',overflow:'hidden'},
  pin:{position:'absolute',alignItems:'center',gap:3,minHeight:48},
  dot:{height:26,width:26,borderRadius:13,borderWidth:2,borderColor:colors.accent,backgroundColor:colors.canvas,alignItems:'center',justifyContent:'center'},
  core:{width:10,height:10,borderRadius:5,backgroundColor:colors.accent},
  label:{color:colors.textPrimary,fontSize:13,fontWeight:'600',backgroundColor:colors.elevated,borderRadius:9,paddingHorizontal:8,paddingVertical:4,overflow:'hidden',textAlign:'center'},
  selected:{backgroundColor:colors.accent,color:colors.accentInk},empty:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center'}
});
