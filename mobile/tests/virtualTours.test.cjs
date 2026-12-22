// Run: node --test tests/virtualTours.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const Module=require('node:module');
const ts=require('typescript');
const path=require('node:path');
const memory=new Map();
const load=Module._load;
Module._load=function(name,...args){
  if(name==='@react-native-async-storage/async-storage')return {getItem:async k=>memory.get(k)||null,setItem:async(k,v)=>{memory.set(k,v);}};
  if(name==='react-native')return {Platform:{select:v=>v.default,OS:'android'}};
  if(['expo-file-system','expo-image-manipulator','expo-sharing'].includes(name))return {};
  return load.call(this,name,...args);
};
require.extensions['.ts']=(mod,filename)=>mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename);
global.__DEV__=false;
const model=require('../src/tours/model.ts');
const storage=require('../src/tours/storage.ts');
const {TOUR_PROJECTION_JS}=require('../src/tours/projection.ts');
const {zipLocal,zipCentral,zipEnd,crc32}=require('../src/tours/zip.ts');
const {buildViewerHtml}=require('../src/components/panoramaViewerHtml.ts');
const {browserTemplate,HTML_START,HTML_RUN,safeJson}=require('../src/tours/exportTour.ts');
const projections=new Function(TOUR_PROJECTION_JS+'; return {tourProject,tourUnproject};')();
function delta(a,b){return Math.abs(model.wrapYaw(a-b));}
test('3-room, two-floor graph, removal, starting scene and partial-scan filtering',()=>{
  let t=model.createTour('Sky Garden','Villa');t=model.addFloor(t,'First Floor');
  t=model.addRoom(t,t.floors[0].id,'Living');t=model.addRoom(t,t.floors[0].id,'Kitchen');t=model.addRoom(t,t.floors[1].id,'Landing');
  const [a,b,c]=t.rooms;
  const h=(target,kind='room')=>({id:model.newId(),kind,label:'go',targetRoomId:target,yawDeg:179,pitchDeg:0});
  t=model.updateRoom(t,a.id,{hotspots:[h(b.id),h(c.id,'stairs')]});
  t=model.updateRoom(t,b.id,{hotspots:[h(a.id),h(c.id,'stairs')]});
  assert.equal(model.graphEdges(t).length,4);assert.equal(model.reachableRooms(t,a.id).size,3);
  t=model.removeFloor(t,t.floors[1].id);assert.equal(t.rooms.length,2);assert.equal(model.graphEdges(t).length,2);
  t=model.removeRooms(t,[a.id]);assert.equal(t.startRoomId,b.id);assert.equal(model.graphEdges(t).length,0);
  assert.equal(model.eligibleScan({isPartial:true}),false);assert.equal(model.eligibleScan({isPartial:false,haov:200}),false);
  assert.equal(model.eligibleScan({isPartial:false,haov:360,vaov:180}),true);
});
test('screen/sphere round-trip matches shader across seams, poles, zoom and tiny planet',()=>{
  for(const state of [{yaw:179,pitch:0,hfov:55,stereo:0},{yaw:-179,pitch:89.5,hfov:95,stereo:0},{yaw:90,pitch:-90,hfov:275,stereo:1},{yaw:-60,pitch:-30,hfov:180,stereo:.5}]){
    for(const [x,y] of [[20,20],[200,400],[380,30],[200,780],[60,550]]){
      const a=projections.tourUnproject(x,y,state,400,800);
      assert.ok(Number.isFinite(a.yawDeg)&&Number.isFinite(a.pitchDeg));
      const p=projections.tourProject(a.yawDeg,a.pitchDeg,state,400,800);
      assert.ok(p);assert.ok(Math.abs(p.x-x)<1e-6&&Math.abs(p.y-y)<1e-6,JSON.stringify({p,x,y,state}));
    }
  }
  const seam=projections.tourProject(-179,0,{yaw:179,pitch:0,hfov:55,stereo:0},400,800);
  assert.ok(seam.x>200&&seam.x<220);
  for(const p of [-90,90]){
    const point=projections.tourProject(179,p,{yaw:-179,pitch:p,hfov:55,stereo:0},400,800);
    assert.ok(Math.abs(point.x-200)<1e-6&&Math.abs(point.y-400)<1e-6);
  }
});
test('persistent tours, capture job recovery and deleted-room links',async()=>{
  let t=model.createTour('Hotel','Hotel');t=model.addRoom(t,t.floors[0].id,'Lobby');
  const room=t.rooms[0];t=model.updateRoom(t,room.id,{captureDraftId:'draft-1'});
  await storage.saveTour(t);await storage.markTourCaptureJob('draft-1','job-1');
  await storage.reconcileTourScans([{id:'scan-1',jobId:'job-1',isPartial:false,isFull360:true}]);
  let [reopened]=await storage.loadTours();assert.equal(reopened.rooms[0].scanId,'scan-1');assert.equal(reopened.rooms[0].captureDraftId,undefined);
  await storage.saveTour(model.updateRoom(reopened,room.id,{captureDraftId:'draft-2'}));
  await storage.attachCompletedRoom('draft-2',{id:'partial',jobId:'job-2',isPartial:true});
  [reopened]=await storage.loadTours();assert.equal(reopened.rooms[0].scanId,'scan-1');
  await storage.deleteTour(t.id);assert.equal((await storage.loadTours()).length,0);
});
test('normal and tour viewer JS parses; unsafe label is escaped',()=>{
  for(const options of [undefined,{opening:{yawDeg:0,pitchDeg:0},hotspots:[{id:'h',kind:'info',yawDeg:0,pitchDeg:0,label:'</script><script>alert(1)</script>'}]}]){
    const html=buildViewerHtml('data:image/jpeg;base64,AA',4096,2048,360,180,25000,options);
    const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
    assert.equal(scripts.length,1);assert.doesNotThrow(()=>new vm.Script(scripts[0][1]));
  }
  const template=browserTemplate();assert.ok(template.includes('__B360_TOUR_CONFIG__'));assert.ok(template.includes('__B360_IMAGE__'));
  assert.doesNotThrow(()=>new vm.Script(HTML_RUN.match(/<script>([\s\S]*?)<\/script>/)[1]));
  assert.ok(!safeJson({label:'</script>'}).includes('</script>'));
});
test('ZIP headers carry correct signatures, CRC and UTF-8 paths',()=>{
  const name=Buffer.from('scenes/one/tile-0-0.jpg'),data=Buffer.from('123456789');
  assert.equal(crc32(data),0xcbf43926);
  const local=zipLocal(name,data.length,crc32(data)),central=zipCentral(name,data.length,crc32(data),0);
  const end=zipEnd(1,central.length,local.length+data.length);
  const all=Buffer.concat([local,data,central,end]);
  assert.equal(all.readUInt32LE(0),0x04034b50);assert.equal(all.readUInt32LE(all.length-22),0x06054b50);
  if(process.env.B360_TEST_ZIP)fs.writeFileSync(process.env.B360_TEST_ZIP,all);
});
// Optional browser fixture: actual exported shell, synthetic JPEG tiles only, no user photos.
if(process.env.B360_BROWSER_FIXTURE){
  const jpeg=require('jpeg-js');
  const tile=Buffer.alloc(32*32*4);
  const colors=[[80,160,110],[130,160,80],[100,130,180],[200,160,120],[175,110,100],[90,130,165],[140,190,110],[150,150,130]];
  const encoded=colors.map(c=>{for(let i=0;i<tile.length;i+=4){tile[i]=c[0];tile[i+1]=c[1];tile[i+2]=c[2];tile[i+3]=255;}return jpeg.encode({data:tile,width:32,height:32},90).data.toString('base64');});
  const make=(id,name,floorId,target)=>({id,name,floorId,x:.5,y:.5,opening:{yawDeg:0,pitchDeg:0,hfov:55},hotspots:[{id:'next-'+id,kind:'room',displayIcon:id==='a'?'lift':'hallway',label:'Next room',targetRoomId:target,yawDeg:0,pitchDeg:0}],width:128,height:64,tiles:encoded.map((_,i)=>({x:(i%4)*32,y:Math.floor(i/4)*32,width:32,height:32}))});
  const tour={name:'Browser fixture',floors:[{id:'g',name:'Ground'},{id:'f',name:'First'}],startScene:'a',scenes:[make('a','Living','g','b'),make('b','Landing','f','a')]};
  const html=HTML_START+'<script type="application/json" id="viewer-template">'+safeJson(browserTemplate())+'</script>'+tour.scenes.map(s=>'<script type="application/json" id="tiles-'+s.id+'">'+safeJson(encoded)+'</script>').join('')+'<script type="application/json" id="tour-data">'+safeJson(tour)+'</script>'+HTML_RUN.replace('</body>',`<script>
  let step=0; window.addEventListener('message',e=>{if(e.data?.type!=='loaded')return;const frame=document.getElementById('view');if(step===0){step=1;setTimeout(()=>frame.contentDocument.querySelector('.tour-hotspot').click(),50);}else if(step===1){step=2;document.body.setAttribute('data-test','passed');}});
  </script></body>`);
  fs.writeFileSync(process.env.B360_BROWSER_FIXTURE,html);
}
test('offline viewer controller decodes one room at a time and follows cross-floor hotspots',async()=>{
  const scene=(id,floorId,target)=>({id,name:id,floorId,x:.5,y:.5,opening:{yawDeg:0,pitchDeg:0,hfov:55},hotspots:[{id:'link',kind:'stairs',label:'Next',yawDeg:0,pitchDeg:0,targetRoomId:target}],tiles:Array.from({length:8},(_,i)=>({x:i,y:0,width:1,height:1})),width:8,height:1});
  let decodes=0;
  const make=()=>({children:[],style:{},textContent:'',classList:{toggle(){}},append(n){this.children.push(n)},replaceChildren(){this.children=[]},setAttribute(){},getContext(){return {drawImage(){}}},toDataURL(){return 'data:image/jpeg;base64,fixture'}});
  const els=Object.fromEntries(['title','floors','strip','map','view','status','note','plan','planet','reset','returnRoom','tour-data','viewer-template','tiles-a','tiles-b'].map(id=>[id,make()]));
  els['tour-data'].textContent=JSON.stringify({name:'test',startScene:'a',floors:[{id:'ground',name:'Ground'},{id:'upper',name:'Upper'}],scenes:[scene('a','ground','b'),{...scene('b','upper','a'),hotspots:[]}]});
  els['viewer-template'].textContent=JSON.stringify(browserTemplate());
  els['tiles-a'].textContent=els['tiles-b'].textContent=JSON.stringify(Array(8).fill('fixture'));
  els.view.contentWindow={};
  let listener;
  const ctx={document:{getElementById:id=>els[id],createElement:make,createElementNS:make},window:{addEventListener:(_,fn)=>{listener=fn}},Image:class{async decode(){decodes++;}}};
  vm.runInNewContext(HTML_RUN.match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
  await new Promise(setImmediate);
  assert.equal(els.returnRoom.hidden,true);
  assert.equal(decodes,8);assert.equal(els.floors.value,'ground');
  assert.ok(els.view.srcdoc.includes('data:image/jpeg;base64,fixture'));
  listener({source:els.view.contentWindow,data:{type:'tourHotspot',id:'link'}});
  await new Promise(setImmediate);
  assert.equal(decodes,16);assert.equal(els.floors.value,'upper');
  assert.equal(els.returnRoom.hidden,false);
  els.strip.children[0].onclick(); // Selecting the same room must not add a step.
  await new Promise(setImmediate);
  els.returnRoom.onclick();
  await new Promise(setImmediate);
  assert.equal(els.floors.value,'ground');
  assert.equal(els.returnRoom.hidden,true);
});
const {routes,routePoints,tourChecks,tidyFloor}=require('../src/tours/routes.ts');
test('Office map shows all rooms and merges only reciprocal routes',()=>{
 let t=model.createTour('Itnt','Office');
 for(const n of ['Lab','Meeting','Meeting 2','Meeting 3','Hall']) t=model.addRoom(t,t.floors[0].id,n);
 const [a,b,c,d]=t.rooms;
 const link=(r,kind='room')=>({id:model.newId(),kind,label:r.name,targetRoomId:r.id,yawDeg:0,pitchDeg:0});
 a.hotspots=[link(b),link(c,'stairs'),link(d),link(b)];
 b.hotspots=[link(a)];
 const edges=routes(t);
 assert.equal(edges.length,3);assert.equal(edges[0].both,true);assert.equal(edges[1].stairs,true);assert.equal(edges[2].both,false);
 const layout=routePoints(t.rooms,t.startRoomId,280);
 assert.equal(layout.points.length,5);assert.equal(new Set(layout.points.map(p=>p.x+'-'+p.y)).size,5);
 assert.deepEqual(tourChecks(t,r=>r.name!=='Hall').missing.map(r=>r.name),['Hall']);
});
test('A missing intermediate scan blocks reachability, not other floor positions',()=>{
 let t=model.addFloor(model.createTour('Studio','Office'),'Upper');
 for(let i=0;i<16;i++)t=model.addRoom(t,t.floors[i===15?1:0].id,'Room '+i);
 const [a,b,c]=t.rooms;
 a.hotspots=[{kind:'room',targetRoomId:b.id}];b.hotspots=[{kind:'stairs',targetRoomId:c.id}];
 assert.ok(!tourChecks(t,r=>r.id!==b.id).reachable.has(c.id));
 assert.ok(tourChecks(t,()=>true).reachable.has(c.id));
 const clean=tidyFloor(t,t.floors[0].id);
 assert.equal(clean.rooms[15],t.rooms[15]);
 assert.equal(new Set(clean.rooms.slice(0,15).map(r=>r.x+','+r.y)).size,15);
 assert.deepEqual(routes(clean),routes(t));
});

test('plan edits stay local until save and preserve scans, links and other floors', async()=>{
  const {planChanged}=require('../src/tours/planDraft.ts');
  let t=model.addFloor(model.createTour('Office','Office'),'First floor');
  const [a,b]=t.floors;
  a.planUri='old.jpg';
  t=model.addRoom(model.addRoom(t,a.id,'Lab'),b.id,'Hall');
  const [lab,hall]=t.rooms;
  await storage.saveTour(t);
  const get=async()=> (await storage.loadTours()).find(r=>r.id===t.id);
  const moved=model.updateRoom(t,lab.id,{x:.7,y:.4});
  assert.equal(planChanged(t,t,a.id),false);
  assert.equal(planChanged(t,moved,a.id),true);
  assert.equal(planChanged(t,moved,b.id),false);
  assert.equal(planChanged(t,model.updateRoom(moved,lab.id,{x:lab.x,y:lab.y}),a.id),false);
  const draft={...moved,floors:[{...a,planUri:'new.jpg'},b]};
  assert.equal(planChanged(moved,draft,a.id),true);
  assert.equal((await get()).floors[0].planUri,'old.jpg');
  assert.equal((await get()).rooms[0].x,lab.x);
  const latest=model.updateRoom(model.updateRoom(t,lab.id,{scanId:'new scan',hotspots:[{id:'link'}]}),hall.id,{x:.9});
  await storage.saveTour(latest);
  await storage.saveFloorPlan(draft,a.id);
  const saved=await get();
  assert.equal(saved.floors[0].planUri,'new.jpg');
  assert.deepEqual(saved.rooms[0],{...latest.rooms[0],x:.7,y:.4});
  assert.deepEqual(saved.rooms[1],latest.rooms[1]);
  await assert.rejects(storage.saveFloorPlan(draft,'invalid'));
  assert.deepEqual(await get(),saved);
  await storage.saveFloorPlan({...draft,floors:[{...a,planUri:undefined},b]},a.id);
  assert.equal((await get()).floors[0].planUri,undefined);
});

test('preserve distinct legacy arrows above the cap while removing duplicates and self-links',async()=>{
  let t=model.createTour('Office','Office');
  for(const name of ['Lab','Meeting'])t=model.addRoom(t,t.floors[0].id,name);
  const [a,b]=t.rooms;
  const marker=(id,targetRoomId,kind='room')=>({id,targetRoomId,kind,label:id,yawDeg:0,pitchDeg:0});
  a.hotspots=[marker('first',b.id),marker('duplicate',b.id,'stairs'),marker('note',undefined,'info')];
  b.hotspots=[marker('return',a.id),marker('self',b.id)];
  await storage.saveTour(t);
  const saved=(await storage.loadTours()).find(x=>x.id===t.id);
  assert.deepEqual(saved.rooms[0].hotspots.map(h=>h.id),['first','note']);
  assert.equal(model.graphEdges(saved).length,2);
  for(const room of saved.rooms)assert.deepEqual(model.arrowDestinations(saved,room),[]);
  assert.deepEqual(model.arrowDestinations(saved,saved.rooms[0],'first').map(r=>r.id),[b.id]);
  assert.deepEqual(model.arrowDestinations(saved,saved.rooms[0],'note'),[]);
  const removed=model.updateRoom(saved,a.id,{hotspots:[]});
  assert.deepEqual(model.arrowDestinations(removed,removed.rooms[0]),[]);
  const cleared=model.updateRoom(removed,b.id,{hotspots:[]});
  assert.equal(model.arrowDestinations(cleared,cleared.rooms[0]).length,1);
  await storage.deleteTour(t.id);
});

test('the floor arrow limit grows with the number of rooms and still permits edits',()=>{
  let t=model.createTour('Suite','Hotel');
  for(const name of ['A','B','C'])t=model.addRoom(t,t.floors[0].id,name);
  const [a,b,c]=t.rooms;
  const link=r=>({id:model.newId(),kind:'room',targetRoomId:r.id});
  a.hotspots=[link(b),link(c)];
  assert.deepEqual(model.floorArrowUsage(t,a.floorId),{used:2,limit:2});
  assert.deepEqual(model.arrowDestinations(t,c),[]);
  assert.deepEqual(model.arrowDestinations(t,a,a.hotspots[0].id),[b]);
  t=model.addRoom(t,t.floors[0].id,'D');
  assert.equal(model.arrowDestinations(t,c).length,3);
});

test('stairs count only on their source floor and adding a room elsewhere does not unlock arrows',()=>{
  let t=model.addFloor(model.createTour('Villa','Villa'),'Upper');
  const [ground,upper]=t.floors;
  t=model.addRoom(t,ground.id,'Lobby');
  t=model.addRoom(t,upper.id,'Landing');
  const [a,b]=t.rooms;
  assert.deepEqual(model.arrowDestinations(t,a),[]);
  t=model.addRoom(t,ground.id,'Kitchen');
  assert.ok(model.arrowDestinations(t,a).includes(b));
  a.hotspots=[{id:'up',kind:'stairs',targetRoomId:b.id}];
  t=model.addRoom(t,upper.id,'Suite');
  assert.deepEqual(model.floorArrowUsage(t,ground.id),{used:1,limit:1});
  assert.deepEqual(model.floorArrowUsage(t,upper.id),{used:0,limit:1});
  assert.deepEqual(model.arrowDestinations(t,a),[]);
  assert.ok(model.arrowDestinations(t,b).includes(a));
});

test('each floor reserves one room independently of the tour start',()=>{
  let t=model.addFloor(model.createTour('Office','Office'),'Upper');
  const [ground,upper]=t.floors;
  t=model.addRoom(t,ground.id,'Lobby');
  for(let n=0;n<=5;n++){
    if(n)t=model.addRoom(t,upper.id,'Office '+n);
    assert.deepEqual(model.floorArrowUsage(t,upper.id),{used:0,limit:Math.max(0,n-1)});
  }
  const [,first,second]=t.rooms;
  first.hotspots=[{id:'info',kind:'info'},{id:'door',kind:'room',targetRoomId:second.id}];
  assert.deepEqual(model.floorArrowUsage(t,upper.id),{used:1,limit:4});
  const options=model.arrowDestinations(t,first);
  assert.ok(!options.includes(first)&&!options.includes(second)&&options.includes(t.rooms[0]));
  assert.deepEqual(model.floorArrowUsage(t,ground.id),{used:0,limit:0});
});

test('room icon edits persist and propagate to existing incoming links without changing navigation',async()=>{
  let t=model.createTour('Icons','Office');
  for(const name of ['Lab','Meeting','Landing'])t=model.addRoom(t,t.floors[0].id,name);
  const [source,meeting,landing]=t.rooms;
  source.hotspots=[{id:'a',kind:'room',targetRoomId:meeting.id},{id:'b',kind:'stairs',targetRoomId:landing.id},{id:'c',kind:'info'}];
  const icons=tour=>model.viewerRoom(tour,tour.rooms[0]).hotspots.map(h=>h.displayIcon);
  assert.deepEqual(icons(t),['door','stairs','info']);
  t=model.updateRoom(t,meeting.id,{icon:'hallway'});
  t=model.updateRoom(t,landing.id,{icon:'lift'});
  await storage.saveTour(t);
  const saved=(await storage.loadTours()).find(x=>x.id===t.id);
  assert.deepEqual(icons(saved),['hallway','lift','info']);
  assert.deepEqual(saved.rooms[0].hotspots,source.hotspots);
  assert.deepEqual(model.floorArrowUsage(saved,t.floors[0].id),{used:2,limit:2});
  await storage.deleteTour(t.id);
});

test('new rooms support every navigation icon and notes stay separate',()=>{
  let t=model.createTour('Tour','Villa');
  for(const icon of ['door','stairs','lift','hallway']){
    t=model.addRoom(t,t.floors[0].id,icon,icon);
    assert.equal(model.destinationIcon(t.rooms.at(-1),false),icon);
  }
  assert.equal(model.destinationIcon(undefined,true),'stairs');
  assert.equal(model.destinationIcon({icon:'unknown'},false),'door');
});

test('offline and in-app hotspot buttons draw outline icons and send the original ID',()=>{
  const {iconPaths}=require('../src/tours/markerIcons.ts');
  const html=buildViewerHtml('data:image/jpeg;base64,AA',4096,2048,360,180,25000,{hotspots:[]});
  for(const page of [html,browserTemplate()]){
    const make=()=>({children:[],style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},
      appendChild(n){this.children.push(n)},replaceChildren(){this.children=[]},
      addEventListener(k,fn){this[k]=fn},insertBefore(){}});
    const layer=make(),events=[];
    const ctx={window:{},document:{getElementById:()=>layer,createElement:make,createElementNS:make},
      CFG:{tour:{}},performance:{now:()=>1},startApproach(){},post:e=>events.push(e)};
    vm.runInNewContext(page.slice(page.indexOf('var tourLayer ='),page.indexOf('window.__tourPlace =')),ctx);
    for(const icon of ['door','stairs','lift','hallway','info']){
      const kind=icon==='info'||icon==='stairs'?icon:'room';
      ctx.window.__tourSetHotspots([{id:'test',kind,displayIcon:icon,label:'Label',pitchDeg:0}]);
      const button=layer.children[0],path=button.children[0].children[0].children[0];
      assert.equal(path.attrs.d,iconPaths[icon]);
      assert.equal(path.attrs.fill,'none');
      button.click({stopPropagation(){}});
      assert.equal(events.at(-1).id,'test');
      assert.equal(events.at(-1).type,'tourHotspot');
    }
  }
});
