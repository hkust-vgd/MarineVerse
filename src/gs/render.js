import {decode} from './decode.js';
import {unpack} from './stream.js';
/* The .splat texture stores 32-byte records: center, three standard deviations,
   straight RGBA and a biased unit quaternion (real part first). */
const vertex = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
layout(location = 0) in uint id;
uniform usampler2D cloud;
uniform usampler2D instances;
uniform int mode;
uniform uint selectedID;
uniform uint hoveredID;
uniform vec3 eye;
uniform mat3 view;
uniform vec2 resolution;
uniform float focal;
uniform float distanceToPivot;
out vec2 local;
flat out vec4 color;
vec4 unpackUnorm4x8(uint x){return vec4(uvec4(x,x>>8u,x>>16u,x>>24u)&255u)/255.;}
void main() {
  ivec2 addr = ivec2((id & 2047u)*2u, id >> 11u);
  uvec4 a = texelFetch(cloud, addr, 0);
  vec3 p = view * (uintBitsToFloat(a.xyz) - eye);
  gl_Position = vec4(2., 2., 2., 1.);
  if(p.z <= .018) return;
  uvec4 b = texelFetch(cloud,addr+ivec2(1,0),0);
  vec3 s = uintBitsToFloat(uvec3(a.w, b.xy));
  vec4 q = normalize(unpackUnorm4x8(b.w)*255.0-128.0);
  float w=q.x, x=q.y, y=q.z, z=q.w;
  mat3 R = mat3(
    1.-2.*(y*y+z*z), 2.*(x*y+z*w), 2.*(x*z-y*w),
    2.*(x*y-z*w), 1.-2.*(x*x+z*z), 2.*(y*z+x*w),
    2.*(x*z+y*w), 2.*(y*z-x*w), 1.-2.*(x*x+y*y)
  );
  mat3 M = view * mat3(R[0]*s.x, R[1]*s.y, R[2]*s.z);
  float k = focal / p.z;
  vec3 j0 = vec3(1.,0.,-p.x/p.z)*M*k;
  vec3 j1 = vec3(0.,1.,-p.y/p.z)*M*k;
  // Project the 3D covariance through the perspective Jacobian.
  float xx=dot(j0,j0), yy=dot(j1,j1), xy=dot(j0,j1);
  float mid=.5*(xx+yy), delta=length(vec2(.5*(xx-yy),xy));
  float major=mid+delta, minor=max(mid-delta,0.);
  vec2 u = abs(xy) < 1e-7 ? (xx>=yy?vec2(1.,0.):vec2(0.,1.)) : normalize(vec2(major-yy,xy));
  vec2 v = vec2(-u.y,u.x);
  vec2 sigma = min(vec2(360.), sqrt(vec2(major,minor)+.24));
  local = vec2((gl_VertexID & 1)==0 ? -2.85 : 2.85, (gl_VertexID & 2)==0 ? -2.85 : 2.85);
  vec2 pixel = k*p.xy + u*sigma.x*local.x + v*sigma.y*local.y;
  gl_Position = vec4(2.*pixel / resolution, 0., 1.);
  color=unpackUnorm4x8(b.z);
  uint colony = texelFetch(instances,ivec2(addr.x >> 1, addr.y),0).r;
  if (colony != 0u) {
    // Per-ID rainbow, modulated by the actual texture to preserve shading.
    float h = fract(float(colony) * .61803398875);
    vec3 hue = clamp(abs(fract(h + vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);
    vec3 tint = .21 + .76*hue;
    float strength = mode==2 ? .56 : (mode==1 ? .29 : 0.);
    if(colony==selectedID) {
      tint = vec3(1.,198./255.,74./255.); strength = .72;
    } else if (colony==hoveredID) {
      tint = vec3(1.); strength = .60;
    }
    float light = dot(color.rgb,vec3(.2126,.7152,.0722));
    color.rgb = mix(color.rgb,tint*clamp(.48+1.02*light,.48,1.15),strength);
  } else if (mode==2) {
    color.rgb = .88*mix(color.rgb,vec3(dot(color.rgb,vec3(.2126,.7152,.0722))),.38);
  }
  // Subpixel compensation. Maintain coverage on the sparse overview.
  float footprint = sqrt(max(.0,major*minor));
  color.a *= clamp(footprint/(sigma.x*sigma.y),.43,1.);
  float mist = 1.-exp(-.18*max(0., p.z - distanceToPivot - 1.2));
  color.rgb = mix(color.rgb,vec3(.075,.166,.195),.9*mist);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 local;
flat in vec4 color;
out vec4 outColor;
void main(){
  float r2 = dot(local,local);
  if(r2>8.12) discard;
  float alpha=min(.998, color.a*exp(-.5*r2));
  outColor = vec4(color.rgb*alpha,alpha);
}`;

const stride=2048, rows=n=>Math.ceil(n/stride);
const here = name => new URL(name,import.meta.url);

function makeGPU(canvas, textureRows, onError) {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:true});
  if(!gl)throw Error('WebGL 2 unavailable');
  const lost=e=>{e.preventDefault();onError('WebGL context lost')};
  canvas.addEventListener('webglcontextlost',lost);
  const program=gl.createProgram();
  for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader); gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const loc = {};
  for (const name of ['eye','view','resolution','focal','distanceToPivot','mode','selectedID','hoveredID','instances']) loc[name]=gl.getUniformLocation(program,name);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE_MINUS_DST_ALPHA,gl.ONE);
  gl.clearColor(0,0,0,0);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribIPointer(0,1,gl.UNSIGNED_INT,4,0);
  gl.vertexAttribDivisor(0,1);
  const cloud=gl.createTexture(), instances=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,cloud);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA32UI,stride*2,textureRows);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,instances);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.R16UI,stride,textureRows);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
  gl.uniform1i(loc.instances,1);
  gl.activeTexture(gl.TEXTURE0);
  if(gl.getError()!==gl.NO_ERROR) throw Error('Insufficient WebGL texture memory.');
  function upload(row,length,raw,labels){
    const fullRows=Math.floor(length/stride), tail=length%stride;
    if(fullRows) gl.texSubImage2D(gl.TEXTURE_2D,0,0,row,2*stride,fullRows,gl.RGBA_INTEGER,gl.UNSIGNED_INT,new Uint32Array(raw,0,fullRows*stride*8));
    if(tail) gl.texSubImage2D(gl.TEXTURE_2D,0,0,row+fullRows,2*tail,1,gl.RGBA_INTEGER,gl.UNSIGNED_INT,new Uint32Array(raw,fullRows*stride*32));
    gl.activeTexture(gl.TEXTURE1);
    if(fullRows) gl.texSubImage2D(gl.TEXTURE_2D,0,0,row,stride,fullRows,gl.RED_INTEGER,gl.UNSIGNED_SHORT,labels.subarray(0,fullRows*stride));
    if(tail) gl.texSubImage2D(gl.TEXTURE_2D,0,0,row+fullRows,tail,1,gl.RED_INTEGER,gl.UNSIGNED_SHORT,labels.subarray(fullRows*stride));
    gl.activeTexture(gl.TEXTURE0);
  }
  function setOrder(indices){gl.bufferData(gl.ARRAY_BUFFER,indices,gl.DYNAMIC_DRAW)}
  function draw(c,mode,selectedID,hoveredID,n){
    const {eye,right,up,front,tanY,radius}=c;
    const {width:w,height:h}=canvas;
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if(!n) return;
    gl.uniform1i(loc.mode,mode==='color'?2:mode==='outline'?1:0);
    gl.uniform1ui(loc.selectedID,selectedID||0);
    gl.uniform1ui(loc.hoveredID,hoveredID||0);
    gl.uniform3fv(loc.eye,eye);
    gl.uniformMatrix3fv(loc.view,false,[
      right[0],up[0],front[0],
      right[1],up[1],front[1],
      right[2],up[2],front[2]]);
    gl.uniform2f(loc.resolution,w,h);
    gl.uniform1f(loc.focal,.5*h/tanY);
    gl.uniform1f(loc.distanceToPivot,radius);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n);
  }
  function dispose(){
    canvas.removeEventListener('webglcontextlost',lost);
    gl.deleteTexture(cloud);gl.deleteTexture(instances);
    gl.deleteBuffer(buffer);gl.deleteProgram(program);
  }
  return {upload,setOrder,draw,dispose};
}
// Prefer hardware WebGL. On devices with a software GL implementation render the
// same Gaussians in the depth-sorting worker, keeping input on the main thread.
function softwareGraphics(){
  const probe=document.createElement('canvas').getContext('webgl2');
  if(!probe)return true;
  const dbg=probe.getExtension('WEBGL_debug_renderer_info');
  const name=dbg?probe.getParameter(dbg.UNMASKED_RENDERER_WEBGL):probe.getParameter(probe.RENDERER);
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software rasterizer/i.test(name);
}

export async function create(canvas, requestDraw, onError) {
  const params=new URLSearchParams(location.search);
  const path=here('../../data/gs/');
  const res=await fetch(new URL('manifest.json',path),{cache:'no-store'});
  if(!res.ok)throw Error('Missing 3DGS manifest');
  const {tiles,version}=await res.json();
  const mobile=matchMedia('(pointer:coarse)').matches;
  const preview=params.get('detail')==='preview';
  let cpu=params.get('renderer')==='cpu'||(params.get('renderer')!=='webgl'&&softwareGraphics());
  let lowRows=0;
  for(const t of tiles){
    t.row=lowRows;lowRows+=rows(t.lodCount);
    t.center=t.min.map((x,i)=>(x+t.max[i])/2);
    t.extent=t.min.map((x,i)=>(t.max[i]-x)/2+.05);
  }
  const page=rows(Math.max(...tiles.map(t=>t.count)));
  const budget=mobile?1300:2400;
  const capacity=preview?0:Math.min(21,Math.max(7,Math.floor((budget-lowRows)/page)));
  const slots=Array.from({length:capacity},(_,i)=>({row:lowRows+i*page,key:null,stamp:0}));
  let gpu,ctx;
  if(!cpu){
    try{gpu=makeGPU(canvas,lowRows+capacity*page,onError)}
    catch(e){
      console.warn('Switching to CPU splatting',e);
      cpu=true;
      const replacement=canvas.cloneNode(false);
      replacement.hidden=false;
      canvas.replaceWith(replacement);canvas=replacement;
    }
  }
  if(cpu)ctx=canvas.getContext('2d',{alpha:true});
  const worker=new Worker(here('sort.js'));
  worker.onerror=e=>{if(!disposed)onError(e.message||'Worker unavailable')};
  const loaded=new Set(), active=new Set(), failed=new Map(), pendingPicks=new Map();
  const controller=new AbortController();
  let disposed=false, serial=0, stamp=0, token=0, pending=0, refined=0;
  let n=0, view=null, style=null, visible=[], sorting=false, dirty=false;
  let timer=0, motionTimer=0, lastKey='', lastStyle='', moving=false, lastMove=0;
  let w=1,h=1,lastFrame=0,queue=[],drawn=null;
  function resize(width,height){
    if(w===width&&h===height)return;
    w=width;h=height;
    if(gpu){canvas.width=w;canvas.height=h}
  }
  function schedule(){
    if(disposed||sorting||timer||!dirty||!view)return;
    const delay=moving?0:pending?Math.max(0,(cpu?100:40)-(performance.now()-lastFrame)):0;
    timer=setTimeout(()=>{
      timer=0;
      if(disposed||!view||!dirty)return;
      if(!visible.length){
        if(!pending){n=0;dirty=false;ctx?.clearRect(0,0,canvas.width,canvas.height);requestDraw()}
        return;
      }
      dirty=false;sorting=true;
      const margin=cpu?1:1.13;
      const scale=cpu?Math.min(1,Math.sqrt((moving?170000:1610000)/(w*h))):1;
      drawn={...view,...style,cpu,serial,tiles:visible,tanX:view.tanX*margin,tanY:view.tanY*margin,
        width:Math.max(1,Math.round(w*scale)),height:Math.max(1,Math.round(h*scale))};
      worker.postMessage(drawn);
    },delay);
  }
  worker.onmessage=({data:m})=>{
    if(disposed)return;
    if('hit' in m){pendingPicks.get(m.token)?.(m.hit);pendingPicks.delete(m.token);return}
    sorting=false;
    if(m.serial===serial){
      if(cpu){
        if(canvas.width!==m.width||canvas.height!==m.height){canvas.width=m.width;canvas.height=m.height}
        ctx.putImageData(new ImageData(m.pixels,m.width,m.height),0,0);n=m.count;
      }else{gpu.setOrder(m.indices);n=m.indices.length}
      lastFrame=performance.now();
    }
    if(dirty)schedule();
    requestDraw();
  };
  function upload(tile,low,raw,labels){
    const key=low?tile.lod:tile.file, count=low?tile.lodCount:tile.count;
    let row=tile.row;
    if(!low){
      const slot=slots.reduce((a,b)=>b.stamp<a.stamp?b:a);
      if(slot.key){
        loaded.delete(slot.key);worker.postMessage({drop:slot.key});
        if(drawn?.tiles.includes(slot.key)) {serial++;n=0}
      }
      slot.key=key;slot.stamp=++stamp;row=slot.row;
    }
    gpu?.upload(row,count,raw,labels);
    loaded.add(key);
    worker.postMessage({key,cpu,offset:row*stride,raw,labels,extra:low?tile.lodBase:tile.base},[raw,labels.buffer]);
  }
  async function load(t,low){
    const key=low?t.lod:t.file;
    active.add(key);
    try{
      const r=await fetch(new URL(key+'?v='+version,path),{signal:controller.signal});
      if(!r.ok)throw Error('Missing tile '+key);
      let b=await r.arrayBuffer();
      const count=low?t.lodCount:t.count;
      if(!low)b=await unpack(b,count);
      else if(b.byteLength!==18*count)b=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if(disposed)return;
      if(b.byteLength!==18*count)throw Error('Incomplete tile '+key);
      if(low||queue.some(([tile,coarse])=>tile===t&&!coarse))
        upload(t,low,decode(t,b,count),new Uint16Array(b,16*count,count).slice());
    }catch(err){
      if(disposed)return;
      const tries=(failed.get(key)||0)+1;failed.set(key,tries);
      if(tries===3){
        if(low){onError(err);return}
        console.warn('Keeping the overview for '+key,err);
      }
    }finally{active.delete(key);if(!disposed)update(false)}
  }
  function update(cameraChanged){
    if(disposed||!view)return;
    const {eye,front:f,right:r,up:u,tanX,tanY,target,radius}=view;
    const planes=[f];
    for(const [axis,tan] of [[r,tanX],[u,tanY]])for(const sign of [-1,1])
      planes.push(axis.map((a,i)=>1.04*tan*f[i]+sign*a));
    const candidates=[];
    let maxDepth=1;
    for(const t of tiles){
      const x=t.center[0]-eye[0],y=t.center[1]-eye[1],z=t.center[2]-eye[2];
      const [a,b,d]=t.extent;
      if(planes.some(([i,j,k])=>i*x+j*y+k*z+Math.abs(i)*a+Math.abs(j)*b+Math.abs(k)*d<0))continue;
      t.dist=Math.hypot(x,y,z);
      t.priority=t.dist*.43+Math.abs(t.center[0]-target[0]);
      candidates.push(t);maxDepth=Math.max(maxDepth,t.dist+a+b+d);
    }
    view.maxDepth=maxDepth;
    candidates.sort((a,b)=>a.priority-b.priority);
    const next=[],lo=[],hi=[],now=++stamp;
    refined=0;
    for(let i=0;i<candidates.length;i++){
      const t=candidates[i];
      const full=!preview&&radius<6.6&&i<capacity-2&&t.dist<7.6&&
        Math.abs(t.center[0]-target[0])<Math.max(2.85,radius*tanX+1)&&(failed.get(t.file)||0)<3;
      if(full&&loaded.has(t.file)&&!(cpu&&moving)){
        slots.find(s=>s.key===t.file).stamp=now;
        next.push(t.file);refined++;
      }else{
        if(loaded.has(t.lod))next.push(t.lod);else lo.push([t,true]);
        if(full&&!loaded.has(t.file)&&!moving)hi.push([t,false]);
      }
    }
    queue=lo.concat(hi);
    pending=queue.length;
    for(const [t,low] of queue){
      if(active.size>=(mobile?4:6))break;
      const key=low?t.lod:t.file;
      if(!active.has(key))load(t,low);
    }
    if(cameraChanged||next.join('|')!==visible.join('|')){
      visible=next;dirty=true;schedule();
    }
    if(!pending||cameraChanged)requestDraw();
  }
  function draw(c,mode,selectedID,hoveredID){
    if(disposed)return;
    const key=[...c.eye,...c.front,...c.up,c.radius,c.tanY,c.tanX,w,h].join(',');
    const sk=[mode,selectedID,hoveredID].join(',');
    style={mode,selectedID,hoveredID};
    if(key!==lastKey){
      const now=performance.now();
      moving=!!lastKey&&now-lastMove<170;lastMove=now;
      lastKey=key;view={...c,base:true};
      clearTimeout(motionTimer);
      if(moving)motionTimer=setTimeout(()=>{moving=false;update(true);requestDraw()},140);
      update(true);
    }else if(cpu&&sk!==lastStyle){dirty=true;schedule()}
    lastStyle=sk;
    if(gpu)gpu.draw(c,mode,selectedID,hoveredID,n);
  }
  function pick(x,y){
    if(disposed||!view||!n||x<0||x>=w||y<0||y>=h)return Promise.resolve(0);
    const sx=(2*x/w-1)*view.tanX,sy=(1-2*y/h)*view.tanY;
    return new Promise(resolve=>{
      pendingPicks.set(++token,resolve);
      worker.postMessage({...view,token,sx,sy,tiles:visible,focal:.5*(cpu?canvas.height:h)/view.tanY});
    });
  }
  function dispose(){
    if(disposed)return;
    disposed=true;clearTimeout(motionTimer);clearTimeout(timer);
    controller.abort();worker.terminate();gpu?.dispose();
    for(const resolve of pendingPicks.values())resolve(0);
    pendingPicks.clear();
  }
  return {draw,pick,dispose,resize,stats:()=>({n,pending,sorting:sorting||dirty||moving,refined,cpu})};
}
