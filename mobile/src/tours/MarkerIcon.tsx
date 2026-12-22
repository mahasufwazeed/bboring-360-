import React from 'react';
import {Pressable, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {colors} from '../theme';
import {iconNames, iconPaths, roomIcons, type RoomIcon} from './markerIcons';

export function MarkerIcon({icon,size=24}: {icon:keyof typeof iconPaths; size?:number}) {
  return <Svg width={size} height={size} viewBox="0 0 36 36" fill="none">
    <Circle cx={18} cy={18} r={17} stroke={colors.accent} strokeWidth={1.5}/>
    <Path transform="translate(6 6)" d={iconPaths[icon]} stroke={colors.accent} strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>;
}

export function RoomIconPicker({value,onChange}: {value:RoomIcon; onChange:(icon:RoomIcon)=>void}) {
  return <View style={{flexDirection:'row',gap:4}}>
    {roomIcons.map(icon=>{
      const active=icon===value;
      return <Pressable key={icon} accessibilityRole="radio" accessibilityLabel={iconNames[icon]}
        accessibilityState={{checked:active}} onPress={()=>onChange(icon)}
        style={{flex:1,alignItems:'center',paddingVertical:8,gap:5,borderRadius:14,borderWidth:1,
          borderColor:active?colors.accent:'transparent',backgroundColor:active?'rgba(166,234,63,.12)':'transparent'}}>
        <MarkerIcon icon={icon} size={32}/>
        <Text style={{fontSize:12,fontWeight:'600',color:active?colors.accent:colors.textPrimary}}>{iconNames[icon]}</Text>
      </Pressable>;
    })}
  </View>;
}
