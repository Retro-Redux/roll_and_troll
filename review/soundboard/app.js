import {sounds,setMusic,setMusicVolume,setSoundVolume,unlockAudio} from '../../web/audio.js';
setMusic(false);
const moments={
  "tap": "Any button",
  "card": "Picking a racer card",
  "your-turn": "The game asks you to roll or choose",
  "hurry": "You have not answered for 20 seconds",
  "notice": "The game is paused or a friend dropped out",
  "joined": "A friend joins the lobby",
  "roll": "Dice tumbling",
  "hop": "A racer moves one space",
  "land": "A racer stops on its space",
  "power": "A racer's power goes off",
  "trip": "A racer trips and tumbles (\"OOPS!\")",
  "beast-chomp": "The Beast flattens a racer (\"CHOMP!\")",
  "beast-growl": "A racer turns into a beast (\"RAWR!\")",
  "knocked-out": "A racer is out and vanishes (\"POOF!\")",
  "pig": "The pig a racer rides leaps to a new rider",
  "surprise": "A surprise card turns over in the middle of the screen",
  "finish": "A racer crosses the finish line",
  "point": "Points are counted on the results screen",
  "grave": "The knocked-out racers' gravestone pops up in the results",
  "winner": "The winner of the whole match is revealed",
  "dice-stop": "The dice stop and show the number",
  "race-start": "A race begins",
  "portal": "A racer is carried through a portal or swaps places",
  "pushed-back": "A racer is sent backwards",
  "star": "A racer picks up a point during a race",
  "showdown": "Two racers face off with dice",
  "crossed-out": "A roll is thrown out and rolled again",
  "get-up": "A tripped racer gets back up",
  "beast-step": "The loose Beast stomps one space",
  "costume": "A racer is swapped for another one",
  "last-round": "\"3 rounds left\", \"2 rounds left\", \"Last round!\"",
  "podium": "A racer pops up on the podium",
  "rainbow": "The rainbow sweeps up over the screen at the end of a match",
  "chat": "A chat message from a friend"
};
const $=s=>document.querySelector(s);
const isMusic=location.pathname.endsWith('music.html');
$('nav a'+(isMusic?':last-child':':first-child')).setAttribute('aria-current','page');
const report=s=>$('[role=status]').textContent=s;
const load=(k,f)=>{try{return JSON.parse(localStorage.getItem('rt-sound-'+k))??f}catch{return f}};
function save(k,v){try{localStorage.setItem('rt-sound-'+k,JSON.stringify(v))}catch{report('Storage blocked. Copy picks before leaving.')}}
const approved={
 tap:2,card:2,'your-turn':1,hurry:1,notice:2,joined:1,roll:[1,2,3],hop:2,land:2,
 power:[1,2,3],trip:[1,3],'beast-chomp':1,'beast-growl':2,'knocked-out':2,pig:2,
 surprise:[1,2,3],finish:[1,2,3],point:1,grave:1,winner:[2,3],
 'dice-stop':3,'race-start':3,portal:1,'pushed-back':3,star:[1,2],showdown:2,
 'crossed-out':2,'get-up':3,'beast-step':3,costume:1,'last-round':3,podium:3,rainbow:[1,2,3],chat:3
};
const previous=load('picks',{});
const defaults=Object.fromEntries(Object.entries(approved).map(([id,v])=>[id,Array.isArray(v)?'random':v]));
const picks=load('picks-v4',{...load('picks-v3',{...load('picks-v2',{...Object.fromEntries(Object.entries(previous).filter(([id])=>['menu','race','party'].includes(id))),...defaults})}),'beast-step':3}), levels=load('levels',{music:70,effects:80});
const legacy={tap:'click',card:'card','your-turn':'card',hurry:'card',notice:'card',joined:'card',hop:'step','beast-step':'step',land:'land',roll:'roll',power:'power',surprise:'power',trip:'trip',grave:'trip','beast-chomp':'chomp','beast-growl':'chomp','knocked-out':'out',pig:'oink',finish:'finish',winner:'finish',point:'point'};
const names={menu:'Menu & lobby',race:'Race',party:'Final scores'};
const title=id=>id.replaceAll('-',' ').replace(/^./,x=>x.toUpperCase());
const data=await fetch('sounds.json').then(r=>r.json());
const files=id=>data.filter(a=>a.id===id);
const pools={menu:[1,2,3],race:[1,2,3],party:[1,2]};
const cache=new Map();
let repeatPath='',sequence=0,previewTimer;
function cancelPreview(){
 sequence++;clearTimeout(previewTimer);previewTimer=null;
 const b=$('#preview');
 if(b)b.textContent='▶ Play sequence';
}
function matchOrder(){
 const pick=pool=>pool[Math.floor(Math.random()*pool.length)];
 const race=pools.race.slice();
 for(let i=race.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));
  [race[i],race[j]]=[race[j],race[i]];
 }
 return [['menu',pick(pools.menu)],...race.map(n=>['race',n]),['race',pick(race.slice(0,2))],['party',pick(pools.party)]];
}
let ctx,fx,music,track,epoch=0,run=0,timers=[],nodes=[],oldFade,oldLevel=0;
function unlock(){
 if(!ctx){
  ctx=new (window.AudioContext||window.webkitAudioContext)();
  fx=ctx.createGain();music=ctx.createGain();fx.connect(ctx.destination);music.connect(ctx.destination);
  volume();
 }
 if(ctx.state==='suspended')ctx.resume().catch(fail);unlockAudio();
}
function volume(){
 if(!ctx)return;
 fx.gain.value=levels.effects/100;music.gain.value=levels.music/100;
 setSoundVolume(fx.gain.value);setMusicVolume(oldLevel*music.gain.value);
}
for(const k in levels){
 const slider=$('#'+k);slider.value=levels[k];
 slider.oninput=()=>{levels[k]=+slider.value;save('levels',levels);volume()};
}
function buffer(path){
 if(!cache.has(path))cache.set(path,fetch(path).then(r=>{if(!r.ok)throw Error(path);return r.arrayBuffer()}).then(b=>ctx.decodeAudioData(b)).catch(e=>{cache.delete(path);throw e}));
 return cache.get(path);
}
function stopFx(){
 run++;timers.forEach(clearTimeout);timers=[];
 nodes.forEach(n=>n.stop());nodes=[];
}
function draw(id){
 const pool=approved[id];
 return pool[Math.floor(Math.random()*pool.length)];
}
function selected(id){return picks[id]==='random'?draw(id):picks[id]??1}
async function play(id,opt=selected(id)){
 unlock();stopFx();const token=run,fast=$('#fast').checked,step=id==='beast-step' ? (fast ? .15 : .30) : (fast ? .06 : .15),roll=fast ? .3 : .7;
 const queue=[];
 function add(which,at,n=selected(which),pitch=0){
  if(n==='no sound needed'||n==='none of these')return;
  queue.push({which,at,n,pitch});
 }
 function hops(which,n,count,at){for(let i=0;i<count;i++)add(which,at+i*step,n)}
 if(id==='turn'){
  add('your-turn',0);add('roll',.65);add('dice-stop',.65+roll);
  const start=.87+roll;hops('hop',selected('hop'),5,start);
  add('land',start+5*step);add('power',start+5*step+.32);add('trip',start+5*step+.93);
 }else if(id==='hop'||(id==='beast-step'&&$('#six')?.checked))hops(id,opt,6,0);

 else {
  add(id,0,opt);
  if(id==='roll')add('dice-stop',roll);
  if(id==='beast-chomp')add('knocked-out',.9,opt==='Now'?'Now':selected('knocked-out'));
 }
 await Promise.all(queue.map(async q=>{if(q.n!=='Now')q.buf=await buffer('effects/'+q.which+'-'+q.n+'.mp3')}));
 if(token!==run)return;
 report(id==='turn'?'Practice turn':title(id)+' · '+(typeof opt==='number'?opt+' · ':'')+(files(id).find(a=>a.option==opt)?.description??opt));
 const t=ctx.currentTime+.015;
 for(const q of queue){
  if(q.n==='Now'){timers.push(setTimeout(()=>sounds[legacy[q.which]](q.which==='surprise'?4:q.pitch),q.at*1000));continue}
  const s=ctx.createBufferSource(),g=ctx.createGain();s.buffer=q.buf;
  s.playbackRate.value=2**(q.pitch/12);s.connect(g).connect(fx);
  const start=t+q.at;s.start(start);nodes.push(s);
  if(q.which==='roll'){g.gain.setValueAtTime(1,start+roll-.025);g.gain.linearRampToValueAtTime(0,start+roll);s.stop(start+roll)}
 }
}
function oldTo(target,duration){
 clearInterval(oldFade);const from=oldLevel,start=performance.now();
 if(target){setMusicVolume(oldLevel*levels.music/100);setMusic(true)}
 oldFade=setInterval(()=>{
  const f=Math.min(1,(performance.now()-start)/duration);oldLevel=from+(target-from)*f;
  setMusicVolume(oldLevel*levels.music/100);
  if(f===1){clearInterval(oldFade);if(!target)setMusic(false)}
 },20);
}
function fadeOut(seconds){
 if(!track)return;
 if(track.old)oldTo(0,seconds*1000);
 else{
  const {s,g}=track,t=ctx.currentTime;
  g.gain.cancelScheduledValues(t);g.gain.setValueAtTime(g.gain.value,t);g.gain.linearRampToValueAtTime(0,t+seconds);s.stop(t+seconds);
 }
 track.button.classList.remove('active');track.button.setAttribute('aria-pressed','false');track=null;
}
async function song(a,button,join=false,format='MP3 112',auto=false){
 if(!auto)cancelPreview();

 unlock();const token=++epoch;
 let b;
 if(a){
  const prefix='music/'+a.id+'-'+a.option;
  for(const key of cache.keys())if(key.startsWith('music/')&&key!==repeatPath&&!key.startsWith(prefix))cache.delete(key);
  const path=prefix+(format==='MP3 112'?'.mp3':'-'+format.slice(-2)+'.opus');
  if(!cache.has(path))report('Loading '+format+'…');
  try{b=await buffer(path)}
  catch(e){
   if(token===epoch)report(format+' failed to load or decode. '+(format.startsWith('Opus')?'Try MP3.':'Try again.'));
   return;
  }
 }
 if(token!==epoch)return;
 const same=a&&track?.a===a;
 const duration=same ? .025:track?1:.04;
 const origin=same?track.origin:0;
 fadeOut(duration);
 if(!a){oldTo(1,duration*1000);track={old:true,button}}
 else{
  const s=ctx.createBufferSource(),g=ctx.createGain(),t=ctx.currentTime;
  s.buffer=b;s.loop=true;s.loopStart=a.loopStart;s.loopEnd=a.loopEnd;
  s.connect(g).connect(music);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(1,t+duration);
  const pos=join?a.loopEnd-5:same?a.loopStart+(t-origin)%(a.loopEnd-a.loopStart):a.loopStart;
  s.start(t,pos);track={s,g,button,a,origin:t-(pos-a.loopStart)};
  button.setAttribute('aria-pressed','true');
 }
 button.classList.add('active');report((a?a.title+' · '+format:'Current tune')+(join?' · join in 5s':''));
}
function stopMusic(){cancelPreview();epoch++;fadeOut(.05);report('')}
$('#stop').onclick=()=>{stopFx();stopMusic()};
$('#turn').onclick=()=>play('turn').catch(fail);
function fail(e){report('Audio unavailable. Tap to retry.');console.error(e)}
function el(parent,tag,cls='',txt=''){const x=document.createElement(tag);x.className=cls;x.textContent=txt;parent.append(x);return x}
function btn(parent,txt,fn,cls=''){
 const b=el(parent,'button',cls,txt);b.onclick=()=>Promise.resolve(fn(b)).catch(fail);return b
}
function mark(id,value){
 if(value==null)delete picks[id];else picks[id]=value;
 save('picks-v4',picks);$('textarea').hidden=true;
}
function choices(parent,id,opts){
 const s=el(parent,'select');s.setAttribute('aria-label','Pick for '+id);
 for(const v of ['',...opts,'none of these','no sound needed'])s.add(new Option(!v?'Pick…':v==='random'?'Random':typeof v==='number'?'Pick '+v:title(v),v));
 s.value=picks[id]??'';s.classList.toggle('chosen',!!s.value);
 s.onchange=()=>{mark(id,+s.value||s.value||null);s.classList.toggle('chosen',!!s.value)};
}
$('#copy').onclick=async()=>{
 const box=$('textarea');box.hidden=false;
 box.value=Object.entries(picks).filter(([id])=>!Object.hasOwn(pools,id)).map(([k,v])=>k+': '+(v==='random'?'random '+approved[k].join(', '):v)).concat(['Music: Opus 48 kbps','Lobby: random 1, 2, 3 once per match','Races: shuffle 1, 2, 3 then repeat race 1 or 2 at random','Final scores: random 1, 2 once per match']).join('\n');
 box.select();try{await navigator.clipboard.writeText(box.value);report('Picks copied')}catch{report('Select and copy the text below')}
};
const list=$('#list'),ids=Object.keys(moments);
if(!isMusic){
 const jump=el(list,'a','jump','Review Beast step ↓');jump.href='#beast-step';
 for(const [i,id] of ids.entries()){
  if(i===0||i===20)el(list,'h2','',i?'B · New cues & Beast steps':'A · Current cues');
  const row=el(list,'div','line'),info=el(row,'div');
  el(info,'h3','',title(id));el(info,'small','',moments[id]);
  row.id=id;
  const pool=approved[id],random=Array.isArray(pool);
  if(pool)el(info,'strong','approval','✓ Approved · '+(random?'Random '+pool.join(', '):pool)+(id==='hop'?' · 6 steps':id==='power'?' · Single play':''));
  if(id==='beast-step'){
   const label=el(info,'label','six');
   const toggle=el(label,'input');toggle.type='checkbox';toggle.id='six';toggle.checked=true;
   label.append('Preview six steps · 300 ms each (150 ms fast)');
  }
  const bar=el(row,'div','choices');
  if(legacy[id])btn(bar,'Now',()=>play(id,'Now'),'now');
  for(const a of files(id)){
   const b=btn(bar,a.option,()=>play(id,a.option));b.title=a.description;
   if(random?pool.includes(a.option):pool===a.option)b.classList.add('approved');
   b.setAttribute('aria-label',id+' '+a.option+' · '+a.description);
  }
  if(random)btn(bar,'Random',()=>play(id,draw(id)),'shuffle');
  choices(row,id,[...(random?['random']:[]),...(legacy[id]?['Now']:[]),1,2,3]);
 }
 if(location.hash==='#beast-step')requestAnimationFrame(()=>$('#beast-step').scrollIntoView({block:'center'}));
}else{
 const panel=$('#panel'),s=el(panel,'select');s.setAttribute('aria-label','Effect over music');
 for(const id of ids)s.add(new Option(title(id),id));
 btn(panel,'▶ Play pick',()=>play(s.value));
 btn(panel,'▶ Current tune',b=>song(null,b),'now');btn(panel,'Stop music',stopMusic);
 const demo=el(list,'article','match');demo.id='shuffle';
 const top=el(demo,'div','matchTop');
 el(top,'h2','','Four-race shuffle');
 btn(top,'Shuffle again',()=>deal(),'shuffle');
 el(demo,'p','','Opus 48 kbps · Race 4 repeats the music from Race 1 or 2.');
 const stops=el(demo,'div','stops');
 const bottom=el(demo,'div','matchTop');
 let stages=[];
 const preview=btn(bottom,'▶ Play sequence',()=>{
  if(preview.textContent.includes('Stop')){stopMusic();previewTimer=null;return}
  cancelPreview();return advance(0,sequence)
 },'hot');
 preview.id='preview';
 el(bottom,'small','','8 seconds per stop · Tap any stop to loop it.');
 async function advance(i,token){
  if(i===6){stopMusic();return}
  preview.textContent='■ Stop sequence';
  const {a,b}=stages[i];
  await song(a,b,false,'Opus 48',true);
  if(sequence!==token)return;
  if(track?.button!==b){cancelPreview();return}
  previewTimer=setTimeout(()=>advance(i+1,token).catch(fail),8000)
 }
 function deal(){
  stopMusic();stops.replaceChildren();
  const order=matchOrder();
  repeatPath='music/race-'+order[4][1]+'-48.opus';
  stages=order.map(([id,n],i)=>{
   const a=files(id).find(f=>f.option===n);
   const b=btn(stops,'',b=>song(a,b,false,'Opus 48'),'stage');
   b.dataset.track=id+'-'+n;
   el(b,'span','',i===0?'Lobby':i===5?'Final scores':'Race '+i);
   el(b,'b','',n+' · '+a.title);
   if(i===4)el(b,'small','','↻ Race '+order.findIndex(([k,m])=>k==='race'&&m===n));
   return {a,b}
  })
 }
 deal();
 if(location.hash==='#shuffle')requestAnimationFrame(()=>demo.scrollIntoView({block:'center'}));
 el(list,'p','guide','Switch formats during playback to hear the same passage. Rates are in kbps. Hear the loop jumps to five seconds before the join.');
 for(const id in names){
  const card=el(list,'article');el(card,'h2','',names[id]).style.margin='0';
  for(const a of files(id)){
   const row=el(card,'div','song'),info=el(row,'div');
   el(info,'b','',a.option+' · '+a.title);
   el(info,'small','',a.tempo+' BPM · '+a.key+' · '+(a.loopEnd-a.loopStart).toFixed(1)+' s');
   if(pools[id].includes(a.option))el(info,'strong','approval','✓ Approved · Opus 48');
   else el(info,'small','','Comparison only');
   const group=el(row,'div','formats');
   let chosen;
   for(const [format,bytes] of Object.entries(a.sizes)){
    const b=btn(group,format,()=>{chosen=b;return song(a,b,false,format)},'codec');
    b.dataset.format=format;
    b.setAttribute('aria-pressed','false');
    b.setAttribute('aria-label',a.title+' '+format+' kbps');
    el(b,'span','',Math.round(bytes/1000)+' KB');
    if(format==='Opus 48')chosen=b;
   }
   const controls=el(row,'div','actions');
   btn(controls,'Hear the loop',()=>song(a,chosen,true,chosen.dataset.format));
   btn(controls,'Stop',stopMusic);
  }
 }
}
