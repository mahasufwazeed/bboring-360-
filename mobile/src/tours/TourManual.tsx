import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors as c } from '../theme';
import { TourIntro } from './TourIntro';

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

/** How long each step is shown before the demo moves to the next one. */
const STEP_MS = 3400;
const ROW = 40, ROW_GAP = 8, TOP = 46, FINGER = 26;

/**
 * A small phone screen that acts out the page: a finger moves to each
 * button named in the path, taps it (ripple) and the button lights up,
 * in time with the step that is highlighted below.
 */
function Demo({ topic, phase, reduce, appear }: { topic: Topic; phase: number; reduce: boolean; appear: Animated.Value }) {
  const active = Math.min(phase, topic.path.length - 1);
  const [pos] = useState(() => new Animated.Value(active));
  const [tap] = useState(() => new Animated.Value(reduce ? 1 : 0));
  useEffect(() => {
    if (reduce) { pos.setValue(active); tap.setValue(1); return; }
    tap.setValue(0);
    const a = Animated.sequence([
      Animated.spring(pos, { toValue: active, friction: 7, tension: 55, useNativeDriver: NATIVE }),
      Animated.timing(tap, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: NATIVE }),
    ]);
    a.start();
    return () => a.stop();
  }, [active, phase, reduce, pos, tap]);
  const y0 = TOP + ROW / 2 - FINGER / 2;
  const y = pos.interpolate({ inputRange: [0, 1], outputRange: [y0, y0 + ROW + ROW_GAP], extrapolate: 'extend' });
  const press = tap.interpolate({ inputRange: [0, 0.15, 0.4, 1], outputRange: [1, 0.78, 1, 1] });
  const ripple = tap.interpolate({ inputRange: [0, 1], outputRange: [0.4, 2.4] });
  const rippleOpacity = tap.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.65, 0] });
  const lit = tap.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] });
  const pop = appear.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });
  const height = TOP + topic.path.length * (ROW + ROW_GAP) + 6;
  return <Animated.View style={[s.demoWrap, { opacity: appear, transform: [{ scale: pop }] }]} importantForAccessibility="no-hide-descendants">
    <View style={[s.screen, { height }]}>
      <View style={s.screenBar}>
        <View style={s.screenIcon}><Ionicons name={topic.icon} size={15} color={c.accentInk} /></View>
        <Text style={s.screenTitle} numberOfLines={1}>{topic.title}</Text>
        <View style={s.screenDots}><View style={s.screenDot} /><View style={s.screenDot} /></View>
      </View>
      {topic.path.map((part, i) => <View key={part} style={[s.demoRow, i === 0 && { marginTop: TOP - 38 }]}>
        {i === active && <Animated.View style={[StyleSheet.absoluteFill, s.demoRowLit, { opacity: lit }]} />}
        <Text style={[s.demoText, i < active && { color: c.textSecondary }]} numberOfLines={1}>{part}</Text>
        {i < active
          ? <Ionicons name="checkmark-circle" size={18} color={c.accent} />
          : <Ionicons name="chevron-forward" size={15} color={c.textSecondary} />}
      </View>)}
      <Animated.View style={[s.finger, { transform: [{ translateY: y }] }]}>
        <Animated.View style={[s.ripple, { opacity: rippleOpacity, transform: [{ scale: ripple }] }]} />
        <Animated.View style={[s.fingerDot, { transform: [{ scale: press }] }]} />
      </Animated.View>
    </View>
  </Animated.View>;
}

