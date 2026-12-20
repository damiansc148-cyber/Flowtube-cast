'use strict';

const NS='urn:x-cast:com.flowtube.castyoutube';
const debug=new URLSearchParams(location.search).get('lab')==='1';

let ctx=null,engine=null,pending=null,lastState={
  type:'state',
  ready:false,
  index:-1,
  total:0,
  paused:true,
  error:''
};


// Development receiver: YouTube plays in a visible IFrame, outside CAF's player.
// Track the real player state and close on real inactivity instead of CAF idle.
let idleSince=null,idleMode=null,closing=false;
function checkReceiverIdle(state){
  if(debug||!ctx||closing)return;
  let playerState=-1;
  try{if(engine?.ready&&engine.loaded)playerState=engine.player.getPlayerState();}catch{}
  if(state.playing&&playerVisible()){
    idleSince=null;idleMode=null;return;
  }
  const mode=(playerState===2||playerState===3)?'paused':'idle';
  if(idleMode!==mode||idleSince===null){idleMode=mode;idleSince=Date.now();return;}
  const timeout=mode==='paused'?20*60*1000:5*60*1000;
  if(Date.now()-idleSince>=timeout){
    closing=true;
    ctx.stop();
  }
}

function send(state){
  lastState=state;
  checkReceiverIdle(state);
  if(debug)document.getElementById('status').textContent=state.error||(state.ready?'Listo':'Cargando…');
  if(ctx)try{
    ctx.setApplicationState(state.playing?'Reproduciendo YouTube':state.ready?'FlowTube Cast':'Cargando YouTube');
    ctx.sendCustomMessage(NS,undefined,state);
  }catch{}
}

function command(data){
  try{
    if(typeof data==='string')data=JSON.parse(data);
    if(!engine){
      if(data?.type==='load'){
        FlowTubeCast.parseInput(data.urls);
        pending=data;
      }
      if(data?.type==='state')send(lastState);
      return;
    }
    engine.command(data);
  }catch(e){
    send({...lastState,error:e.message});
  }
}

function playerVisible(){
  const node=document.getElementById('player');
  if(document.visibilityState!=='visible'||!node)return false;
  const r=node.getBoundingClientRect();
  return r.width>=200&&r.height>=200&&Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0))>r.width*r.height*.5;
}

window.onYouTubeIframeAPIReady=()=>{
  const p=new YT.Player('player',{
    width:'100%',
    height:'100%',
    playerVars:{
      origin:location.origin,
      playsinline:1,
      controls:1,
      autoplay:0,
      enablejsapi:1
    },
    events:{
      onReady:()=>{
        engine.onReady();
        if(pending){
          const message=pending;
          pending=null;
          command(message);
        }
      },
      onStateChange:e=>engine.onState(e.data),
      onError:e=>engine.onError(e.data),
      onAutoplayBlocked:()=>engine.onAutoplayBlocked()
    }
  });
  engine=new FlowTubeCast.Engine(p,send,playerVisible);
};

function loadScript(src,done){
  const s=document.createElement('script');
  s.src=src;
  if(done)s.onload=done;
  s.onerror=()=>send({
    ...lastState,
    error:'No se pudo cargar '+src.split('/')[2]
  });
  document.head.appendChild(s);
}

document.addEventListener('visibilitychange',()=>engine?.onVisible());
window.addEventListener('resize',()=>engine?.onVisible());

if(debug){
  document.body.classList.add('debug');
  document.getElementById('test').onclick=()=>command({
    type:'load',
    urls:[document.getElementById('input').value]
  });
}else{
  loadScript('https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js',()=>{
    ctx=cast.framework.CastReceiverContext.getInstance();
    const opts=new cast.framework.CastReceiverOptions();

    // Diagnostic only: CAF does not own this IFrame player.
    opts.disableIdleTimeout=true;

    opts.customNamespaces={
      [NS]:cast.framework.system.MessageType.JSON
    };

    ctx.addCustomMessageListener(NS,event=>command(event.data));
    ctx.start(opts);
  });
}

loadScript('https://www.youtube.com/iframe_api');

setInterval(()=>{
  if(engine)engine.emit();
},1500);

