import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { File } from 'expo-file-system';
import { colors } from '../theme';
import { buildViewerHtml } from '../components/panoramaViewerHtml';
import { getViewerPreviewUri } from '../services/viewerPreview';
import type { SavedPanoramaItem } from '../types';
import { angle, type Hotspot, type Room, type ViewAngle } from './model';

export function TourViewer({room, scan, editing, placing, idle, onPlace, onOpening, onHotspot}: {
  room: Room; scan?: SavedPanoramaItem; editing: boolean; placing: boolean; idle?: boolean;
  onPlace: (a: ViewAngle) => void; onOpening: (a: ViewAngle) => void; onHotspot: (h: Hotspot) => void;
}) {
  const ref = useRef<WebView<object>>(null);
  const [html, setHtml] = useState('');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [planet, setPlanet] = useState(false);
  const [retry, setRetry] = useState(0);
  // The room whose picture is on screen in the viewer page (it lags `room` during a transition).
  const [shownRoomId, setShownRoomId] = useState('');
  const roomRef = useRef(room);
  const readyRef = useRef(false);
  const pendingRoomId = useRef('');
  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { readyRef.current = ready; }, [ready]);
  const send = (js: string) => ref.current?.injectJavaScript(js + ';true;');
  // The first room builds the viewer page. Later rooms are handed to the open page, which walks
  // toward the tapped door and cross-fades into the next room instead of reloading.
  useEffect(() => {
    let active = true;
    if (!scan) return;
    (async () => {
      const source = scan.fileUri4k || scan.fileUri;
      let url = source;
      if (source.startsWith('file://')) {
        const preview = await getViewerPreviewUri(source, scan.id + '_tour', scan.fileUri4k ? 4096 : scan.width);
        url = 'data:image/jpeg;base64,' + await new File(preview).base64();
      }
      if (!active) return;
      const next = roomRef.current;
      pendingRoomId.current = next.id;
      const tour = {hotspots: next.hotspots, opening: next.opening};
      if (readyRef.current && ref.current) {
        setPlanet(false);
        send('window.__tourGoTo(' + JSON.stringify(url) + ',' + JSON.stringify(tour) + ')');
      } else {
        setReady(false);
        setHtml(buildViewerHtml(url, scan.width, scan.height, 360, 180, 25000, tour));
      }
    })().catch(() => { if (active) setError('Could not read this scan. Choose another scan or retry.'); });
    return () => { active = false; };
  }, [scan, room.id, retry]);
  useEffect(() => {
    if (!ready || shownRoomId !== room.id) return;
    send('window.__tourSetHotspots(' + JSON.stringify(room.hotspots) + ')');
    send('window.__tourPlace(' + String(editing && placing) + ')');
    send('window.__tourShowLabels(' + String(editing) + ')');
  }, [ready, shownRoomId, room.id, room.hotspots, editing, placing]);
  // Keep only the current room in memory. First show the existing cached preview, then sharpen
  // from the existing 4K copy, without upgrading to a memory-heavy 8K texture.
  useEffect(() => {
    let active = true;
    if (ready && scan && shownRoomId === room.id) {
      const uri = scan.fileUri4k || ((scan.width ?? 0) <= 4096 ? scan.fileUri : undefined);
      if (uri?.startsWith('file://') && (scan.width ?? 0) > 2048) {
        new File(uri).base64().then(b64 => {
          if (active) send('window.__upgradeImage(' + JSON.stringify('data:image/jpeg;base64,' + b64) + ',4096)');
        }).catch(() => {});
      }
    }
    return () => { active = false; };
  }, [ready, scan, shownRoomId, room.id]);
  const message = (event: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(event.nativeEvent.data);
      if (m.type === 'loaded' || m.type === 'roomLoaded') { setReady(true); setError(''); setShownRoomId(pendingRoomId.current); }
      if (m.type === 'retrying') { setReady(false); setError(''); }
      if (m.type === 'error') { setError(m.message || 'Unable to display this room.'); setReady(false); }
      if (m.type === 'tourPlace' && editing && placing) onPlace(angle(m));
      if (m.type === 'tourOpening' && editing) onOpening(angle(m));
      if (m.type === 'tourHotspot') { const h = room.hotspots.find(x => x.id === m.id); if (h) onHotspot(h); }
      if (m.type === 'badgeTap' && !placing) Alert.alert('Boring360', 'Captured with Boring360.');
    } catch { /* ignore malformed bridge messages */ }
  };
  return <View style={st.root}>
    {html ? <WebView<object> key={'viewer:' + retry} ref={ref} source={{html, baseUrl:'https://localhost/'}} style={st.web}
      originWhitelist={['*']} javaScriptEnabled scrollEnabled={false} onMessage={message}
      onShouldStartLoadWithRequest={r => r.url === 'https://localhost/' || r.url === 'about:blank' || r.url.startsWith('data:')}
      onError={() => setError('Unable to open the viewer.')} onRenderProcessGone={() => {setReady(false);setError('The phone closed the viewer. Retry.');}}/> : null}
    {!ready && !error && scan ? <View style={st.status}><ActivityIndicator color={colors.accent}/><Text style={st.text}>Loading room…</Text></View> : null}
    {error || !scan ? <View style={st.status}><Text style={st.text}>{error || 'Room has no saved 360° scan.'}</Text><Pressable onPress={() => {setHtml('');setError('');setReady(false);setPlanet(false);setRetry(n=>n+1);}}><Text style={st.action}>Retry</Text></Pressable></View> : null}
    {ready && editing && idle ? <Pressable accessibilityRole="button" style={st.start} onPress={()=>send('window.__tourGetView()')}>
      <Text style={st.action}>Set start view</Text>
    </Pressable>:null}
    {ready && !editing ? <View style={st.controls}>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => {setPlanet(!planet);send('window.__setTinyPlanet(' + !planet + ')');}}><Text style={st.action}>{planet?'Sphere':'Tiny planet'}</Text></Pressable>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => {setPlanet(false);send('window.__tourSetView(' + JSON.stringify(room.opening) + ')');}}><Text style={st.action}>Reset</Text></Pressable>
    </View>:null}
  </View>;
}
const st = StyleSheet.create({
  root:{flex:1,minHeight:140,backgroundColor:'#071f17',overflow:'hidden'},
  web:{flex:1,backgroundColor:'#071f17'},
  status:{...StyleSheet.absoluteFill,alignItems:'center',justifyContent:'center',padding:24,gap:12,backgroundColor:colors.canvas},
  start:{position:'absolute',bottom:14,right:14,minHeight:46,paddingHorizontal:18,borderRadius:24,justifyContent:'center',backgroundColor:colors.hudGlassStrong},
  controls:{position:'absolute',bottom:10,left:10,right:10,flexDirection:'row',justifyContent:'space-evenly',backgroundColor:colors.hudGlassStrong,padding:12,borderRadius:18},
  text:{color:colors.textPrimary,textAlign:'center'},action:{color:colors.accent,fontWeight:'700'},
});
