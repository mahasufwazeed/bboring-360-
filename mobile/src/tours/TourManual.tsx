import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

// Native driver for transform/opacity on phones; the web build has no native driver.
const NATIVE = Platform.OS !== 'web';

/** Follows the system "Reduce motion" setting: when it is on, everything appears without movement. */
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(v => { if (live) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduce;
}

/** A 0 → 1 value that repeats forever (paused when motion is reduced). */
function useLoop(duration: number, reduce: boolean) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { v.setValue(0); return; }
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: NATIVE }));
    a.start();
    return () => a.stop();
  }, [v, duration, reduce]);
  return v;
}

/** Values that rise 0 → 1 one after another when the component mounts. */
function useStagger(count: number, reduce: boolean, gap = 70) {
  const values = useMemo(() => Array.from({ length: count }, () => new Animated.Value(reduce ? 1 : 0)), [count, reduce]);
  useEffect(() => {
    if (reduce) return;
    const a = Animated.stagger(gap, values.map(v => Animated.timing(v, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE })));
    a.start();
    return () => a.stop();
  }, [values, reduce, gap]);
  return values;
}

const rise = (v: Animated.Value, from = 16) => ({
  opacity: v,
  transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }],
});

/** The page picture: the topic icon floating in a glowing core, with two orbits like the logo. */
function Hero({ icon, reduce, appear }: { icon: Topic['icon']; reduce: boolean; appear: Animated.Value }) {
  const spin = useLoop(12000, reduce);
  const pulse = useLoop(2400, reduce);
  const bob = useLoop(3400, reduce);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const rotateBack = spin.interpolate({ inputRange: [0, 1], outputRange: ['200deg', '-160deg'] });
  const haloScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] });
  const haloOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.42, 0] });
  const float = bob.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -7, 0] });
  const pop = appear.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return <Animated.View style={[s.hero, { opacity: appear, transform: [{ scale: pop }] }]} importantForAccessibility="no-hide-descendants">
    <View style={s.heroGlow} />
    <Animated.View style={[s.ring, s.ringOuter, { transform: [{ rotate }] }]}>
      <View style={[s.dot, { top: -6, left: 69 }]} />
    </Animated.View>
    <Animated.View style={[s.ring, s.ringInner, { transform: [{ rotate: rotateBack }] }]}>
      <View style={[s.dot, s.dotSmall, { bottom: -4, left: 50 }]} />
    </Animated.View>
    <Animated.View style={[s.halo, { opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />
    <Animated.View style={[s.core, { transform: [{ translateY: float }] }]}>
      <Ionicons name={icon} size={34} color={c.accentInk} />
    </Animated.View>
  </Animated.View>;
}

/** One manual page. It is keyed by page, so each visit replays the entrance. */
function Page({ topic, page, dir, reduce }: { topic: Topic; page: number; dir: number; reduce: boolean }) {
  // hero, label, title, path, 3 steps, tip
  const parts = useStagger(4 + topic.steps.length + 1, reduce);
  const [slide] = useState(() => new Animated.Value(reduce || !dir ? 0 : dir * 48));
  const [fill] = useState(() => new Animated.Value(reduce ? 1 : 0));
  useEffect(() => {
    if (reduce) return;
    Animated.timing(slide, { toValue: 0, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
    Animated.timing(fill, { toValue: 1, duration: 520, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [slide, fill, reduce]);
  const width = fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const steps = 4;
  return <Animated.View style={{ gap: 13, transform: [{ translateX: slide }] }}>
    <Hero icon={topic.icon} reduce={reduce} appear={parts[0]!} />
    <Animated.View style={[{ gap: 10 }, rise(parts[1]!)]}>
      <Text style={s.link}>User manual   /   {page + 1} of {topics.length}</Text>
      <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Page ${page + 1} of ${topics.length}`}>
        {topics.map((t, i) => <View key={t.title} style={s.seg}>
          {i < page ? <View style={s.segFill} /> : i === page ? <Animated.View style={[s.segFill, { width }]} /> : null}
        </View>)}
      </View>
    </Animated.View>
    <Animated.Text accessibilityRole="header" style={[s.title, rise(parts[2]!)]}>{topic.title}</Animated.Text>
    <Animated.View style={[s.row, s.panel, s.path, rise(parts[3]!)]}>
      <Ionicons name={topic.icon} size={22} color={c.accent} />
      {topic.path.map((part, i) => <React.Fragment key={part}>
        {i > 0 && <Ionicons name="arrow-forward" size={15} color={c.textSecondary} />}
        <Text style={s.link}>{part}</Text>
      </React.Fragment>)}
    </Animated.View>
    {topic.steps.map((step, i) => {
      const v = parts[steps + i]!;
      const pop = v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.3, 1.15, 1] });
      return <Animated.View key={step} style={[s.row, s.step, rise(v, 20)]}>
        <Animated.View style={[s.numWrap, { transform: [{ scale: pop }] }]}><Text style={s.num}>{i + 1}</Text></Animated.View>
        <Text style={[s.copy, { flex: 1 }]}>{step}</Text>
      </Animated.View>;
    })}
    <Animated.View style={[s.panel, s.tip, rise(parts[parts.length - 1]!, 22)]}>
      <View style={s.row}><Ionicons name="bulb-outline" size={18} color={c.accent} /><Text style={s.link}>Tip</Text></View>
      <Text style={[s.copy, { fontSize: 15, lineHeight: 22 }]}>{topic.tip}</Text>
    </Animated.View>
  </Animated.View>;
}

function TopicList({ page, go, reduce }: { page: number; go: (n: number) => void; reduce: boolean }) {
  const parts = useStagger(topics.length + 1, reduce, 45);
  return <>
    <Animated.Text accessibilityRole="header" style={[s.title, rise(parts[0]!)]}>Virtual tour manual</Animated.Text>
    {topics.map((t, i) => <Animated.View key={t.title} style={rise(parts[i + 1]!, 18)}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: i === page }} onPress={() => go(i)}
        style={({ pressed }) => [s.row, s.item, i === page && { backgroundColor: c.accentTint }, pressed && s.pressed]}>
        <View style={s.itemIcon}><Ionicons name={t.icon} size={20} color={c.accent} /></View>
        <Text style={[s.copy, { flex: 1 }]}>{t.title}</Text>
        <Text style={s.itemNum}>{i + 1}</Text>
        <Ionicons name="chevron-forward" size={18} color={c.textSecondary} />
      </Pressable>
    </Animated.View>)}
  </>;
}

export function TourManual({initial, close}: {initial:number; close:()=>void}) {
  const [page,setPage]=useState(initial);
  const [dir,setDir]=useState(0);
  const [index,setIndex]=useState(false);
  const insets=useSafeAreaInsets();
  const reduce=useReduceMotion();
  const topic=topics[page]!;
  const last=page===topics.length-1;
  const back=()=>index?setIndex(false):close();
  const go=useCallback((n:number)=>{setDir(Math.sign(n-page));setPage(n);setIndex(false);},[page]);
  // Swipe left / right between pages (a mostly sideways drag; vertical drags still scroll).
  const swipe=useMemo(()=>PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>!index&&Math.abs(g.dx)>24&&Math.abs(g.dx)>Math.abs(g.dy)*1.6,
    onPanResponderRelease:(_,g)=>{
      if(g.dx<-60&&page<topics.length-1)go(page+1);
      else if(g.dx>60&&page>0)go(page-1);
    },
  }),[index,page,go]);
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
      <View style={{flex:1,overflow:'hidden'}} {...swipe.panHandlers}>
        <ScrollView key={index?'index':page} style={{flex:1}} contentContainerStyle={s.body}>
          {index?<TopicList page={page} go={go} reduce={reduce}/>:<Page topic={topic} page={page} dir={dir} reduce={reduce}/>}
        </ScrollView>
      </View>
      {!index&&<View style={s.bar}>
        <Pressable accessibilityRole="button" style={({pressed})=>[s.control,pressed&&s.pressed]} onPress={()=>page?go(page-1):setIndex(true)}>
          {page?<Ionicons name="arrow-back" size={18} color={c.accent}/>:null}
          <Text style={s.link}>{page?'Previous':'All topics'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={({pressed})=>[s.control,s.next,pressed&&s.pressed]} onPress={()=>last?close():go(page+1)}>
          <Text style={[s.link,{color:c.accentInk}]}>{last?'Done':'Next'}</Text>
          <Ionicons name={last?'checkmark':'arrow-forward'} size={18} color={c.accentInk}/>
        </Pressable>
      </View>}
    </View>
  </Modal>;
}
const s=StyleSheet.create({
  root:{flex:1,backgroundColor:c.canvas},
  bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingVertical:6,gap:10},
  body:{width:'100%',maxWidth:640,alignSelf:'center',padding:20,gap:17,paddingBottom:32},
  row:{flexDirection:'row',alignItems:'center',gap:10},
  item:{minHeight:56,paddingHorizontal:10,borderRadius:14,paddingVertical:8},
  itemIcon:{width:38,height:38,borderRadius:19,alignItems:'center',justifyContent:'center',backgroundColor:c.accentTint},
  itemNum:{fontSize:13,fontWeight:'700',color:c.textSecondary},
  title:{fontSize:27,fontWeight:'700',color:c.textPrimary},
  copy:{fontSize:16,lineHeight:24,color:c.textPrimary},
  link:{fontSize:15,fontWeight:'700',color:c.accent,flexShrink:1},
  panel:{padding:14,borderRadius:16,backgroundColor:c.panel,gap:7},
  path:{flexWrap:'wrap',borderWidth:1,borderColor:'rgba(166, 234, 63, 0.28)'},
  step:{alignItems:'flex-start',paddingVertical:9,paddingHorizontal:11,borderRadius:16,backgroundColor:'rgba(255, 255, 255, 0.04)'},
  tip:{borderLeftWidth:3,borderLeftColor:c.accent},
  control:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,minHeight:46,flexShrink:1},
  next:{borderRadius:14,paddingHorizontal:26,backgroundColor:c.accent,shadowColor:c.accent,shadowOpacity:0.35,shadowRadius:12,shadowOffset:{width:0,height:4},elevation:4},
  pressed:{opacity:0.85,transform:[{scale:0.96}]},
  seg:{flex:1,height:5,borderRadius:3,backgroundColor:c.borderStrong,overflow:'hidden'},
  segFill:{position:'absolute',left:0,top:0,bottom:0,width:'100%',borderRadius:3,backgroundColor:c.accent},
  numWrap:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.accent},
  num:{fontWeight:'800',fontSize:14,color:c.accentInk},
  hero:{height:140,alignItems:'center',justifyContent:'center',marginVertical:-4},
  heroGlow:{position:'absolute',width:170,height:170,borderRadius:85,backgroundColor:'rgba(166, 234, 63, 0.07)'},
  ring:{position:'absolute',borderWidth:1.5,borderColor:'rgba(166, 234, 63, 0.35)'},
  ringOuter:{width:150,height:150,borderRadius:75},
  ringInner:{width:108,height:108,borderRadius:54,borderColor:'rgba(166, 234, 63, 0.22)',borderStyle:'dashed'},
  dot:{position:'absolute',width:11,height:11,borderRadius:6,backgroundColor:c.accent,shadowColor:c.accent,shadowOpacity:0.8,shadowRadius:6,shadowOffset:{width:0,height:0}},
  dotSmall:{width:8,height:8,borderRadius:4,backgroundColor:c.textPrimary},
  halo:{position:'absolute',width:74,height:74,borderRadius:37,backgroundColor:c.accent},
  core:{width:74,height:74,borderRadius:37,alignItems:'center',justifyContent:'center',backgroundColor:c.accent,shadowColor:c.accent,shadowOpacity:0.5,shadowRadius:16,shadowOffset:{width:0,height:0},elevation:8},
});
