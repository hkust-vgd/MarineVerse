const $=id=>document.getElementById(id);
const icons={
  search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  info:'<circle cx="12" cy="12" r="9.3"/><path d="M12 11v5m0-9v.2"/>',
  expand:'<path d="M4 9V4h5m6 0h5v5M9 20H4v-5m16 0v5h-5"/>',
  focus:'<circle cx="12" cy="12" r="7"/><circle fill="currentColor" cx="12" cy="12" r="1.6"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  fit:'<path d="M4 9V4h5m6 0h5v5M9 20H4v-5m16 0v5h-5"/><rect x="7" y="10" width="10" height="4" rx=".8"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',minus:'<path d="M5 12h14"/>',
  x:'<path d="M6 6l12 12M6 18 18 6"/>',
  reset:'<path d="M3 10a9 9 0 1 1 1.5 7M3 4v6h6"/>',
  left:'<path d="m14 6-6 6 6 6"/>',right:'<path d="m10 6 6 6-6 6"/>',
  chevron:'<path d="m6 9 6 6 6-6"/>',
  mesh:'<path d="M3 18 7 6l10-3 4 12-9 6-9-3Zm0 0 10-7 8 4M7 6l6 5-1 10m1-10 4-8"/>',
  cube:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>',
  top:'<path d="m2 12 10-8 10 8-10 8z"/><path d="m7 8 10 8m-10 0L17 8"/>',
  swatch:'<rect x="3" y="3" width="7" height="7" rx="2" fill="currentColor"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2" fill="currentColor"/>',
  external:'<path d="M7 17 18 6M7 6h11v11"/>'
};
document.querySelectorAll('[data-i]').forEach(i=>i.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[i.dataset.i]+'</svg>');
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v)), pad=n=>String(n).padStart(3,'0');
const stage=$('stage'),reef=$('reef'),splat=$('splat'),aside=document.querySelector('aside'),track=$('track');
const ranks=['kingdom','phylum','subphylum','class','order','family','genus'];
const deg=Math.PI/180;
const isSmall=()=>innerWidth<=830;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const images=[],ids=new Uint16Array(11100000);
// A colony keeps its public ID across revisions. Navigation follows map position.
const byID=new Map();
function fromHash(){return byID.get(Number(location.hash.match(/^#colony-(\d+)$/)?.[1]))}
function homeColony(){return byID.get(249)||records[0]}
// At colony 249 the diver faces -1.77° from +X. Viewer yaw runs clockwise from +Y.
const diverView=[91.77,60];
let records,taxa,heights,engine,flat=false,sel,hover=0,mode='color',ready=false;
let gaussian,meshView,meshJob,wantMesh=false,tilt=diverView;
let state=[0,.2,0,...diverView,2.5],goal=state.slice(),frameID=0,prevTime=0,hintTimer,hiliteToken=0;
const rankText=s=>s[0].toUpperCase()+s.slice(1);
const num=n=>n.toLocaleString('en-US');
function message(txt,ms=2400){
  clearTimeout(hintTimer);$('hint').textContent=txt;$('hint').hidden=false;
  hintTimer=setTimeout(()=>$('hint').hidden=true,ms);
}
const imageJobs=[];
function loadPhoto(n){
  if(!imageJobs[n]){
    const im=images[n]=new Image();
    im.src='data/tiles/'+n+'.webp';
    imageJobs[n]=im.decode().catch(err=>{imageJobs[n]=null;throw err});
  }
  return imageJobs[n];
}
async function crop(canvas,r,expanded=false){
  const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  const [x0,y0,x1,y1]=r.box;
  const cx=x0+x1,cy=y0+y1;
  const ratio=Math.min(w/(x1-x0),h/(y1-y0))*(expanded?.395:.422);
  ctx.fillStyle='#0b1d23';ctx.fillRect(0,0,w,h);
  const lo=Math.max(0,Math.floor((cx-w/(2*ratio))/2000));
  const hi=Math.min(9,Math.floor((cx+w/(2*ratio))/2000));
  try{await Promise.all(Array.from({length:hi-lo+1},(_,i)=>loadPhoto(lo+i)))}
  catch{if(sel===r)message('Could not load the close-up. Select the colony again.');return}
  if(sel!==r)return;
  ctx.save();ctx.translate(w/2,h/2);ctx.scale(ratio,ratio);ctx.translate(-cx,-cy);
  ctx.imageSmoothingQuality='high';
  for(let n=lo;n<=hi;n++)ctx.drawImage(images[n],n*2000,0);
  // Dim the immediate context, leaving the selected colony in natural color.
  const path=new Path2D();
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    if(ids[y*10000+x]!==r.id)continue;
    const a=x;
    while(x+1<x1&&ids[y*10000+x+1]===r.id)x++;
    path.rect(a*2,y*2,2*(x+1-a),2);
  }
  const mask=document.createElement('canvas');mask.width=x1-x0;mask.height=y1-y0;
  const m=mask.getContext('2d');m.scale(.5,.5);m.translate(-2*x0,-2*y0);m.fill(path);
  const dim=document.createElement('canvas');dim.width=w;dim.height=h;
  const c=dim.getContext('2d');c.fillStyle=expanded?'#02151955':'#02151980';c.fillRect(0,0,w,h);
  c.globalCompositeOperation='destination-out';c.drawImage(mask,w/2+(2*x0-cx)*ratio,h/2+(2*y0-cy)*ratio,mask.width*2*ratio,mask.height*2*ratio);
  ctx.restore();ctx.drawImage(dim,0,0);
}
function select(id,fly=false,close=false){
  const record=byID.get(id);
  if(!record)return;
  sel=record;id=sel.id;
  const t=taxa[sel.taxon];
  $('serial').textContent=pad(id);
  document.title='MarineVerse · Colony '+pad(id)+' · '+sel.taxon;
  $('taxon').textContent=sel.taxon;$('taxon').className=sel.rank==='genus'?'genus':'';
  $('form').textContent=sel.form;$('rank').textContent=rankText(sel.rank)+' candidate';
  $('span').textContent=sel.span.toFixed(1)+' cm';$('distance').textContent=(sel.x+20).toFixed(1)+' m';
  $('area').textContent=num(Math.round(sel.area))+' cm²';
  $('tree').innerHTML=ranks.filter(k=>t[k]).map(k=>'<dt>'+k+'</dt><dd class="'+k+(k===sel.rank?' last':'')+'">'+t[k]+'</dd>').join('');
  $('worms').href=t.url;$('reason').textContent=sel.evidence;
  $('pts').textContent=num(sel.points)+' Gaussians · Median of '+sel.views+' contributing views per point, including renders.';
  $('pin').style.left=((sel.x+20)*2.5)+'%';$('pin').style.top=((2.42-sel.y)/.0444)+'%';
  $('scroll').scrollTop=0;
  $('crop').setAttribute('aria-label','Colony '+pad(id)+' in natural color');
  crop($('crop'),sel);
  history.replaceState(null,'','#colony-'+id);
  if(fly)focusColony(close);else redraw();
}
function focusColony(close=false){
  const fit=Math.min(1,stage.clientWidth/stage.clientHeight);
  let r=close?clamp(sel.span*.025/fit,.56,3.3):clamp(sel.span*.048/fit,1.45,3.4);
  if(goal[5]>7)goal[3]=0;
  target([sel.x,sel.y,sel.z,goal[3],goal[4],r]);
}
function nearbyHeight(x,y,fallback){
  const i=clamp(Math.floor((x+20)*25),0,999),j=clamp(Math.floor((2.42-y)*25),0,110);
  let sum=0,count=0;
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const q=heights[(j+dy)*1000+i+dx];if(q&&i+dx>=0&&i+dx<1000){sum+=q;count++}
  }
  return count?(sum/count-1)*.0001-3:fallback;
}
function getCamera(){
  const [x,y,z,yaw,angle,radius]=state;
  const h=yaw*deg,e=angle*deg,sh=Math.sin(h),ch=Math.cos(h),se=Math.sin(e),ce=Math.cos(e);
  const front=[sh*ce,ch*ce,-se],right=[ch,-sh,0],up=[sh*se,ch*se,ce],target=[x,y,z];
  const eye=target.map((p,i)=>p-front[i]*radius),tanY=.435;
  return {eye,front,up,right,target,radius,tanY,tanX:tanY*reef.width/reef.height,base:true};
}
function redraw(){if(!frameID)frameID=requestAnimationFrame(draw)}
function draw(time){
  frameID=0;if(!ready)return;
  let changing=false;
  const f=reduced?1:1-Math.exp(-clamp(time-prevTime,15,66)/88);prevTime=time;
  for(let i=0;i<6;i++){
    const delta=goal[i]-state[i];
    if(Math.abs(delta)>(i===3||i===4?.04:.0007)){state[i]+=delta*f;changing=true}else state[i]=goal[i];
  }
  const c=getCamera();
  engine.draw(c,mode,sel.id,hover);
  const status=engine.stats?.();
  const visible=flat||status?.n>0||status?.pending===0;
  if(visible)$('loading').hidden=true;
  const isMesh=engine===meshView;
  const preparing=wantMesh&&!isMesh;
  $('streaming').hidden=!preparing&&(!status?.pending||!visible);
  $('streaming').textContent=preparing?'Preparing mesh…':'Loading detail…';
  stage.dataset.renderer=flat?'2D':isMesh?'Mesh':status.cpu?'3DGS CPU':'3DGS WebGL';
  stage.dataset.pending=status?.pending||0;
  stage.dataset.visible=status?.n||0;
  stage.dataset.refined=status?.refined||0;
  stage.dataset.busy=!!(preparing||changing||status?.sorting||status?.pending);
  const half=c.tanX*c.radius;
  const a=clamp((state[0]+20-half)*2.5,0,100),b=clamp((state[0]+20+half)*2.5,0,100);
  $('window').style.left=a+'%';$('window').style.width=(b-a)+'%';
  $('position').textContent=(state[0]+20).toFixed(1)+' m';
  track.setAttribute('aria-valuenow',(state[0]+20).toFixed(1));
  pressed($('top'),state[4]>89.9);
  $('top').title=state[4]>89.9?'Return to tilted view':'Look straight down';
  pressed($('side'),!flat&&!isMesh);
  pressed($('mesh'),isMesh);
  $('mesh').setAttribute('aria-busy',String(preparing));

  if(changing)redraw();
}
function size(){
  const scale=Math.min(devicePixelRatio||1,1.8,Math.sqrt(3300000/Math.max(1,stage.clientWidth*stage.clientHeight)));
  for(const canvas of [reef]){
    const w=Math.max(1,Math.round(stage.clientWidth*scale)),h=Math.max(1,Math.round(stage.clientHeight*scale));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    gaussian?.resize(w,h);
  }
  redraw();
}
function pressed(el,on){el.setAttribute('aria-pressed',String(!!on))}
function clearHover(){hiliteToken++;if(hover){hover=0;redraw()}$('tooltip').hidden=true;stage.style.cursor=''}
function target(p,instant=false){
  clearHover();
  p[0]=clamp(p[0],-19.98,19.98);p[1]=clamp(p[1],-2.02,2.42);
  if(flat)p[3]=0;
  p[4]=flat?90:clamp(p[4],24,90);p[5]=clamp(p[5],.35,Math.max(40,23*stage.clientHeight/stage.clientWidth/.435));
  goal=p;if(instant||reduced||Math.abs(state[0]-goal[0])>5)state=p.slice();redraw();
}
function pan(dx,dy,instant){
  const [x,y,z,h,e,r]=goal,s=r*.87/stage.clientHeight,up=dy/Math.max(.5,Math.sin(e*deg));
  const xx=x+s*(-dx*Math.cos(h*deg)+up*Math.sin(h*deg));
  const yy=y+s*(dx*Math.sin(h*deg)+up*Math.cos(h*deg));
  target([xx,yy,r<6?nearbyHeight(xx,yy,z):z,h,e,r],instant);
}
// Translate in the horizontal viewing direction. Keep zoom and orbit independent.
function swim(distance){
  const [x,y,z,h,e,r]=goal;
  const xx=x+distance*Math.sin(h*deg),yy=y+distance*Math.cos(h*deg);
  target([xx,yy,r<6?nearbyHeight(xx,yy,z):z,h,e,r]);
}
function movementControls(){
  const buttons={w:$('forward'),s:$('backward')};
  let active=null,frame=0;
  function stop(){
    if(!active)return;
    cancelAnimationFrame(frame);
    buttons[active.key].classList.remove('moving');
    active=null;
  }
  function start(key,pointerId){
    stop();
    active={key,pointerId};
    buttons[key].classList.add('moving');
    const direction=key==='w'?1:-1;
    swim(direction*.14);
    // Give short taps a consistent step, then move at 0.7 m/s while held.
    let last=performance.now()+200;
    function tick(now){
      if(now>last){
        swim(direction*.0007*Math.min(now-last,100));
        last=now;
      }
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }
  for(const [key,button] of Object.entries(buttons)){
    button.onpointerdown=e=>{
      if(e.button!==0)return;
      button.setPointerCapture(e.pointerId);
      start(key,e.pointerId);
    };
    button.onpointerup=button.onpointercancel=button.onlostpointercapture=e=>{
      if(active?.pointerId===e.pointerId)stop();
    };
    button.oncontextmenu=e=>e.preventDefault();
    // Keyboard activation and assistive clicks have no preceding pointer event.
    button.onclick=e=>{if(e.detail===0)swim(key==='w'?.14:-.14)};
  }
  addEventListener('keydown',e=>{
    const key=e.key.toLowerCase();
    if((key!=='w'&&key!=='s')||e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]'))return;
    e.preventDefault();
    if(!e.repeat)start(key);
  });
  addEventListener('keyup',e=>{
    if(active?.key===e.key.toLowerCase()&&active.pointerId===undefined)stop();
  });
  addEventListener('blur',stop);
  document.addEventListener('visibilitychange',stop);
  document.addEventListener('focusin',e=>{if(e.target.closest('dialog'))stop()});
}
function orbit(dx,dy,instant){target([...goal.slice(0,3),goal[3]-dx*.28,goal[4]+dy*.23,goal[5]],instant)}
function zoom(f){target([...goal.slice(0,5),goal[5]*f])}
function jump(x){
  const near=records.filter(r=>Math.abs(r.x-x)<.75);
  let y=.2,z=.05;
  if(near.length){
    y=near.reduce((s,r)=>s+r.y,0)/near.length;
    z=nearbyHeight(x,y,near.reduce((s,r)=>s+r.z,0)/near.length);
  }else{
    const nearest=records.reduce((a,b)=>Math.abs(x-a.x)<Math.abs(x-b.x)?a:b);
    y=nearest.y;z=nearest.z;
  }
  target([x,y,z,goal[3],goal[4],clamp(goal[5],1.8,3.6)],Math.abs(x-state[0])>5);
}
function goHome(){
  select(homeColony().id);
  tilt=diverView;
  target([sel.x,sel.y,sel.z,...diverView,isSmall()?1.9:1.45]);
}
function modeSelect(m){
  mode=m;document.querySelectorAll('[data-mode]').forEach(b=>pressed(b,b.dataset.mode===m));redraw();
}
function showIndex(){
  $('index').showModal();$('query').value='';$('filter').value='';list();$('query').focus();
}
function list(){
  const q=$('query').value.trim().toLowerCase().replace(/^#/,''),filter=$('filter').value;
  const numeric=/^\d+$/.test(q),exact=numeric&&byID.get(Number(q));
  const found=records.filter(r=>{
    if(filter&&r.rank!==filter)return false;
    if(!q)return true;
    if(numeric)return r===exact||pad(r.id).startsWith(q);
    const t=taxa[r.taxon];
    return (r.form+' '+r.taxon+' '+r.rank+' '+ranks.map(k=>t[k]||'').join(' ')).toLowerCase().includes(q);
  });
  if(exact&&found.includes(exact))found.unshift(...found.splice(found.indexOf(exact),1));
  $('matches').textContent=exact&&exact.id!==Number(q)&&found[0]===exact?
    '#'+pad(Number(q))+' is now #'+pad(exact.id):num(found.length)+(found.length===1?' match':' matches');
  $('results').innerHTML=found.map(r=>'<button data-id="'+r.id+'"><span>#'+pad(r.id)+'</span><span>'+r.taxon+'<small>'+r.form+' · '+r.rank+'</small></span><span>'+(r.x+20).toFixed(1)+' m</span></button>').join('')||'<p>No matches. Try another name or rank.</p>';
  $('results').scrollTop=0;
}
function openDetails(){
  aside.classList.toggle('open');aside.classList.remove('collapsed');
  $('toggleCard').setAttribute('aria-expanded',String(aside.classList.contains('open')));
}
async function prepareMesh(){
  const [mod,grid]=await Promise.all([import('./surface.js'),get('data/tiles/mesh.bin')]);
  const raw=grid.byteLength===3560890?grid:await new Response(
    new Blob([grid]).stream().pipeThrough(new DecompressionStream('gzip'))
  ).arrayBuffer();
  const plan=$('track').querySelector('img');
  await plan.decode();
  const view=await mod.create(reef,new Uint16Array(raw),images,ids,loadPhoto,plan,redraw);
  reef.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    if(engine===view&&!flat){
      useRenderer(false);
      message('Mesh graphics interrupted. Showing 3DGS.',4000);
    }
    meshView=meshJob=null;
  },{once:true});
  return view;
}
async function useRenderer(mesh){
  wantMesh=mesh;
  clearHover();
  redraw();
  if(mesh&&!meshView){
    try{
      meshJob??=prepareMesh();
      meshView=await meshJob;
    }catch(err){
      meshJob=null;
      if(wantMesh){
        wantMesh=false;
        message('Mesh unavailable. Try again.',4000);
        console.warn('Could not prepare the mesh',err);
        redraw();
      }
      return;
    }
  }
  if(wantMesh!==mesh||flat||fallingBack)return;
  engine=mesh?meshView:gaussian;
  reef.hidden=!mesh;
  $('splat').hidden=mesh;
  const url=new URL(location.href);
  if(mesh)url.searchParams.set('view','mesh');
  else url.searchParams.delete('view');
  history.replaceState(null,'',url);
  clearHover();
  redraw();
}
function toggleTop(){
  if(goal[4]<89.9){
    tilt=goal.slice(3,5);
    target([...goal.slice(0,3),0,90,goal[5]]);
  }else target([...goal.slice(0,3),...tilt,goal[5]]);
}
function events(){
  movementControls();
  function step(delta){select(records[(records.indexOf(sel)+delta+records.length)%records.length].id,true)}
  $('prev').onclick=()=>step(-1);
  $('next').onclick=()=>step(1);
  $('zin').onclick=()=>zoom(.72);$('zout').onclick=()=>zoom(1/.72);
  $('side').onclick=()=>useRenderer(false);
  $('mesh').onclick=()=>useRenderer(true);
  $('top').onclick=toggleTop;

  $('fit').onclick=()=>{target([0,.2,0,0,90,Math.max(6,22.8*stage.clientHeight/stage.clientWidth/.435)])};
  $('reset').onclick=goHome;
  $('focus').onclick=()=>focusColony(true);
  $('toggleCard').onclick=()=>{if(isSmall())openDetails()};
  $('toggleCard').setAttribute('aria-expanded',String(!isSmall()));
  $('crop').onclick=()=>{if(isSmall())openDetails();else $('enlarge').click()};
  $('enlarge').onclick=()=>{$('imageTitle').textContent='Colony '+pad(sel.id)+' · '+sel.taxon;crop($('detail'),sel,true);$('large').showModal()};
  $('methods').onclick=$('about').onclick=()=>$('info').showModal();
  $('browse').onclick=showIndex;$('query').oninput=list;$('filter').onchange=list;
  $('query').onkeydown=e=>{if(e.key==='Enter')$('results').querySelector('button')?.click()};
  $('results').onclick=e=>{const b=e.target.closest('button[data-id]');if(b){$('index').close();select(+b.dataset.id,true)}};
  document.querySelectorAll('dialog').forEach(el=>{
    el.querySelector('.close').onclick=()=>el.close();
    el.addEventListener('click',e=>{if(e.target===el){const b=el.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)el.close()}});
  });
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>modeSelect(b.dataset.mode));
  function position(e){const b=track.getBoundingClientRect();jump(clamp((e.clientX-b.left)/b.width,0,1)*40-20)}
  track.onpointerdown=e=>{track.setPointerCapture(e.pointerId);position(e)};
  track.onpointermove=e=>{if(track.hasPointerCapture(e.pointerId))position(e)};
  track.onkeydown=e=>{if(['ArrowRight','ArrowLeft'].includes(e.key)){jump(goal[0]+(e.key==='ArrowRight'?.5:-.5));e.stopPropagation();e.preventDefault()}};
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||document.querySelector('dialog[open]'))return;
    const k=e.key.toLowerCase();
    if(k==='/'){e.preventDefault();showIndex()}
    if(k==='f')focusColony(true);
    if(k==='r')goHome();
    if(k==='='||k==='+')zoom(.8);if(k==='-')zoom(1.25);
    if(k==='escape'&&aside.classList.contains('open'))openDetails();
    if(k.startsWith('arrow')){
      e.preventDefault();
      const dx=k==='arrowleft'?65:k==='arrowright'?-65:0,dy=k==='arrowup'?65:k==='arrowdown'?-65:0;
      if(e.shiftKey&&!flat)orbit(dx,dy);else pan(dx,dy);
    }
  });
  addEventListener('hashchange',()=>{const r=fromHash();if(r)select(r.id,true)});
  stage.onwheel=e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY*(e.deltaMode?16:1),-200,200)*.00175))};
  stage.oncontextmenu=e=>e.preventDefault();
  const pointers=new Map();let dragged,rotating,anchor,lastHover=0,busy=false,lastTap=0;
  const coords=e=>{const r=stage.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]};
  async function hit([x,y]){
    const viewer=engine;
    const id=await viewer.pick(x*reef.width/stage.clientWidth,y*reef.height/stage.clientHeight);
    return engine===viewer?(byID.get(id)?.id||0):0;
  }
  stage.onpointerdown=e=>{
    clearHover();stage.setPointerCapture(e.pointerId);stage.focus({preventScroll:true});
    const xy=coords(e);
    if(!pointers.size){anchor=xy;dragged=false;rotating=(e.button!==0||e.shiftKey)&&!flat}else dragged=true;
    pointers.set(e.pointerId,xy);
  };
  stage.onpointermove=async e=>{
    const xy=coords(e);
    if(pointers.has(e.pointerId)){
      const old=pointers.get(e.pointerId);
      if(pointers.size===2){
        const b=[...pointers].find(([k])=>k!==e.pointerId)[1],dx=old[0]-b[0],dy=old[1]-b[1],nx=xy[0]-b[0],ny=xy[1]-b[1];
        const f=Math.hypot(dx,dy)/Math.max(1,Math.hypot(nx,ny));
        const turn=Math.atan2(dx*ny-dy*nx,dx*nx+dy*ny)/deg;
        target([...goal.slice(0,3),goal[3]-(flat?0:turn),goal[4]+(xy[1]-old[1])*.12,goal[5]*f],true);
      }else{
        if(Math.hypot(xy[0]-anchor[0],xy[1]-anchor[1])>4)dragged=true;
        if(dragged)(rotating?orbit:pan)(xy[0]-old[0],xy[1]-old[1],true);
      }
      pointers.set(e.pointerId,xy);return;
    }
    if(pointers.size||e.pointerType==='touch'||busy||performance.now()-lastHover<(flat?40:95))return;
    busy=true;lastHover=performance.now();const token=++hiliteToken;
    let id;try{id=await hit(xy)}finally{busy=false}
    if(token!==hiliteToken)return;
    if(hover!==id){hover=id;redraw()}
    const tt=$('tooltip');tt.hidden=!id;stage.style.cursor=id?'pointer':'grab';
    if(id){
      tt.innerHTML='<b>#'+pad(id)+'</b>'+byID.get(id).taxon;
      tt.style.left=clamp(xy[0]+16,8,stage.clientWidth-tt.offsetWidth-8)+'px';
      tt.style.top=Math.max(8,xy[1]-47)+'px';
    }
  };
  stage.onpointerleave=clearHover;
  stage.onpointercancel=e=>{pointers.delete(e.pointerId);dragged=true};
  stage.onpointerup=async e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);if(dragged||rotating||pointers.size)return;
    const id=await hit(coords(e));clearHover();
    if(id){
      const dbl=sel.id===id&&performance.now()-lastTap<400;lastTap=performance.now();
      select(id,dbl,dbl);
    }else message('No colony marked here',1500);
  };
  new ResizeObserver(size).observe(stage);
}
async function get(path,format='arrayBuffer'){
  const r=await fetch(path);if(!r.ok)throw Error('Missing '+path);return r[format]();
}
let fallingBack=false;
async function fallback(err){
  if(fallingBack||flat)return;
  fallingBack=true;console.warn('Gaussian rendering unavailable',err);
  gaussian?.dispose();gaussian=null;wantMesh=false;reef.hidden=true;ready=false;
  $('loading').hidden=false;$('loading').textContent='Loading overhead view…';
  const mod=await import('./flat.js');
  await Promise.all(Array.from({length:10},(_,i)=>loadPhoto(i)));
  const other=reef.cloneNode();other.hidden=false;other.removeAttribute('id');other.style.cssText='width:100%;height:100%';
  $('splat').hidden=true;stage.append(other);
  engine=mod.create(other,reef,images,ids);flat=true;
  $('side').hidden=$('mesh').hidden=document.querySelector('.viewDivider').hidden=true;$('top').textContent='2D map';$('top').disabled=true;
  $('mousehelp').textContent='Drag to pan · Scroll to zoom';
  state[4]=goal[4]=90;state[3]=goal[3]=0;
  message('3DGS unavailable · Interactive overhead image',6500);
  if(sel){ready=true;redraw()}
}
async function run(){
  const [catalog,grid,mask,renderer]=await Promise.all([get('data/catalog.json','json'),get('data/tiles/camera.bin'),get('data/tiles/masks.bin'),import('./gs/render.js')]);
  records=catalog.records;taxa=catalog.taxa;heights=new Uint16Array(grid);
  const counts=new Map();
  for(const record of records){
    byID.set(record.id,record);
    counts.set(record.rank,(counts.get(record.rank)||0)+1);
  }
  if(!records.length||byID.size!==records.length)throw Error('Invalid colony catalogue');
  for(const [old,id] of Object.entries(catalog.aliases||{})){
    if(!byID.has(+old)&&byID.has(id))byID.set(+old,byID.get(id));
  }
  $('count').textContent=$('regionCount').textContent=num(records.length);
  $('max').textContent='· '+num(records.length)+' total';
  $('genusCount').textContent=num(counts.get('genus')||0);
  $('familyCount').textContent=num(counts.get('family')||0);
  for(const rank of ranks.slice().reverse())if(counts.has(rank))$('filter').add(new Option(rankText(rank),rank));
  const rle=new Uint16Array(mask);let cursor=0;
  for(let k=0;k<rle.length;k+=2){const end=cursor+rle[k];ids.fill(rle[k+1],cursor,end);cursor=end}
  if(cursor!==ids.length||heights.length!==111000)throw Error('Incomplete map data');
  size();
  const requested=fromHash();
  const initial=requested||homeColony();
  loadPhoto(Math.floor((initial.x+20)/4)).catch(()=>{});
  try{
    engine=gaussian=await renderer.create(splat,()=>{if(engine===gaussian)redraw()},fallback);
    engine.resize(reef.width,reef.height);$('splat').hidden=false;
  }catch(e){await fallback(e)}
  ready=true;events();
  if(requested&&requested!==homeColony())select(requested.id,true);else goHome();
  state=goal.slice();
  if(!flat&&new URLSearchParams(location.search).get('view')==='mesh')useRenderer(true);
  redraw();
}
run().catch(e=>{console.error(e);$('loading').textContent='Could not open the map. '+e.message+' · Reload to retry.'});
