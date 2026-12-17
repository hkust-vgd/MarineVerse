// Six bytes for tile-relative coordinates, log sigma, RGBA and a stereographic rotation.
const scales=Float32Array.from({length:256},(_,i)=>Math.pow(2,(i-390)/30));
export function decode(tile,buf,count) {
  const u=new Uint8Array(buf,0,16*count), h=new Uint16Array(buf,0,8*count);
  const result=new ArrayBuffer(32*count), a=new Float32Array(result), b=new Uint8Array(result);
  const [x,y,z]=tile.min, [sx,sy,sz]=tile.max.map((v,i)=>(v-tile.min[i])/65535);
  for(let i=0;i<u.length;i+=16) {
    const j=i/2,k=i*2;
    a[j]=x+h[j]*sx; a[j+1]=y+h[j+1]*sy; a[j+2]=z+h[j+2]*sz;
    a[j+3]=scales[u[i+6]]; a[j+4]=scales[u[i+7]]; a[j+5]=scales[u[i+8]];
    b[k+24]=u[i+9]; b[k+25]=u[i+10]; b[k+26]=u[i+11]; b[k+27]=u[i+12];
    const l=(u[i+13]-128)/127,m=(u[i+14]-128)/127,n=(u[i+15]-128)/127;
    const d=256/(1+l*l+m*m+n*n);
    b[k+28]=Math.min(255,Math.round(d));
    b[k+29]=Math.min(255,Math.round(l*d+128));
    b[k+30]=Math.min(255,Math.round(m*d+128));
    b[k+31]=Math.min(255,Math.round(n*d+128));
  }
  return result;
}
