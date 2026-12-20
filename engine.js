(function(root){
'use strict';
const VID=/^[\w-]{11}$/,PL=/^[\w-]{10,150}$/;
function parseInput(raw){
 if(!Array.isArray(raw)||raw.length<1||raw.length>500)throw Error('Ingresá una playlist o entre 1 y 500 enlaces');
 let videos=[],playlist=null;
 for(const line of raw){
  if(typeof line!=='string'||line.length>2000)throw Error('Enlace inválido');
  const s=line.trim(); if(VID.test(s)){videos.push(s);continue;}
  let u;try{u=new URL(s);}catch{throw Error('Enlace de YouTube inválido');}
  const host=u.hostname.toLowerCase();
  if(u.protocol!=='https:'||u.username||u.password||!['www.youtube.com','youtube.com','m.youtube.com','music.youtube.com','youtu.be'].includes(host))throw Error('Solo enlaces HTTPS de YouTube');
  const id=host==='youtu.be'?u.pathname.split('/')[1]:u.searchParams.get('v')||u.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]{11})(?:\/|$)/)?.[1];
  const p=u.searchParams.get('list');
  if(p&&PL.test(p)&&raw.length===1){playlist=p;continue;}
  if(!VID.test(id||''))throw Error('Video de YouTube inválido');
  videos.push(id);
 }
 return playlist?{playlist}:{videos};
}
class Engine{
 constructor(player,notify=()=>{},visible=()=>true){this.player=player;this.notify=notify;this.visible=visible;this.ready=false;this.pending=null;this.loaded=false;this.error='';this.expected=0;this.skips=0;this.lastErrorIndex=null;this.blocked=false;}
 snapshot(){const p=this.player;let ids=[],i=-1,t=0,st=-1;try{if(this.ready&&this.loaded){ids=p.getPlaylist()||[];i=p.getPlaylistIndex();t=p.getCurrentTime()||0;st=p.getPlayerState();}}catch{}return {type:'state',ready:this.ready,index:Number.isInteger(i)?i:-1,total:ids.length||this.expected,paused:st!==1,playing:st===1,current:t,transition:false,error:this.error};}
 emit(){this.notify(this.snapshot());}
 onReady(){this.ready=true;const pending=this.pending;this.pending=null;if(pending)this.load(pending);else this.emit();}
 load(input){let parsed=parseInput(input);this.error='';this.skips=0;this.lastErrorIndex=null;this.blocked=false;
  if(!this.ready||!this.visible()){this.pending=input;this.emit();return;}
  this.pending=null;this.loaded=true;this.expected=parsed.videos?.length||0;
  // Playlist IDs use object syntax; a queue of video IDs uses positional syntax.
  try{if(parsed.playlist)this.player.loadPlaylist({listType:'playlist',list:parsed.playlist,index:0,startSeconds:0});else this.player.loadPlaylist(parsed.videos,0,0);}catch(e){this.loaded=false;this.error='Error al cargar la playlist';}this.emit();
 }
 onVisible(){if(!this.visible()){if(this.ready&&this.loaded)this.player.pauseVideo();return;}if(this.ready&&this.pending){const input=this.pending;this.pending=null;this.load(input);}}
 onState(state){if(state===1){this.error='';this.lastErrorIndex=null;this.skips=0;if(!this.visible())this.player.pauseVideo();}this.emit();}
 onError(code){this.error='YouTube: error '+code;const state=this.snapshot();
  if([100,101,150].includes(code)&&state.index>=0&&state.index+1<state.total&&this.visible()&&this.skips<state.total&&state.index!==this.lastErrorIndex){this.lastErrorIndex=state.index;this.skips++;this.player.nextVideo();}
  else this.blocked=true;
  this.emit();}
 onAutoplayBlocked(){this.error='YouTube bloqueó el inicio automático; seleccioná reproducir en el televisor si está disponible.';this.blocked=true;this.emit();}
 command(d){if(typeof d==='string')d=JSON.parse(d);if(!d||typeof d.type!=='string')throw Error('Comando inválido');
  if(d.type==='load'){this.load(d.urls);return;}
  if(d.type==='state'){this.emit();return;}
  if(!this.ready||!this.loaded)return;
  const p=this.player;if(d.type==='stop'){this.pending=null;this.loaded=false;this.expected=0;this.error='';p.stopVideo();}
  else if(d.type==='pause')p.pauseVideo();
  else if(!this.visible()){this.error='El reproductor de TV no está visible';}
  else if(d.type==='resume'){this.error='';this.blocked=false;p.playVideo();}
  else if(d.type==='next'||d.type==='previous'){const state=this.snapshot();this.error='';this.blocked=false; if(d.type==='next'&&state.index+1<state.total)p.nextVideo();else if(d.type==='previous'&&state.index>0)p.previousVideo();}
  else throw Error('Comando inválido');
  this.emit();
 }
}
// Optional DJ plan. A single, fully visible YouTube player remains responsible
// for media and advertising. Normal queues retain the native playlist path.
class DJEngine extends Engine {
 constructor(...args){super(...args);this.plan=null;this.clipIndex=-1;this.clipMode=false;this.clipStarted=false;this.clipEnded=false;this.planPending=null;this.clipFailed=new Set();}
 snapshot(){
  const s=super.snapshot(),p=this.player;
  if(this.clipMode){s.index=this.clipIndex;s.total=this.plan?.length||0;if(this.clipEnded||this.clipFailed.has(this.clipIndex)){s.paused=true;s.playing=false;}}
  const item=this.plan?.[s.index],next=this.plan?.[s.index+1];
  let duration=0;try{if(this.loaded)duration=p.getDuration()||0;}catch{}
  return {...s,duration,title:item?.title||'',bpm:item?.bpm||null,nextTitle:next?.title||'',djPlan:!!this.plan,clipMode:this.clipMode};
 }
 startPlan(d){
  const parsed=parseInput(d.urls);
  if(!parsed.videos||!Array.isArray(d.tracks)||d.tracks.length!==parsed.videos.length)throw Error('Plan DJ inválido');
  const plan=d.tracks.map((t,i)=>{
   if(!t||t.id!==parsed.videos[i])throw Error('Plan DJ fuera de orden');
   const start=t.start===undefined?0:t.start,end=t.end===undefined?null:t.end;
   if(!Number.isFinite(start)||start<0||start>=86400||(end!==null&&(!Number.isFinite(end)||end<=start||end>=86400)))throw Error('Puntos musicales inválidos');
   return {id:t.id,title:typeof t.title==='string'?t.title.slice(0,180):t.id,bpm:Number.isFinite(t.bpm)&&t.bpm>=40&&t.bpm<=220?t.bpm:null,start,end};
  });
  if(!this.ready||!this.visible()){this.planPending=d;return;}
  this.planPending=null;this.plan=plan;this.clipMode=plan.some(t=>t.start>0||t.end!==null);this.clipFailed.clear();this.clipEnded=false;
  if(!this.clipMode){super.load(d.urls);return;}
  this.pending=null;this.loaded=true;this.error='';this.expected=plan.length;this.loadClip(0);
 }
 loadClip(i){
  if(i<0||i>=this.plan.length||!this.visible())return;
  this.clipIndex=i;this.clipStarted=false;this.clipEnded=false;this.error='';this.blocked=false;
  const t=this.plan[i],opts={videoId:t.id,startSeconds:t.start};
  if(t.end!==null)opts.endSeconds=t.end;
  try{this.player.loadVideoById(opts);}catch{this.error='No se pudo cargar el video';this.blocked=true;}
  this.emit();
 }
 onReady(){super.onReady();if(this.planPending&&this.visible())this.startPlan(this.planPending);}
 onVisible(){super.onVisible();if(this.planPending&&this.ready&&this.visible())this.startPlan(this.planPending);}
 onState(state){
  if(!this.clipMode){super.onState(state);return;}
  if(!this.loaded||this.clipEnded)return;
  if(state===1){try{const id=this.player.getVideoData?.().video_id;if(id&&id!==this.plan[this.clipIndex].id)return;}catch{}this.clipStarted=true;this.error='';this.blocked=false;if(!this.visible())this.player.pauseVideo();}
  if(state===0&&this.clipStarted&&this.visible()){
   this.clipStarted=false;
   if(this.clipIndex+1<this.plan.length){this.loadClip(this.clipIndex+1);return;}
   this.clipEnded=true;
  }
  this.emit();
 }
 onError(code){
  if(!this.clipMode){super.onError(code);return;}
  this.error='YouTube: error '+code;
  if([100,101,150].includes(code)&&!this.clipFailed.has(this.clipIndex)){
   this.clipFailed.add(this.clipIndex);
   if(this.visible()&&this.clipIndex+1<this.plan.length){this.loadClip(this.clipIndex+1);return;}
  }
  this.blocked=true;this.emit();
 }
 command(d){
  if(typeof d==='string')d=JSON.parse(d);
  if(d?.type==='load'){
   if(d.tracks){this.startPlan(d);return;}
   this.plan=null;this.clipMode=false;this.planPending=null;
  }
  if(d?.type==='stop'){this.planPending=null;this.pending=null;this.plan=null;this.clipMode=false;}
  if(d?.type==='select'||d?.type==='seek'){
   if(!this.ready||!this.loaded||!this.visible())return;
   const s=this.snapshot();
   if(d.type==='select'&&Number.isInteger(d.index)&&d.index>=0&&d.index<s.total){
    if(this.clipMode)this.loadClip(d.index);else this.player.playVideoAt(d.index);
   }else if(d.type==='seek'&&Number.isFinite(d.seconds)&&d.seconds>=0&&d.seconds<=s.duration&&!this.clipMode)this.player.seekTo(d.seconds,true);
   this.emit();return;
  }
  if(this.clipMode&&this.loaded&&this.ready){
   if(d?.type==='next'||d?.type==='previous'){this.loadClip(this.clipIndex+(d.type==='next'?1:-1));return;}
   if(d?.type==='resume'&&this.clipEnded){this.loadClip(this.clipIndex);return;}
  }
  super.command(d);
 }
}

const api={Engine:DJEngine,BaseEngine:Engine,parseInput};if(typeof module!=='undefined')module.exports=api;else root.FlowTubeCast=api;
})(typeof globalThis!=='undefined'?globalThis:this);
