/* Positions are held here while the GPU stores full Gaussian parameters.
   Produce one near-to-far order across visible tiles using a stable depth histogram. */
const cloud = new Map(), bins = new Uint32Array(1 << 17);
let ids = new Uint32Array(0), depths = new Uint32Array(0);

function sort(m) {
  const {tiles, eye, right, up, front, tanX, tanY, base, maxDepth, serial}=m;
  const [ex,ey,ez] = eye, [rx,ry,rz] = right, [ux,uy,uz] = up, [fx,fy,fz] = front;
  let count = 0, total = 0;
  for(const k of tiles) total += cloud.get(k).length;
  if (ids.length < total) {
    ids = new Uint32Array(Math.ceil(total * 1.15));
    depths = new Uint32Array(ids.length);
  }
  bins.fill(0);
  const scale = (bins.length-1) / maxDepth;
  for (const k of tiles) {
    const {positions,offset,length,extra} = cloud.get(k);
    const n = base ? length : length-extra;
    for(let i=0; i<n; ++i) {
      const x = positions[4*i]-ex, y = positions[4*i+1]-ey, z = positions[4*i+2]-ez;
      const d = fx*x+fy*y+fz*z;
      if (d < .018) continue;
      const margin = positions[4*i+3];
      if (Math.abs(rx*x+ry*y+rz*z) > d*tanX+margin || Math.abs(ux*x+uy*y+uz*z) > d*tanY+margin) continue;
      const bin = Math.min(bins.length-1, d*scale|0);
      ids[count] = i+offset;
      depths[count++] = bin;
      ++bins[bin];
    }
  }
  for(let i=0, prefix=0; i<bins.length; ++i) {
    const size = bins[i]; bins[i] = prefix; prefix += size;
  }
  const indices = new Uint32Array(count);
  for(let i=0; i<count; ++i) indices[bins[depths[i]]++] = ids[i];
  if(m.cpu){
    if(!self.hasCPU){importScripts('cpu.js');self.hasCPU=true}
    const pixels=renderCPU(m,cloud,indices);
    self.postMessage({pixels,serial,count,width:m.width,height:m.height},[pixels.buffer]);
  }else self.postMessage({indices, serial}, [indices.buffer]);
}

// Bound contiguous runs once when a tile arrives. Expand bounds by the
// maximum splat radius so the pick ray can safely skip most of the cloud.
const blockSize=128;
function pickBounds(positions,length) {
  const result=new Float32Array(Math.ceil(length/blockSize)*6);
  for(let start=0,k=0;start<length;start+=blockSize,k+=6) {
    let ax=Infinity,ay=Infinity,az=Infinity,bx=-Infinity,by=-Infinity,bz=-Infinity;
    for(let i=start*4,end=4*Math.min(start+blockSize,length);i<end;i+=4) {
      const x=positions[i],y=positions[i+1],z=positions[i+2],r=positions[i+3];
      ax=Math.min(ax,x-r);ay=Math.min(ay,y-r);az=Math.min(az,z-r);
      bx=Math.max(bx,x+r);by=Math.max(by,y+r);bz=Math.max(bz,z+r);
    }
    result[k]=(ax+bx)*.5;result[k+1]=(ay+by)*.5;result[k+2]=(az+bz)*.5;
    result[k+3]=(bx-ax)*.5;result[k+4]=(by-ay)*.5;result[k+5]=(bz-az)*.5;
  }
  return result;
}

