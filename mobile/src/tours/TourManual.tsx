import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors as c } from '../theme';

type Topic = { title: string; icon: React.ComponentProps<typeof Ionicons>['name']; path: string[]; steps: string[]; tip: string };
export const topics: Topic[] = [
  {
    title: 'Plan your first tour', icon: 'map-outline', path: ['Property','Floor','Room'],
    steps: [
      'Choose the rooms guests should visit. Each room needs one full 360° panorama.',
      'For a practice tour, put Living Room and Dining Room on Ground Floor. Put Landing and Bedroom on First Floor.',
      'Choose an inviting place to start. Plan a return route for every doorway and staircase.',
    ],
    tip: 'You can read this guide offline. New scans use online stitching, so connect to the internet and get permission before uploading room photos.',
  },
  {
    title: 'Create a property', icon: 'business-outline', path: ['Virtual tours','+ Create property'],
    steps: [
      'Open Virtual tours from Home or the Library. Under Your properties, tap + Create property.',
      'In Property name, enter a name you will recognise, such as Sky Garden Villa.',
      'Choose a property type, such as Villa, then tap Create tour. Ground Floor is added automatically.',
    ],
    tip: 'To continue later, open Virtual tours and tap the property you already created. Keep the original scans on this phone.',
  },
  {
    title: 'Add floors and rooms', icon: 'layers-outline', path: ['Ground Floor','Add room','Save'],
    steps: [
      'In Rooms, select Ground Floor, tap Add room, type Living Room and tap Save. Repeat for Dining Room.',
      'Tap Add floor, enter First Floor and tap Save. Select that floor and add Landing and Bedroom.',
      'For a room on the wrong floor, select the room and choose the correct level under Move room to floor.',
    ],
    tip: 'Remove room deletes its links but keeps the scan in your Library. Deleting a floor removes all of its rooms and links.',
  },
  {
    title: 'Capture a full panorama', icon: 'camera-outline', path: ['Living Room','Capture room'],
    steps: [
      'Clear private items and check reflections. Select the room, tap Capture room and allow camera access.',
      'Follow the posture guide. Turn slowly around the lens, keeping it over one spot. Align with each green dot and pause for Hold still.',
      'Cover high and low angles. If prompted, tap Create when the sphere is complete. Wait for stitching before starting another room.',
    ],
    tip: 'Split door frames often mean the camera moved sideways. Use Recapture and rotate in place instead of walking around.',
  },
  {
    title: 'Attach a saved scan', icon: 'images-outline', path: ['Room','Choose from Library'],
    steps: [
      'Select a room and tap Choose from Library. Pick the panorama that matches the room.',
      'Look for Full 360° attached. If the list is empty, finish stitching a full sphere first. Partial scans cannot be used.',
      'Repeat for the other rooms. Check the scan count at the top of the property before exporting.',
    ],
    tip: 'Capture pending means you should check the processing result. For Scan missing, attach a saved full scan or capture the room again.',
  },
  {
    title: 'Link two rooms', icon: 'navigate-circle-outline', path: ['Add navigation','Tap doorway','Save arrow'],
    steps: [
      'Open a scanned room and tap Add navigation. Drag to look around, then tap a doorway in the picture.',
      'Choose the room behind the door. Its name becomes the label. Tap Save arrow.',
      'Open the other room and add an arrow back so guests can return.',
    ],
    tip: 'Tap an arrow to edit it. Tap More to rename, move or delete it.',
  },
  {
    title: 'Add stairs and notes', icon: 'swap-vertical-outline', path: ['Add navigation','Landing','Save arrow'],
    steps: [
      'In Living Room, open Add navigation and tap the stairs in the picture.',
      'Choose Landing on First Floor. The app picks Stairs for you. Tap Save arrow, then add an arrow back from Landing.',
      'To leave a note, tap a spot, then More and Note. Enter a title and message and tap Save note.',
    ],
    tip: 'Create the room at the top of the stairs before you link to it.',
  },
  {
    title: 'Set up the floor plan', icon: 'grid-outline', path: ['Connect','Floor plan','Save floor plan'],
    steps: [
      'Open Connect, pick a floor and tap Floor plan. To use your own picture, open the three dots and tap Add a picture.',
      'Drag each pin to the spot where you took the photo. You can also tap a pin, then tap its new spot.',
      'Tap Undo to reverse a move. Tap Save floor plan to keep your changes, then go back to choose another floor.',
    ],
    tip: 'Moving pins changes the map. Use Add navigation to connect rooms.',
  },
  {
    title: 'Preview the guest route', icon: 'compass-outline', path: ['Set as start','Preview tour'],
    steps: [
      'Choose a room and tap Set as start. Open Add navigation, look in the direction guests should face and tap Set start view.',
      'Go back and tap the play button at the top. Drag to look around. Test each doorway and staircase in both directions. Reset restores the opening view.',
      'Tap Map to see the route, change floors or open the floor plan. Check that every pin opens the right panorama.',
    ],
    tip: 'If Connect warns that a room is unreachable, add a hotspot from a room you can reach. Then preview again from the start.',
  },
  {
    title: 'Export and share', icon: 'share-outline', path: ['Publish','HTML or ZIP'],
    steps: [
      'Make sure every room has a full panorama. Open Publish and tap Export offline HTML for one file that opens in a browser.',
      'For a website, choose Export web ZIP. Save the ZIP, extract it and upload its contents to a static web host. Keep index.html and its folders together.',
      'Use the share sheet to save or send your export. Test it on another device. After editing the tour, export a fresh copy.',
    ],
    tip: 'If export is disabled, check for missing scans or an empty tour. ZIP exports must be smaller than 4 GB. Only share property details with permission.',
  },
];

