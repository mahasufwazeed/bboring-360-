import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors, displayFont } from '../theme';
import { PillButton } from '../components/ui';
import type { SavedPanoramaItem } from '../types';
import type { Room, Tour } from './model';

function PropertyArt() {
  return (
    <View style={s.art} accessible={false}>
      <Svg width="100%" height="100%" viewBox="0 0 360 136" preserveAspectRatio="xMidYMid slice">
        <Circle cx="240" cy="57" r="49" fill="#267655" />
        <Circle cx="256" cy="35" r="15" fill="#D4FA8B" />
        <Path d="M0 98 Q45 44 113 79 T242 78 Q315 31 360 73 V136 H0Z" fill="#206749" />
        <Path d="M0 103 Q66 74 157 97 T360 81 V136 H0Z" fill="#115138" />
        <Path d="M62 114 V55 Q63 30 69 55 L74 114 M79 114 V73 Q82 47 86 73 L89 114 M292 114 V54 Q298 21 302 54 L307 114" fill="#3A9462" />
        <Path d="M30 114 H328 M95 114 V74 L162 56 L206 72 V114 Z M144 61 V36 L201 20 L244 34 V78 L206 72 M144 36 L197 50 L244 34 M197 50 V68 M95 74 L143 86 L206 72 L272 81 V114 M143 86 V114" fill="#0B432F" stroke="#B6E996" strokeWidth="1.6" strokeLinejoin="round" />
        <Path d="M106 83 L133 90 V113 H106Z M154 91 L193 82 V113 H154Z M217 83 L259 89 V113 H217Z M206 54 L233 46 V70 L206 66Z" fill="#A6EA3F" fillOpacity=".68"/>
        <Path d="M119 85 V114 M168 87 V114 M182 84 V114 M231 85 V114 M245 87 V114 M219 49 V68" stroke="#0B432F" strokeWidth="2"/>
        <Path d="M67 121 H293 M132 128 H215 M87 39 H117 M96 32 H111 M272 62 H284" stroke="#68B18C" strokeWidth="1.5" strokeLinecap="round"/>
      </Svg>
    </View>
  );
}

