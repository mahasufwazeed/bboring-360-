import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from '../theme';
import { PillButton } from '../components/ui';

type Icon = React.ComponentProps<typeof Ionicons>['name'];

export function Action({icon,label,onPress,compact=false,expanded}: {
  icon:Icon; label:string; onPress:()=>void; compact?:boolean; expanded?:boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded}}
    style={({pressed})=>[e.action,compact && e.compact,pressed && e.pressed]} onPress={onPress}>
    <Ionicons name={icon} size={21} color={colors.accent}/>
    {!compact && <Text style={e.actionText}>{label}</Text>}
  </Pressable>;
}

export function EditorTabs({plan,select}: {plan:boolean;select:(plan:boolean)=>void}) {
  return <View style={e.switch}>
    {(['Rooms','Floor plan'] as const).map((label,i)=>{
      const active=plan===(i===1);
      const color=active?colors.accentInk:colors.textPrimary;
      return <Pressable key={label} accessibilityRole="tab" accessibilityState={{selected:active}}
        onPress={()=>select(i===1)} style={[e.tab,active && e.active]}>
        <Ionicons name={i?'map-outline':'grid-outline'} color={color} size={18}/>
        <Text style={{color,fontSize:15,fontWeight:'600',flexShrink:1}}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function Details({icon,title,children}: {icon:Icon;title:string;children:React.ReactNode}) {
  const [expanded,setExpanded]=useState(false);
  return <View style={e.details}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded}} style={e.detailsRow} onPress={()=>setExpanded(v=>!v)}>
      <Ionicons name={icon} color={colors.accent} size={21}/>
      <Text style={e.detailsTitle}>{title}</Text>
      <Ionicons name={expanded?'chevron-up':'chevron-down'} color={colors.textSecondary} size={20}/>
    </Pressable>
    {expanded && <View style={{gap:12,paddingBottom:16}}>{children}</View>}
  </View>;
}

export function EmptyFloor({onAdd}: {onAdd:()=>void}) {
  return <View style={e.empty}>
    <Svg width="100%" height={124} viewBox="0 0 300 124">
      <Circle cx="149" cy="67" r="60" fill="#196344"/>
      <Path d="M21 108H279M53 115H235" stroke="#438761" strokeWidth="1.4" strokeLinecap="round"/>
      <Rect x="108" y="12" width="78" height="42" rx="3" stroke="#95C996" strokeWidth="1.6" fill="#0B432F"/>
      <Circle cx="164" cy="26" r="7" fill="#CBF875"/>
      <Path d="M112 47L131 27L148 43L155 37L182 50H112Z" fill="#68B77C"/>
      <Path d="M78 108V51M66 108H90M219 100H250M235 100V108" stroke="#B5E190" strokeWidth="2"/>
      <Path d="M67 28H88L96 53H58Z" fill="#CDF48B"/>
      <Rect x="100" y="64" width="102" height="34" rx="10" fill="#3D9562" stroke="#86C778"/>
      <Path d="M151 65V87M95 99V107M206 99V107" stroke="#B5E190" strokeWidth="2"/>
      <Rect x="113" y="71" width="20" height="18" rx="4" fill="#BBF455" transform="rotate(-9 123 80)"/>
      <Path d="M91 100V84Q91 76 99 76Q107 76 107 84V87H194V84Q194 76 202 76Q210 76 210 84V100Z" fill="#88CE70" stroke="#CEF69F" strokeWidth="1.6"/>
      <Path d="M233 87Q210 81 218 64Q231 65 233 87M234 85Q225 61 236 49Q247 66 234 85M237 86Q242 64 255 67Q255 81 237 86" fill="#80C77C"/>
      <Path d="M224 85H245L242 100H227Z" fill="#D9F2AE"/>
    </Svg>
    <Text style={e.emptyTitle}>Add your first room</Text>
    <Text style={e.hint}>Name a room, then capture a 360° view or choose one from your Library.</Text>
    <PillButton label="Add room" icon="add" onPress={onAdd}/>
  </View>;
}

export const e=StyleSheet.create({
  summary:{padding:16,gap:12,backgroundColor:colors.panel,borderRadius:21,borderWidth:1,borderColor:colors.borderStrong},
  line:{flexDirection:'row',alignItems:'center',gap:10},
  hero:{fontSize:20,fontWeight:'600',color:colors.textPrimary,letterSpacing:-.4},
  meta:{fontSize:14,lineHeight:20,color:'#BCD7C7',flexShrink:1},
  accent:{color:colors.accent,fontSize:14,fontWeight:'600'},
  track:{height:6,borderRadius:6,overflow:'hidden',backgroundColor:colors.borderStrong,flex:1},
  fill:{height:6,borderRadius:6,backgroundColor:colors.accent},
  action:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
  compact:{width:44,borderRadius:22,backgroundColor:colors.accentTint},
  actionText:{fontWeight:'600',fontSize:15,color:colors.accent},
  pressed:{opacity:.65},
  switch:{padding:4,flexDirection:'row',borderRadius:26,backgroundColor:'#072F21',gap:4},
  tab:{minHeight:44,paddingHorizontal:6,paddingVertical:6,flexDirection:'row',alignItems:'center',justifyContent:'center',borderRadius:22,gap:8,flex:1},
  active:{backgroundColor:colors.accent},
  empty:{padding:18,gap:13,borderRadius:22,backgroundColor:colors.panel},
  emptyTitle:{fontSize:21,fontWeight:'600',textAlign:'center',color:colors.textPrimary},
  hint:{fontSize:15,lineHeight:22,color:'#C0D6C8',textAlign:'center',marginBottom:6},
  room:{padding:12,borderRadius:17,borderWidth:1,borderColor:colors.borderStrong,backgroundColor:colors.panel},
  details:{backgroundColor:colors.panel,borderRadius:17,paddingHorizontal:16},
  detailsRow:{flexDirection:'row',alignItems:'center',gap:12,minHeight:56},
  detailsTitle:{flex:1,fontSize:16,fontWeight:'600',color:colors.textPrimary},
});