export function TourManual({initial, close}: {initial:number; close:()=>void}) {
  const [page,setPage]=useState(initial);
  const [index,setIndex]=useState(false);
  const insets=useSafeAreaInsets();
  const topic=topics[page]!;
  const last=page===topics.length-1;
  const back=()=>index?setIndex(false):close();
  const go=(n:number)=>{setPage(n);setIndex(false);};
  return <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={back}>
    <View style={[s.root,{paddingTop:insets.top+4,paddingBottom:Math.max(insets.bottom,10)}]}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" onPress={()=>setIndex(!index)} style={s.control}>
          <Ionicons name={index?'arrow-back':'list-outline'} size={22} color={c.accent}/>
          <Text style={s.link}>{index?'Back':'Topics'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Close user manual" onPress={close} style={s.control}>
          <Text style={s.link}>Close</Text><Ionicons name="close" color={c.accent} size={21}/>
        </Pressable>
      </View>
      <ScrollView key={index?'index':page} style={{flex:1}} contentContainerStyle={s.body}>
        {index?<><Text accessibilityRole="header" style={s.title}>Virtual tour manual</Text>
          {topics.map((t,i)=><Pressable key={t.title} accessibilityRole="button" accessibilityState={{selected:i===page}} onPress={()=>go(i)} style={[s.row,s.item,i===page&&{backgroundColor:c.accentTint}]}>
            <Ionicons name={t.icon} size={22} color={c.accent}/><Text style={[s.copy,{flex:1}]}>{t.title}</Text><Ionicons name="chevron-forward" size={18} color={c.textSecondary}/>
          </Pressable>)}</>:<>
          <Text style={s.link}>User manual   /   {page+1} of {topics.length}</Text>
          <View style={{flexDirection:'row',gap:4}}>{topics.map((t,i)=><View key={t.title} style={{flex:1,height:4,borderRadius:2,backgroundColor:i<=page?c.accent:c.borderStrong}}/>)}</View>
          <Text accessibilityRole="header" style={s.title}>{topic.title}</Text>
          <View style={[s.row,s.panel,{flexWrap:'wrap'}]}>
            <Ionicons name={topic.icon} size={25} color={c.accent}/>
            {topic.path.map((part,i)=><React.Fragment key={part}>{i>0&&<Ionicons name="arrow-forward" size={15} color={c.textSecondary}/>}<Text style={s.link}>{part}</Text></React.Fragment>)}
          </View>
          {topic.steps.map((step,i)=><View key={step} style={[s.row,{alignItems:'flex-start'}]}>
            <Text style={s.num}>{i+1}</Text><Text style={[s.copy,{flex:1}]}>{step}</Text>
          </View>)}
          <View style={s.panel}><Text style={s.link}>Tip</Text><Text style={[s.copy,{fontSize:15,lineHeight:22}]}>{topic.tip}</Text></View>
        </>}
      </ScrollView>
      {!index&&<View style={s.bar}>
        <Pressable accessibilityRole="button" style={s.control} onPress={()=>page?go(page-1):setIndex(true)}><Text style={s.link}>{page?'Previous':'All topics'}</Text></Pressable>
        <Pressable accessibilityRole="button" style={[s.control,s.next]} onPress={()=>last?close():go(page+1)}><Text style={[s.link,{color:c.accentInk}]}>{last?'Done':'Next'}</Text></Pressable>
      </View>}
    </View>
  </Modal>;
}
const s=StyleSheet.create({
  root:{flex:1,backgroundColor:c.canvas},
  bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingVertical:6,gap:10},
  body:{width:'100%',maxWidth:640,alignSelf:'center',padding:20,gap:17,paddingBottom:32},
  row:{flexDirection:'row',alignItems:'center',gap:10},
  item:{minHeight:48,paddingHorizontal:10,borderRadius:10,paddingVertical:6},
  title:{fontSize:27,fontWeight:'700',color:c.textPrimary},
  copy:{fontSize:16,lineHeight:24,color:c.textPrimary},
  link:{fontSize:15,fontWeight:'700',color:c.accent,flexShrink:1},
  panel:{padding:14,borderRadius:14,backgroundColor:c.panel,gap:7},
  control:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,minHeight:46,flexShrink:1},
  next:{borderRadius:12,paddingHorizontal:30,backgroundColor:c.accent},
  num:{width:26,lineHeight:26,textAlign:'center',borderRadius:13,overflow:'hidden',fontWeight:'700',color:c.accent,backgroundColor:c.accentTint},
});