function PropertyCard({tour, roomScan, open}: {
  tour: Tour;
  roomScan: (room: Room) => SavedPanoramaItem | undefined;
  open: (tour: Tour) => void;
}) {
  const [failedUri, setFailedUri] = useState<string>();
  const count = tour.rooms.length;
  const floors = tour.floors.length;
  const scans = tour.rooms.map(roomScan);
  const ready = scans.filter(Boolean).length;
  const cover = scans[tour.rooms.findIndex(r => r.id === tour.startRoomId)]?.thumbnailUri
    || scans.find(scan => scan?.thumbnailUri)?.thumbnailUri;
  const details = `${floors} ${floors === 1 ? 'floor' : 'floors'}   ·   ${count} ${count === 1 ? 'room' : 'rooms'}`;
  const progress = count ? `${ready} of ${count} scanned` : 'Add your first room';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${tour.name}, ${tour.propertyType}, ${details}, ${progress}`}
      onPress={() => open(tour)} style={({pressed}) => [s.card, pressed && s.pressed]}>
      <View style={s.cover}>
        {cover && cover !== failedUri
          ? <Image resizeMode="cover" style={StyleSheet.absoluteFill} source={{uri:cover}} onError={() => setFailedUri(cover)} />
          : <PropertyArt />}
        <View style={s.tag}><Text style={s.tagText}>{tour.propertyType}</Text></View>
      </View>
      <View style={s.body}>
        <View style={s.line}>
          <View style={s.description}>
            <Text style={s.name} numberOfLines={2}>{tour.name}</Text>
            <Text style={s.meta}>{details}</Text>
          </View>
          <View style={s.arrow}><Ionicons name="arrow-forward" size={21} color={colors.accent}/></View>
        </View>
        {count ? (
          <View style={s.line}>
            <View style={s.track}><View style={[s.fill,{width:`${100 * ready / count}%`}]}/></View>
            <Text style={s.progress}>{progress}</Text>
          </View>
        ) : (
          <View style={s.next}>
            <Ionicons name="add-circle-outline" size={19} color={colors.accent}/>
            <Text style={s.progress}>{progress}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

export function PropertyList({tours, roomScan, open, create, help, intro}: {
  tours: Tour[];
  roomScan: (room: Room) => SavedPanoramaItem | undefined;
  open: (tour: Tour) => void;
  create: () => void;
  help: () => void;
  intro?: () => void;
}) {
  const [query,setQuery] = useState('');
  const key = query.trim().toLowerCase();
  const results = tours.filter(t => t.name.toLowerCase().includes(key));
  return (
    <View style={s.list}>
      <Text accessibilityRole="header" style={s.heading}>Your <Text style={s.accent}>properties.</Text></Text>
      {!tours.length && <View style={s.empty}>
        <PropertyArt/>
        <Text style={s.name}>Build your first tour</Text>
        <Text style={s.hint}>Start with a property. Add rooms, then link your 360° scans so guests can explore.</Text>
      </View>}
      <PillButton label="Create property" icon="add" onPress={create}/>
      {tours.length >= 5 && <View style={s.search}>
        <Ionicons name="search-outline" color={colors.textSecondary} size={20}/>
        <TextInput accessibilityLabel="Search properties" placeholder="Search properties" placeholderTextColor={colors.textSecondary}
          value={query} onChangeText={setQuery} style={s.input} autoCorrect={false}/>
        {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} onPress={()=>setQuery('')}>
          <Ionicons name="close-circle" color={colors.textSecondary} size={22}/>
        </Pressable>}
      </View>}
      {results.map(t => <PropertyCard key={t.id} tour={t} roomScan={roomScan} open={open}/>)}
      {!!tours.length && !results.length && <Text style={s.hint}>No matches. Try a different property name.</Text>}
      <Pressable accessibilityRole="button" onPress={help} style={({pressed})=>[s.guide, pressed && s.pressed]}>
        <Ionicons name="book-outline" size={20} color={colors.accent}/>
        <Text style={s.link}>Virtual tour user manual</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textSecondary}/>
      </Pressable>
      {intro && <Pressable accessibilityRole="button" onPress={intro} style={({pressed})=>[s.guide, pressed && s.pressed]}>
        <Ionicons name="play-circle-outline" size={20} color={colors.accent}/>
        <Text style={s.link}>How virtual tours work</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textSecondary}/>
      </Pressable>}
    </View>
  );
}

const s = StyleSheet.create({
  list:{gap:18,paddingHorizontal:4,paddingTop:4},
  heading:{fontFamily:displayFont,fontSize:34,fontWeight:'300',letterSpacing:-.7,color:colors.textPrimary},
  accent:{color:colors.accent},
  card:{borderRadius:22,borderWidth:1,borderColor:colors.borderStrong,backgroundColor:colors.panel,overflow:'hidden'},
  cover:{height:136,backgroundColor:colors.elevated},
  art:{width:'100%',height:136,backgroundColor:'#14593F'},
  tag:{position:'absolute',top:12,left:12,backgroundColor:colors.hudGlassStrong,paddingVertical:6,paddingHorizontal:12,borderRadius:24},
  tagText:{fontSize:13,fontWeight:'600',color:colors.textPrimary},
  body:{padding:16,gap:15},
  line:{flexDirection:'row',gap:12,alignItems:'center'},
  description:{flex:1,gap:5},
  name:{fontSize:21,fontWeight:'600',color:colors.textPrimary,letterSpacing:-.4},
  meta:{fontSize:14,color:'#C0D6C8'},
  arrow:{width:40,height:40,borderRadius:20,backgroundColor:colors.accentTint,alignItems:'center',justifyContent:'center'},
  progress:{fontSize:14,fontWeight:'600',color:colors.accent,flexShrink:1},
  track:{flex:1,height:6,borderRadius:6,backgroundColor:colors.borderStrong,overflow:'hidden'},
  fill:{height:6,borderRadius:6,backgroundColor:colors.accent},
  next:{flexDirection:'row',gap:7,alignItems:'center',paddingTop:13,borderTopColor:colors.borderStrong,borderTopWidth:1},
  search:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:colors.panel,paddingHorizontal:16,borderRadius:25},
  input:{flex:1,color:colors.textPrimary,fontSize:16,minHeight:48},
  guide:{flexDirection:'row',justifyContent:'center',gap:9,alignItems:'center',minHeight:48},
  link:{fontSize:15,color:colors.textPrimary,flexShrink:1},
  pressed:{opacity:.82},
  empty:{alignItems:'center',gap:14,borderRadius:22,overflow:'hidden',backgroundColor:colors.panel,paddingBottom:24},
  hint:{fontSize:15,lineHeight:22,textAlign:'center',paddingHorizontal:22,color:'#C0D6C8'},
});
