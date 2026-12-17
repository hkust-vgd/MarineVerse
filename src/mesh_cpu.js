// Software path for browsers without WebGL2. Rasterize the same indexed
// triangles as the GPU and keep the nearest inverse depth at each pixel.
export function createCPU(canvas,mesh,images,ids,visible) {
  const ctx=canvas.getContext('2d',{alpha:true});
  if(!ctx)throw Error('Canvas 2D unavailable');
  const frame=document.createElement('canvas'),g=frame.getContext('2d');
  const photo=document.createElement('canvas');
  photo.width=1000;photo.height=1110;
  const reader=photo.getContext('2d',{willReadFrequently:true}),textures=[];
  // The software path samples at the 4 mm resolution of the ID grid.
  function texture(i){
    if(!textures[i]){
      reader.drawImage(images[i],0,0,1000,1110);
      textures[i]=reader.getImageData(0,0,1000,1110).data;
    }
    return textures[i];
  }
  const colors=[],gold=[255,193,65],white=[255,255,255],mint=[115,255,229];
  function tint(id){
    return colors[id]??=[0,2/3,1/3].map(v=>255*(.21+.76*Math.max(0,
      Math.min(1,Math.abs(((id*.61803398875+v)%1)*6-3)-1))));
  }
  const {indices,z,patches}=mesh;
  // A small rolling cache covers neighbouring rows without allocating three
  // full projected vertex arrays for the entire transect.
  const keys=new Int32Array(16384),sx=new Float32Array(16384);
  const sy=new Float32Array(16384),inv=new Float32Array(16384);
  let depth,labels,base,pixels,last='';
  function raster(c,w,h){
    const {right:r,up:u,front:f,eye:o}=c;
    const fx=.5*w/c.tanX,fy=.5*h/c.tanY;
    function project(i){
      const k=i&16383;
      if(keys[k]===i)return k;
      keys[k]=i;
      const X=(i%4001)*.01-20-o[0],Y=2.42-((i%1780445/4001)|0)*.01-o[1],Z=z[i]-o[2];
      const d=f[0]*X+f[1]*Y+f[2]*Z;
      inv[k]=d>.018?1/d:0;
      sx[k]=(w-1)*.5+fx*(r[0]*X+r[1]*Y+r[2]*Z)/d;
      sy[k]=(h-1)*.5-fy*(u[0]*X+u[1]*Y+u[2]*Z)/d;
      return k;
    }
    keys.fill(-1);depth.fill(0);labels.fill(0);base.fill(0);
    for(const patch of patches){
      if(!visible(patch,c))continue;
      const top=patch.first+patch.top,end=c.base?patch.first+patch.count:top;
      for(let k=patch.first;k<end;k+=3){
        const a=project(indices[k]),b=project(indices[k+1]),d=project(indices[k+2]);
        if(!inv[a]||!inv[b]||!inv[d])continue;
        const ax=sx[a],ay=sy[a],bx=sx[b],by=sy[b],dx=sx[d],dy=sy[d];
        const l=Math.max(0,Math.ceil(Math.min(ax,bx,dx))),t=Math.max(0,Math.ceil(Math.min(ay,by,dy)));
        const lastX=Math.min(w-1,Math.floor(Math.max(ax,bx,dx))),lastY=Math.min(h-1,Math.floor(Math.max(ay,by,dy)));
        if(l>lastX||t>lastY)continue;
        const den=(bx-ax)*(dy-ay)-(by-ay)*(dx-ax);
        if(Math.abs(den)<1e-10)continue;
        const ux=(dy-ay)/den,uy=(ax-dx)/den,vx=(ay-by)/den,vy=(bx-ax)/den;
        for(let y=t;y<=lastY;y++){
          let s=ux*(l-ax)+uy*(y-ay),v=vx*(l-ax)+vy*(y-ay);
          for(let x=l;x<=lastX;x++,s+=ux,v+=vx){
            if(s<-.000001||v<-.000001||s+v>1.000001)continue;
            const q=(1-s-v)*inv[a]+s*inv[b]+v*inv[d],p=y*w+x;
            if(q>Math.abs(depth[p]))depth[p]=k<top?q:-q;
          }
        }
      }
    }
    // Reconstruct the perspective-correct hit position from the depth buffer.
    // Only shade visible fragments. Perimeter triangles carry no colony ID.
    for(let y=0;y<h;y++){
      const ty=((h-1)*.5-y)/fy;
      for(let x=0;x<w;x++){
        const p=y*w+x,q=depth[p],j=p*4;
        if(!q)continue;
        base[j+3]=255;
        if(q<0){base[j]=12;base[j+1]=35;base[j+2]=39;continue}
        const tx=(x-(w-1)*.5)/fx;
        const X=Math.min(9999,Math.max(0,Math.floor((20+o[0]+(f[0]+tx*r[0]+ty*u[0])/q)*250)));
        const Y=Math.min(1109,Math.max(0,Math.floor((2.42-o[1]-(f[1]+tx*r[1]+ty*u[1])/q)*250)));
        const rgb=texture((X/1000)|0),i=(Y*1000+X%1000)*4;
        base[j]=rgb[i];base[j+1]=rgb[i+1];base[j+2]=rgb[i+2];
        labels[p]=ids[Y*10000+X];
      }
    }
  }
  function draw(c,mode,selected,hovered){
    const scale=Math.min(1,Math.sqrt(960000/(canvas.width*canvas.height)));
    const w=Math.max(1,Math.round(canvas.width*scale)),h=Math.max(1,Math.round(canvas.height*scale));
    if(!pixels||frame.width!==w||frame.height!==h){
      frame.width=w;frame.height=h;
      depth=new Float32Array(w*h);labels=new Uint16Array(w*h);
      pixels=g.createImageData(w,h);base=new Uint8ClampedArray(4*w*h);
    }
    // Reuse the hit buffer for hover, colony selection and overlay changes.
    const key=[w,h,...c.eye,...c.front,...c.up,c.tanX,c.tanY,c.base].join(',');
    if(last!==key){raster(c,w,h);last=key}
    const out=pixels.data;out.set(base);
    for(let p=0;p<labels.length;p++){
      const id=labels[p];
      if(!id||(mode==='natural'&&id!==selected&&id!==hovered))continue;
      const edge=id!==labels[p-1]||id!==labels[p+1]||id!==labels[p-w]||id!==labels[p+w];
      const j=p*4,light=.45+.0038*(.2126*base[j]+.7152*base[j+1]+.0722*base[j+2]);
      const color=id===selected?gold:id===hovered?white:mode==='outline'&&edge?mint:tint(id);
      const mix=edge ? .95 : id===selected ? .6 : id===hovered ? .16 : mode==='outline' ? .25 : .5;
      for(let k=0;k<3;k++)out[j+k]+=mix*(color[k]*(edge||id===hovered?1:light)-out[j+k]);
    }
    g.putImageData(pixels,0,0);
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(frame,0,0,canvas.width,canvas.height);
  }
  function dispose(){
    last='';textures.length=0;
    depth=labels=base=pixels=null;
    frame.width=photo.width=0;
  }
  return {draw,dispose};
}