// Evaluate the same projected covariance and opacity as the vertex shader.
// Accumulate front-to-back contributions by label, including zero to prevent
// selecting an occluded colony through foreground rock or the estimated base.
function pick({token,tiles,eye,right,up,front,sx,sy,base,focal}) {
  const [ex,ey,ez]=eye,[rx,ry,rz]=right,[ux,uy,uz]=up,[fx,fy,fz]=front;
  const hits=[];
  const px=rx-sx*fx,py=ry-sx*fy,pz=rz-sx*fz;
  const qx0=ux-sy*fx,qy0=uy-sy*fy,qz0=uz-sy*fz;
  const slope=Math.sqrt(1+sx*sx+sy*sy);
  for(const k of tiles){
    const {positions,details,length,extra,labels,bounds} = cloud.get(k);
    const n=base?length:length-extra;
    for(let start=0,r=0;start<n;start+=blockSize,r+=6){
      const cx=bounds[r]-ex,cy=bounds[r+1]-ey,cz=bounds[r+2]-ez;
      const ax=bounds[r+3],ay=bounds[r+4],az=bounds[r+5];
      const marginPx=(fx*cx+fy*cy+fz*cz+ax+ay+az)*1.6/focal;
      if(marginPx<=0)continue;
      if(Math.abs(px*cx+py*cy+pz*cz)>Math.abs(px)*ax+Math.abs(py)*ay+Math.abs(pz)*az+marginPx)continue;
      if(Math.abs(qx0*cx+qy0*cy+qz0*cz)>Math.abs(qx0)*ax+Math.abs(qy0)*ay+Math.abs(qz0)*az+marginPx)continue;
      for(let i=start,end=Math.min(n,start+blockSize);i<end;++i){
        const j=4*i;
        const x=positions[j]-ex, y=positions[j+1]-ey, z=positions[j+2]-ez;
        const d=fx*x+fy*y+fz*z;
        if(d<=.018) continue;
        const X=rx*x+ry*y+rz*z;
        const margin=positions[j+3]*slope+d*1.6/focal;
        if(Math.abs(X-d*sx)>margin)continue;
        const Y=ux*x+uy*y+uz*z;
        if(Math.abs(Y-d*sy)>margin)continue;
        const k0=focal/d;
        const dx=(X-d*sx)*k0,dy=(Y-d*sy)*k0;
        const h=8*i;
        let qw=details[h+4]-128,qx=details[h+5]-128,qy=details[h+6]-128,qz=details[h+7]-128;
        const norm=Math.hypot(qw,qx,qy,qz);
        if(!norm)continue;
        qw/=norm; qx/=norm; qy/=norm; qz/=norm;
        const xx=rx-X/d*fx,xy=ry-X/d*fy,xz=rz-X/d*fz;
        const yx=ux-Y/d*fx,yy=uy-Y/d*fy,yz=uz-Y/d*fz;
        let a=0,b=0,c=0;
        function axis(X,Y,Z,sigma){
          const vx=(X*xx+Y*xy+Z*xz)*sigma*k0;
          const vy=(X*yx+Y*yy+Z*yz)*sigma*k0;
          a+=vx*vx; b+=vy*vy; c+=vx*vy;
        }
        axis(1-2*(qy*qy+qz*qz),2*(qx*qy+qz*qw),2*(qx*qz-qy*qw),scales[details[h]]);
        axis(2*(qx*qy-qz*qw),1-2*(qx*qx+qz*qz),2*(qy*qz+qx*qw),scales[details[h+1]]);
        axis(2*(qx*qz+qy*qw),2*(qy*qz-qx*qw),1-2*(qx*qx+qy*qy),scales[details[h+2]]);
        const area=Math.sqrt(Math.max(0,a*b-c*c));
        a+=.24;b+=.24;
        const det=a*b-c*c;
        const r2=(b*dx*dx-2*c*dx*dy+a*dy*dy)/det;
        if(r2>8.12)continue;
        const alpha=Math.min(.998,details[h+3]/255*Math.max(.43,area/Math.sqrt(det))*Math.exp(-.5*r2));
        hits.push({d,alpha,id:labels[i]});
      }
    }
  }
  hits.sort((a,b)=>a.d-b.d);
  const contributions = new Map();
  let transmittance=1, highest=0, hit=0;
  for(const {id,alpha} of hits){
    const v=(contributions.get(id)||0)+transmittance*alpha;
    contributions.set(id,v);
    if(v>highest){highest=v;hit=id;}
    transmittance*=1-alpha;
    if(transmittance<.005)break;
  }
  self.postMessage({token,hit:highest>.08?hit:0});
}

const scales=Float32Array.from({length:256},(_,i)=>Math.pow(2,(i-390)/30));
self.onmessage = ({data:m}) => {
  if (m.drop) { cloud.delete(m.drop); return; }
  if (m.raw) {
    const src = new Float32Array(m.raw), length = src.length / 8;
    const bytes=new Uint8Array(m.raw),details=new Uint8Array(length*8);
    const positions = new Float32Array(4*length);
    for (let i=0; i<length; i++) {
      positions[i*4]   = src[i*8];
      positions[i*4+1] = src[i*8+1];
      positions[i*4+2] = src[i*8+2];
      positions[i*4+3] = 3.6*Math.max(src[i*8+3],src[i*8+4],src[i*8+5]);
      for (let j=0;j<3;++j) details[i*8+j]=Math.round(Math.log2(src[i*8+3+j])*30+390);
      for (let j=3;j<8;++j) details[i*8+j]=bytes[i*32+24+j];
    }
    cloud.set(m.key,{raw:m.cpu?bytes:null,positions,length,offset:m.offset,extra:m.extra,labels:m.labels,details,bounds:pickBounds(positions,length)});
  } else if ('token' in m) pick(m);
  else sort(m);
};
