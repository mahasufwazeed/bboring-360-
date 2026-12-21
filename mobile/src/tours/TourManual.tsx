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
    title: 'Add floors and rooms', icon: 'layers-outline', path: ['Ground Floor','+ Room','Save'],
    steps: [
      'Select Ground Floor, tap + Room, type Living Room and tap Save. Repeat for Dining Room.',
      'Tap + Floor, enter First Floor and tap Save. Select that floor and add Landing and Bedroom.',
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
      'Repeat for the other rooms. Check the rooms ready count at the top of the property before exporting.',
    ],
    tip: 'Capture pending means you should check the processing result. For Scan missing, attach a saved full scan or capture the room again.',
  },
  {
    title: 'Link rooms with doors', icon: 'navigate-circle-outline', path: ['Navigation hotspots','+ Place hotspot'],
    steps: [
      'Select a scanned room and open Navigation hotspots. Face the doorway, tap + Place hotspot and tap the doorway in the image.',
      'Select Door. Under Destination room, choose Dining Room. Check the Label and tap Save.',
      'Open Dining Room and add a Door back to Living Room. Each hotspot works in one direction.',
    ],
    tip: 'Tap an existing marker in the editor to change it. Use Move point, tap its new position and save. Delete hotspot removes only that marker.',
  },
  {
    title: 'Add stairs and notes', icon: 'swap-vertical-outline', path: ['Stair','First Floor','Landing'],
    steps: [
      'In Living Room, open Navigation hotspots. Tap + Place hotspot, tap the stairs and choose Stair.',
      'Select Landing on First Floor, label it Up to Landing and save. In Landing, add a Stair back to Living Room.',
      'For a note, place another hotspot and choose Info. Fill in Label and Information, then tap Save. Guests can tap it to read the message.',
    ],
    tip: 'A Stair needs a destination room, not just a floor. Create a landing room first if the staircase has no clear destination.',
  },
  {
    title: 'Set up the floor plan', icon: 'grid-outline', path: ['Select room','Tap the plan'],
    steps: [
      'Select a floor. Under Interactive floor plan, use the built-in grid or tap Import floor plan image and choose a picture.',
      'Select a room in the room list. Tap its location on the plan. Repeat for each room, keeping the names apart.',
      'Switch floors to place the upstairs rooms. Use Replace floor plan to change the background image.',
    ],
    tip: 'Moving a pin only changes its location on the plan. To link rooms inside the panorama, use Navigation hotspots.',
  },
  {
    title: 'Preview the guest route', icon: 'compass-outline', path: ['Set as start','Preview tour'],
    steps: [
      'Select Living Room and tap Set as start if needed. Open Navigation hotspots, face the doorway and tap Set opening view in Sphere mode.',
      'Go back and tap Preview tour. Drag to look around. Test each doorway and staircase in both directions. Reset restores the opening view.',
      'Try the floor tabs, room names and Floor plan. Check that every pin opens the right panorama.',
    ],
    tip: 'If Room connections warns that a room is unreachable, add a hotspot from a room you can reach. Then preview again from the start.',
  },
  {
    title: 'Export and share', icon: 'share-outline', path: ['Export & publish','HTML or ZIP'],
    steps: [
      'Make sure every room has a full panorama. Under Export & publish, tap Export offline HTML for one file that opens in a browser.',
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