/** One manual page. It is keyed by page, so each visit replays the entrance. */
function Page({ topic, page, dir, reduce }: { topic: Topic; page: number; dir: number; reduce: boolean }) {
  // demo, label, title, steps…, tip
  const parts = useStagger(3 + topic.steps.length + 1, reduce);
  const [slide] = useState(() => new Animated.Value(reduce || !dir ? 0 : dir * 48));
  const [fill] = useState(() => new Animated.Value(reduce ? 1 : 0));
  useEffect(() => {
    if (reduce) return;
    Animated.timing(slide, { toValue: 0, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE }).start();
    Animated.timing(fill, { toValue: 1, duration: 520, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [slide, fill, reduce]);
  const width = fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  // The step being acted out. It moves on by itself; tapping a step replays it.
  const [phase, setPhase] = useState(0);
  const [tick, setTick] = useState(0);
  const count = topic.steps.length;
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setPhase(p => (p + 1) % count), STEP_MS);
    return () => clearInterval(t);
  }, [reduce, tick, count]);
  const [timer] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    timer.setValue(0);
    const a = Animated.timing(timer, { toValue: 1, duration: STEP_MS, easing: Easing.linear, useNativeDriver: false });
    a.start();
    return () => a.stop();
  }, [phase, tick, reduce, timer]);
  const timerWidth = timer.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  const select = (i: number) => { setPhase(i); setTick(t => t + 1); };

  return <Animated.View style={{ gap: 13, transform: [{ translateX: slide }] }}>
    <Demo topic={topic} phase={phase} reduce={reduce} appear={parts[0]!} />
    <Animated.View style={[{ gap: 10 }, rise(parts[1]!)]}>
      <Text style={s.link}>User manual   /   {page + 1} of {topics.length}</Text>
      <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Page ${page + 1} of ${topics.length}`}>
        {topics.map((t, i) => <View key={t.title} style={s.seg}>
          {i < page ? <View style={s.segFill} /> : i === page ? <Animated.View style={[s.segFill, { width }]} /> : null}
        </View>)}
      </View>
    </Animated.View>
    <Animated.Text accessibilityRole="header" style={[s.title, rise(parts[2]!)]}>{topic.title}</Animated.Text>
    {topic.steps.map((step, i) => {
      const v = parts[3 + i]!;
      const on = i === phase;
      const pop = v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.3, 1.15, 1] });
      return <Animated.View key={step} style={rise(v, 20)}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Step ${i + 1}: ${step}`} accessibilityState={{ selected: on }}
          onPress={() => select(i)} style={({ pressed }) => [s.row, s.step, on && s.stepOn, !on && !reduce && s.stepIdle, pressed && s.pressed]}>
          <Animated.View style={[s.numWrap, !on && s.numIdle, { transform: [{ scale: pop }] }]}>
            <Text style={[s.num, !on && { color: c.accent }]}>{i + 1}</Text>
          </Animated.View>
          <Text style={[s.copy, { flex: 1 }]}>{step}</Text>
          {on && !reduce && <Animated.View style={[s.stepTimer, { width: timerWidth }]} />}
        </Pressable>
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
  const [watch,setWatch]=useState(false);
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
    {watch&&<TourIntro initial={page} doneLabel="Back to the manual" onDone={()=>setWatch(false)}/>}
    <View style={[s.root,{paddingTop:insets.top+4,paddingBottom:Math.max(insets.bottom,10)}]}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" onPress={()=>setIndex(!index)} style={s.control}>
          <Ionicons name={index?'arrow-back':'list-outline'} size={22} color={c.accent}/>
          <Text style={s.link}>{index?'Back':'Topics'}</Text>
        </Pressable>
        {!index&&<Pressable accessibilityRole="button" accessibilityLabel="Watch this step animated" onPress={()=>setWatch(true)} style={({pressed})=>[s.control,s.watch,pressed&&s.pressed]}>
          <Ionicons name="play-circle" size={20} color={c.accentInk}/><Text style={[s.link,{color:c.accentInk}]}>Watch</Text>
        </Pressable>}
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
  step:{alignItems:'flex-start',paddingVertical:9,paddingHorizontal:11,borderRadius:16,overflow:'hidden',borderWidth:1.5,borderColor:'transparent',backgroundColor:'rgba(255, 255, 255, 0.04)'},
  tip:{borderLeftWidth:3,borderLeftColor:c.accent},
  control:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,minHeight:46,flexShrink:1},
  next:{borderRadius:14,paddingHorizontal:26,backgroundColor:c.accent,shadowColor:c.accent,shadowOpacity:0.35,shadowRadius:12,shadowOffset:{width:0,height:4},elevation:4},
  pressed:{opacity:0.85,transform:[{scale:0.96}]},
  watch:{minHeight:36,borderRadius:18,paddingHorizontal:14,backgroundColor:c.accent},
  seg:{flex:1,height:5,borderRadius:3,backgroundColor:c.borderStrong,overflow:'hidden'},
  segFill:{position:'absolute',left:0,top:0,bottom:0,width:'100%',borderRadius:3,backgroundColor:c.accent},
  numWrap:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:c.accent},
  num:{fontWeight:'800',fontSize:14,color:c.accentInk},
  numIdle:{backgroundColor:c.accentTint},
  stepOn:{borderColor:c.accent,backgroundColor:c.accentTint},
  stepIdle:{opacity:0.62},
  stepTimer:{position:'absolute',left:0,bottom:0,height:3,backgroundColor:c.accent},
  demoWrap:{alignItems:'center',paddingVertical:4},
  screen:{width:'100%',maxWidth:300,borderRadius:22,padding:10,backgroundColor:c.panel,borderWidth:1,borderColor:'rgba(166, 234, 63, 0.25)',shadowColor:'#000',shadowOpacity:0.3,shadowRadius:14,shadowOffset:{width:0,height:6},elevation:6},
  screenBar:{flexDirection:'row',alignItems:'center',gap:8,height:28},
  screenIcon:{width:24,height:24,borderRadius:12,alignItems:'center',justifyContent:'center',backgroundColor:c.accent},
  screenTitle:{flex:1,fontSize:13,fontWeight:'700',color:c.textPrimary},
  screenDots:{flexDirection:'row',gap:4},
  screenDot:{width:5,height:5,borderRadius:3,backgroundColor:c.textSecondary},
  demoRow:{height:40,marginTop:8,borderRadius:12,paddingHorizontal:12,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,overflow:'hidden',backgroundColor:'rgba(255, 255, 255, 0.06)'},
  demoRowLit:{backgroundColor:'rgba(166, 234, 63, 0.3)',borderWidth:1.5,borderColor:c.accent,borderRadius:12},
  demoText:{flexShrink:1,fontSize:14,fontWeight:'700',color:c.textPrimary},
  finger:{position:'absolute',top:0,right:46,width:26,height:26,alignItems:'center',justifyContent:'center'},
  fingerDot:{width:26,height:26,borderRadius:13,backgroundColor:'rgba(255, 255, 255, 0.92)',borderWidth:2,borderColor:c.accent,shadowColor:'#000',shadowOpacity:0.35,shadowRadius:6,shadowOffset:{width:0,height:2},elevation:5},
  ripple:{position:'absolute',width:26,height:26,borderRadius:13,backgroundColor:c.accent},
});
