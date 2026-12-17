/* Software Gaussian renderer for the sorting worker. The same decoded 32-byte
   records, projected covariance and front-to-back order drive both renderers.
   The last step converts the accumulated premultiplied colors for ImageData. */
const renderCPU = (() => {
  // Quantization error in an individual Gaussian weight is below 0.00013.
  const weights = Float32Array.from({length: Math.ceil(8.12*2048)+1},
    (_,i) => Math.exp(-i/4096));
  const tints = new Float32Array(3*65536);
  for (let i=1; i<65536; ++i) {
    const h = i*.61803398875;
    for (let ch=0; ch<3; ++ch) {
      const u = h + (ch===0 ? 0 : (ch===1 ? 2/3 : 1/3));
      const hue = Math.min(1,Math.max(0,Math.abs((u-Math.floor(u))*6-3)-1));
      tints[3*i+ch] = 255*(.21+.76*hue);
    }
  }
  let accum = new Float32Array(0);

  function renderCPU(m, cloud, indices) {
    const {width:W,height:H,eye:[ex,ey,ez],front:[fx,fy,fz],right:[rx,ry,rz],
           up:[ux,uy,uz],tanY,radius,mode,selectedID,hoveredID} = m;
    const out = new Uint8ClampedArray(W*H*4);
    if (!indices.length) return out;
    if (accum.length < out.length) accum = new Float32Array(out.length);
    else accum.fill(0,0,out.length);
    const dst = accum;
    const focal = .5*H/tanY, cx = .5*(W-1), cy = .5*(H-1);
    const strength = mode==='color' ? .56 : (mode==='outline' ? .29 : 0);

    // Map each 2048-record texture row to its tile. Also handle partial rows
    // shared by multiple tiles, e.g. when a CPU-only loader packs them tightly.
    const rows = [];
    for (const key of m.tiles) {
      const tile = cloud.get(key);
      const raw = tile.raw;
      const floats = new Float32Array(raw.buffer,raw.byteOffset,raw.byteLength/4);
      const {offset,labels,length} = tile;
      const end = offset+length;
      for (let r=offset>>>11; r<=((end-1)>>>11); ++r) {
        rows[r] = {raw,floats,labels,offset,end,next:rows[r]};
      }
    }
    for (let i=0; i<indices.length; ++i) {
      const id = indices[i];
      let tile = rows[id>>>11];
      while (id<tile.offset || id>=tile.end) tile = tile.next;
      const f = tile.floats, raw = tile.raw;
      const n = id-tile.offset, p = n*8, j = n*32;
      const x = f[p]-ex, y = f[p+1]-ey, z = f[p+2]-ez;
      const d = x*fx+y*fy+z*fz;
      if (d<=.018 || raw[j+27]===0) continue;
      const invD = 1/d, k = focal*invD;
      const X = (x*rx+y*ry+z*rz)*invD, Y = (x*ux+y*uy+z*uz)*invD;
      const mx = cx+focal*X, my = cy-focal*Y;

      // Rows of the perspective Jacobian in world space. Canvas Y is down.
      const ax = rx-X*fx, ay = ry-X*fy, az = rz-X*fz;
      const bx = Y*fx-ux, by = Y*fy-uy, bz = Y*fz-uz;
      const qw=raw[j+28]-128, qx=raw[j+29]-128, qy=raw[j+30]-128, qz=raw[j+31]-128;
      const norm=2/(qw*qw+qx*qx+qy*qy+qz*qz);
      const xx=qx*qx*norm, yy=qy*qy*norm, zz=qz*qz*norm;
      const xy=qx*qy*norm, xz=qx*qz*norm, yz=qy*qz*norm;
      const wx=qw*qx*norm, wy=qw*qy*norm, wz=qw*qz*norm;
      const s0=f[p+3]*k, s1=f[p+4]*k, s2=f[p+5]*k;
      const u0=(ax*(1-yy-zz)+ay*(xy+wz)+az*(xz-wy))*s0;
      const v0=(bx*(1-yy-zz)+by*(xy+wz)+bz*(xz-wy))*s0;
      const u1=(ax*(xy-wz)+ay*(1-xx-zz)+az*(yz+wx))*s1;
      const v1=(bx*(xy-wz)+by*(1-xx-zz)+bz*(yz+wx))*s1;
      const u2=(ax*(xz+wy)+ay*(yz-wx)+az*(1-xx-yy))*s2;
      const v2=(bx*(xz+wy)+by*(yz-wx)+bz*(1-xx-yy))*s2;
      let a = u0*u0+u1*u1+u2*u2, b = v0*v0+v1*v1+v2*v2, c = u0*v0+u1*v1+u2*v2;
      const area2 = Math.max(0, a*b-c*c);
      a+=.24; b+=.24;
      // Clamp the eigenvalues only when the trace could exceed the GPU cap.
      if (a+b>129600) {
        const mid=.5*(a+b), delta=Math.sqrt(.25*(a-b)*(a-b)+c*c);
        if (mid+delta>129600) {
          const minor=Math.min(129600,mid-delta);
          const t=delta>0 ? (129600-minor)/ (2*delta) : 0;
          a=minor+t*(a-mid+delta);
          b=minor+t*(b-mid+delta);
          c*=t;
        }
      }
      const halfH=Math.sqrt(8.12*b);
      const top=Math.max(0,Math.ceil(my-halfH)), bottom=Math.min(H-1,Math.floor(my+halfH));
      if (top>bottom) continue;
      const det=a*b-c*c, invB=1/b, shear=c*invB, variance=det*invB, inverse=1/variance;
      const opacity=(raw[j+27]/255)*Math.max(.43,Math.min(1,Math.sqrt(area2/det)));

      let red=raw[j+24], green=raw[j+25], blue=raw[j+26];
      const label=tile.labels[n];
      if (label && (strength || label===selectedID || label===hoveredID)) {
        let weight=strength, tr=tints[3*label], tg=tints[3*label+1], tb=tints[3*label+2];
        if (label===selectedID) { weight=.72; tr=255; tg=198; tb=74; }
        else if (label===hoveredID) { weight=.60; tr=tg=tb=255; }
        const light=Math.min(1.15,.48+(1.02/255)*(.2126*red+.7152*green+.0722*blue));
        red+=weight*(tr*light-red);
        green+=weight*(tg*light-green);
        blue+=weight*(tb*light-blue);
      } else if (!label && mode==='color') {
        const gray=.38*(.2126*red+.7152*green+.0722*blue);
        red=.88*(.62*red+gray);
        green=.88*(.62*green+gray);
        blue=.88*(.62*blue+gray);
      }
      if (d>radius+1.2) {
        const mist=.9*(1-Math.exp(-.18*(d-radius-1.2)));
        red+=mist*(.075*255-red);
        green+=mist*(.166*255-green);
        blue+=mist*(.195*255-blue);
      }

      // Complete the quadratic in x on each scanline. Only pixels inside the
      // 2.85-sigma ellipse are visited, even for highly oblique splats.
      for (let row=top; row<=bottom; ++row) {
        const dy=row-my, rY=dy*dy*invB, center=mx+shear*dy;
        const extent=Math.sqrt((8.12-rY)*variance);
        const lo=Math.max(0,Math.ceil(center-extent)), hi=Math.min(W-1,Math.floor(center+extent));
        let at=(row*W+lo)*4;
        for (let col=lo; col<=hi; ++col,at+=4) {
          const remain=1-dst[at+3];
          if (remain<.0005) continue;
          const dx=col-center, r2=rY+dx*dx*inverse;
          const alpha=remain*Math.min(.998,opacity*weights[(r2*2048+.5)|0]);
          dst[at]+=alpha*red;
          dst[at+1]+=alpha*green;
          dst[at+2]+=alpha*blue;
          dst[at+3]+=alpha;
        }
      }
    }
    for (let i=0; i<out.length; i+=4) {
      const a=dst[i+3];
      if (a<.5/255) continue;
      const inv=1/a;
      out[i]=dst[i]*inv;
      out[i+1]=dst[i+1]*inv;
      out[i+2]=dst[i+2]*inv;
      out[i+3]=a*255;
    }
    return out;
  }
  return renderCPU;
})();
