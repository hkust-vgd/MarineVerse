// Same orthographic grid and instance IDs on devices without WebGL2.
export function create(canvas,source,images,ids){
  const ctx=canvas.getContext('2d');
  let last='',layers=[],left,top,scale;
  const colors=[];
  function color(i){
    const h=(i*.61803398875)%1;
    return colors[i]??=Array.from({length:3},(_,j)=>Math.round(50+205*Math.max(0,Math.min(1,Math.abs(((h+[0,2/3,1/3][j])%1)*6-3)-1))));
  }
  function overlay(n,mode,selected,hovered){
    const a=document.createElement('canvas');a.width=1000;a.height=1110;
    const g=a.getContext('2d'),im=g.createImageData(1000,1110);
    for(let y=0;y<1110;y++)for(let x=0;x<1000;x++){
      const i=y*10000+n*1000+x,id=ids[i];
      if(!id)continue;
      const edge=ids[i-1]!==id||ids[i+1]!==id||ids[i-10000]!==id||ids[i+10000]!==id;
      const active=id===selected||id===hovered;
      if(!active&&(mode==='natural'||(mode==='outline'&&!edge)))continue;
      const tint=id===selected?[255,198,65]:id===hovered?[255,255,255]:mode==='outline'?[102,246,219]:color(id);
      const j=(y*1000+x)*4;
      im.data[j]=tint[0];im.data[j+1]=tint[1];im.data[j+2]=tint[2];im.data[j+3]=edge?245:active?133:112;
    }
    g.putImageData(im,0,0);return a;
  }
  return {
    draw(c,mode,selected,hovered){
      if(canvas.width!==source.width||canvas.height!==source.height){canvas.width=source.width;canvas.height=source.height}
      const key=[mode,selected,hovered].join('-');if(key!==last){last=key;layers=[]}
      const w=canvas.width,h=canvas.height;
      scale=h/(2*c.radius*c.tanY*250);
      left=w/2-(c.target[0]+20)*250*scale;top=h/2-(2.42-c.target[1])*250*scale;
      ctx.clearRect(0,0,w,h);
      for(let n=0;n<10;n++){
        const a=left+n*1000*scale,b=a+1000*scale;if(a>w||b<0)continue;
        const args=[Math.floor(a),top,Math.ceil(b)-Math.floor(a),1110*scale];
        ctx.drawImage(images[n],...args);
        layers[n]??=overlay(n,mode,selected,hovered);ctx.drawImage(layers[n],...args);
      }
    },
    pick(x,y){
      const u=Math.floor((x-left)/scale),v=Math.floor((y-top)/scale);
      return u<0||v<0||u>=10000||v>=1110?0:ids[10000*v+u];
    }
  };
}
