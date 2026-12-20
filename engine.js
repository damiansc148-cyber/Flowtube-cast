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
const api={Engine,parseInput};if(typeof module!=='undefined')module.exports=api;else root.FlowTubeCast=api;
})(typeof globalThis!=='undefined'?globalThis:this);
