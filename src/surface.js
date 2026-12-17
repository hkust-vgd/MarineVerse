// A single indexed, metre-scale surface. Tile edges share actual vertices.
// Picking tests the displayed triangles, including the optional perimeter.
const W = 4001, H = 445, N = W * H, near = .018, far = 350;
const vertex = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in float height;
uniform vec3 eye, right, up, front;
uniform vec2 tangent, clipZ;
uniform int tile;
out vec2 uv, grid;
out float side;
void main() {
    int i = gl_VertexID % 1780445;
    vec2 q = vec2(i % 4001, i / 4001);
    side = float(gl_VertexID >= 1780445);
    vec3 p = vec3(q * vec2(.01,-.01) + vec2(-20.,2.42), height) - eye;
    float d = dot(front,p);
    gl_Position = vec4(vec2(dot(right,p), dot(up,p))/tangent, d*clipZ.x+clipZ.y,d);
    grid = 2.5*q;
    uv = q / vec2(400.,444.) - vec2(float(tile),0.);
}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2DArray;
uniform sampler2D photo;
uniform usampler2DArray labels;
uniform uint selectedID, hoveredID;
uniform int mode;
uniform float px;
in vec2 uv, grid;
in float side;
out vec4 color;
uint at(ivec2 p) {
    p = clamp(p, ivec2(0), ivec2(9999,1109));
    return texelFetch(labels,ivec3(p.x % 1000, p.y, p.x / 1000),0).r;
}
vec3 hue(uint i) {
    float h = fract(float(i) * .61803398875);
    return .21 + .76*clamp(abs(fract(h + vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);
}
void main() {
    vec3 src = texture(photo,uv).rgb;
    vec2 dx = dFdx(grid), dy = dFdy(grid);
    color = vec4(src,1.);
    if (side > 0.) {
        vec3 rock = mix(vec3(.075,.19,.21),src,.3);
        color.rgb = mix(rock, vec3(.032,.089,.106),sqrt(side));
        return;
    }
    if (mode==0 && selectedID==0u && hoveredID==0u) return;
    uint id = at(ivec2(grid));
    float edge = 0.;
    float footprint = max(length(dx),length(dy));
    // In close views find the subtexel contour of the bilinear membership
    // function. Its screen-space gradient keeps the line width in pixels.
    if (footprint * px < .52) {
        ivec2 a = ivec2(floor(grid-.5));
        vec2 f = fract(grid-.5);
        uvec4 ids = uvec4(at(a),at(a+ivec2(1,0)),at(a+ivec2(0,1)),at(a+ivec2(1,1)));
        uint key = id;
        if (selectedID!=0u && any(equal(ids,uvec4(selectedID)))) key = selectedID;
        else if (hoveredID!=0u && any(equal(ids,uvec4(hoveredID)))) key = hoveredID;
        else if (key==0u) key = max(max(ids.x,ids.y),max(ids.z,ids.w));
        if (key==0u) return;
        vec4 m = vec4(equal(ids,uvec4(key)));
        vec2 rows = mix(m.xz,m.yw,f.x);
        float value = mix(rows.x,rows.y,f.y);
        vec2 grad = vec2(mix(m.y-m.x,m.w-m.z,f.y),rows.y-rows.x);
        float deriv = max(.00001,length(vec2(dot(grad,dx),dot(grad,dy))));
        float d = abs(value-.5)/deriv;
        float width = key==selectedID ? 2.1 : key==hoveredID ? 1.27 : mode==1 ? .78 : .56;
        edge = 1.-smoothstep(width*px-.54,width*px+.54,d);
        if (edge>0. || value>.5) id = key;
    } else {
        // At distant zoom levels the mask can span multiple texels per pixel.
        // Compare neighbours in screen space to avoid thickening oblique edges.
        float width = id==selectedID && id!=0u ? 2.7 : id==hoveredID && id!=0u ? 2. : mode==1 ? 1.28 : .95;
        vec2 x = dx * width * px, y = dy * width * px;
        uvec4 ring = uvec4(at(ivec2(grid+x)),at(ivec2(grid-x)),at(ivec2(grid+y)),at(ivec2(grid-y)));
        if (id==0u) {
            if (selectedID!=0u && any(equal(ring,uvec4(selectedID)))) id=selectedID;
            else if (hoveredID!=0u && any(equal(ring,uvec4(hoveredID)))) id=hoveredID;
            else return;
            edge=.85;
        } else {
            float n = dot(vec4(notEqual(ring,uvec4(id))),vec4(1.));
            edge = min(1.,n*.48);
        }
    }
    if (id==0u) return;
    float lum = dot(src,vec3(.2126,.7152,.0722));
    if (id==selectedID) {
        vec3 gold = vec3(1.,193./255.,65./255.);
        color.rgb = mix(mix(src,gold*(.49+.87*lum),.60),gold,edge);
    } else if (id==hoveredID) {
        color.rgb = mix(src,vec3(1.),.12+.88*edge);
    } else if (mode==1) {
        color.rgb = mix(mix(src,hue(id)*(.45+.97*lum),.25),vec3(.45,1.,.898),.78*edge);
    } else if (mode==2) {
        vec3 tint = hue(id);
        vec3 stained = mix(src,tint*(.45+.97*lum),.50);
        color.rgb = mix(stained,mix(tint,vec3(1.),.32),.85*edge);
    }
}`;

// Keep the measured heights on large-scale slopes. A small symmetric filter
// suppresses sub-centimetre sawtooth ridges, without extending the mask.
function terrain(heights) {
    const z = new Float32Array(2*N);
    for (let i=0;i<N;i++) {
        if (!heights[i]) continue;
        let sum=0, weight=0;
        for (let y=-1;y<=1;y++) for (let x=-1;x<=1;x++) {
            if (i%W+x<0 || i%W+x>=W) continue;
            const h=heights[i+y*W+x];
            if (h) {
                const w=(2-Math.abs(x))*(2-Math.abs(y));
                weight+=w; sum+=w*h;
            }
        }
        z[i]=(sum/weight-1)*.0001-3;
        z[i+N]=z[i]-.085;
    }
    const patches=[], indices=[];
    for (let x=0;x<W-1;x+=100) for (let y=0;y<H-1;y+=74) {
        const first=indices.length, skirts=[];
        let lo=Infinity,hi=-Infinity;
        const wall=(a,b)=>skirts.push(a,b,b+N,a,b+N,a+N);
        for (let j=y;j<y+74;j++) for (let i=x;i<x+100;i++) {
            const a=j*W+i,b=a+1,c=a+W,d=c+1;
            const A=!!heights[a],B=!!heights[b],C=!!heights[c],D=!!heights[d];
            if (A+B+C+D<3) continue;
            if (A) {lo=Math.min(lo,z[a]);hi=Math.max(hi,z[a]);}
            if (B) {lo=Math.min(lo,z[b]);hi=Math.max(hi,z[b]);}
            if (C) {lo=Math.min(lo,z[c]);hi=Math.max(hi,z[c]);}
            if (D) {lo=Math.min(lo,z[d]);hi=Math.max(hi,z[d]);}
            // Split each quad along its gentler diagonal, including triangles
            // at the mask boundary where only three corners are covered.
            if (A && D && (!B || !C || Math.abs(z[a]-z[d])<Math.abs(z[b]-z[c]))) {
                if (B) indices.push(a,d,b);
                if (C) indices.push(a,c,d);
                if (!B || !C) wall(a,d);
            } else {
                if (A) indices.push(a,c,b);
                if (D) indices.push(b,c,d);
                if (!A || !D) wall(b,c);
            }
            if (A && B && !heights[a-W] && !heights[b-W]) wall(a,b);
            if (C && D && !heights[c+W] && !heights[d+W]) wall(c,d);
            if (A && C && (!i || (!heights[a-1] && !heights[c-1]))) wall(a,c);
            if (B && D && (i===W-2 || (!heights[b+1] && !heights[d+1]))) wall(b,d);
        }
        if (indices.length===first) continue;
        const top=indices.length-first;
        for (const k of skirts) indices.push(k);
        const min=[x*.01-20,2.42-(y+74)*.01,lo-.085], max=[x*.01-19,2.42-y*.01,hi];
        const center=min.map((v,i)=>(v+max[i])*.5);
        const radius=Math.hypot(.5,.37,(max[2]-min[2])*.5);
        patches.push({min,max,center,radius,tile:x/400|0,first,top,count:indices.length-first});
    }
    return {z,patches,indices:new Uint32Array(indices)};
}

function visible(p,c) {
    const x=p.center[0]-c.eye[0], y=p.center[1]-c.eye[1], z=p.center[2]-c.eye[2];
    const dot=v=>x*v[0]+y*v[1]+z*v[2];
    const d=dot(c.front);
    return d+p.radius>near && d-p.radius<far &&
        Math.abs(dot(c.right))<=d*c.tanX+p.radius*Math.hypot(1,c.tanX) &&
        Math.abs(dot(c.up))<=d*c.tanY+p.radius*Math.hypot(1,c.tanY);
}

function raycast(mesh,ids,c,rx,ry) {
    const o=c.eye, v=c.front.map((s,i)=>s+rx*c.right[i]+ry*c.up[i]);
    // A ray exactly on a shared edge must not fall through both triangles.
    // The tolerance is dimensionless in barycentric coordinates.
    const eps=1e-8;
    let closest=far, found=false;
    const {patches,indices,z}=mesh;
    for (const patch of patches) {
        let start=near, end=closest;
        for (let k=0;k<3;k++) {
            if (Math.abs(v[k])<1e-12) {
                if (o[k]<patch.min[k] || o[k]>patch.max[k]) end=-1;
                continue;
            }
            const a=(patch.min[k]-o[k])/v[k], b=(patch.max[k]-o[k])/v[k];
            start=Math.max(start,Math.min(a,b)); end=Math.min(end,Math.max(a,b));
        }
        if (start>end) continue;
        const stop=patch.first+(c.base?patch.count:patch.top);
        for (let k=patch.first;k<stop;k+=3) {
            const a=indices[k],b=indices[k+1],d=indices[k+2];
            const x=a%W, y=Math.floor(a%N/W);
            const ex=(b%W-x)*.01, ey=(y-Math.floor(b%N/W))*.01, ez=z[b]-z[a];
            const fx=(d%W-x)*.01, fy=(y-Math.floor(d%N/W))*.01, fz=z[d]-z[a];
            const px=v[1]*fz-v[2]*fy,py=v[2]*fx-v[0]*fz,pz=v[0]*fy-v[1]*fx;
            const det=ex*px+ey*py+ez*pz;
            if (Math.abs(det)<1e-14) continue;
            const tx=o[0]+20-x*.01,ty=o[1]-2.42+y*.01,tz=o[2]-z[a];
            const u=(tx*px+ty*py+tz*pz)/det;
            if (u < -eps || u > 1+eps) continue;
            const qx=ty*ez-tz*ey, qy=tz*ex-tx*ez, qz=tx*ey-ty*ex;
            const w=(qx*v[0]+qy*v[1]+qz*v[2])/det;
            if (w < -eps || u+w > 1+eps) continue;
            const t=(fx*qx+fy*qy+fz*qz)/det;
            if (t>=near && t<closest) {
                closest=t; found=k<patch.first+patch.top;
            }
        }
    }
    if (!found) return 0;
    const i=Math.floor((o[0]+20+v[0]*closest)*250);
    const j=Math.floor((2.42-o[1]-v[1]*closest)*250);
    return ids[j*10000+i]||0;
}

export async function create(canvas, heights, images, ids, loadPhoto, plan, requestDraw) {
    const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:true,premultipliedAlpha:true});
    if (heights.length!==N || ids.length!==11100000)
        throw Error('The surface and colony map dimensions do not match.');
    const mesh=terrain(heights);
    let camera=null, triangles=0, pending=0;
    function pick(x,y) {
        const w=canvas.width, h=canvas.height;
        if (!camera || !(x>=0 && y>=0 && x<w && y<h)) return 0;
        return raycast(mesh,ids,camera,((Math.floor(x)+.5)*2/w-1)*camera.tanX,(1-(Math.floor(y)+.5)*2/h)*camera.tanY);
    }
    if(!gl){
        const [{createCPU}]=await Promise.all([import('./mesh_cpu.js'),...Array.from({length:10},(_,i)=>loadPhoto(i))]);
        const cpu=createCPU(canvas,mesh,images,ids,visible);
        return {
            draw(c,...args){camera=c;cpu.draw(c,...args)},
            pick,dispose:cpu.dispose,
            stats:()=>({cpu:true,n:mesh.indices.length/3,pending:0})
        };
    }
    const program=gl.createProgram();
    for (const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
        const sh=gl.createShader(type);
        gl.shaderSource(sh,src); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
        gl.attachShader(program,sh); gl.deleteShader(sh);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const u={};
    for (const key of ['eye','right','up','front','tangent','clipZ','tile','labels','photo','mode','px','selectedID','hoveredID'])
        u[key]=gl.getUniformLocation(program,key);
    gl.uniform2f(u.clipZ,(far+near)/(far-near),-2*far*near/(far-near));
    gl.uniform1i(u.photo,0); gl.uniform1i(u.labels,1);
    const buffers=[];
    for (const [type,data] of [[gl.ARRAY_BUFFER,mesh.z],[gl.ELEMENT_ARRAY_BUFFER,mesh.indices]]) {
        const buf=gl.createBuffer();
        gl.bindBuffer(type,buf); gl.bufferData(type,data,gl.STATIC_DRAW); buffers.push(buf);
    }
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,1,gl.FLOAT,false,4,0);
    const aniso=gl.getExtension('EXT_texture_filter_anisotropic');
    // An overview from the orthophoto is available immediately. Request
    // high-resolution textures only where the camera can see their triangles.
    const scratch=document.createElement('canvas');
    scratch.width=240;scratch.height=266;
    const ctx=scratch.getContext('2d');
    const textures=Array.from({length:10},(_,i)=>{
        ctx.clearRect(0,0,240,266);
        ctx.drawImage(plan,i*240,0,240,266,0,0,240,266);
        const t=gl.createTexture(), target=gl.TEXTURE_2D;
        gl.bindTexture(target,t);
        gl.texParameteri(target,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
        gl.texParameteri(target,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        if (aniso) gl.texParameterf(target,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        gl.texImage2D(target,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,scratch);
        gl.generateMipmap(target); return t;
    });
    const detailed=new Map(), loading=new Set(), failed=new Set();
    const capacity=matchMedia('(pointer:coarse)').matches?3:5;
    let disposed=false;
    function detail(tile){
        if(detailed.has(tile)){
            const t=detailed.get(tile);
            detailed.delete(tile);detailed.set(tile,t);
            return t;
        }
        if(!loading.has(tile)&&!failed.has(tile)){
            loading.add(tile);
            loadPhoto(tile).then(()=>{
                if(disposed)return;
                const t=gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D,t);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
                if(aniso)gl.texParameterf(gl.TEXTURE_2D,aniso.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
                gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,images[tile]);
                gl.generateMipmap(gl.TEXTURE_2D);
                if(gl.getError()!==gl.NO_ERROR){
                    gl.deleteTexture(t);
                    throw Error('Unable to upload texture');
                }
                detailed.set(tile,t);
                if(detailed.size>capacity){
                    const first=detailed.keys().next().value;
                    gl.deleteTexture(detailed.get(first));detailed.delete(first);
                }
            }).catch(err=>{
                failed.add(tile);console.warn('Using overview texture for tile '+tile,err);
            }).finally(()=>{loading.delete(tile);if(!disposed)requestDraw()});
        }
        return textures[tile];
    }
    // Integer texture pages keep the 10,000-column mask within GL size limits.
    const labels=gl.createTexture(), target=gl.TEXTURE_2D_ARRAY;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(target,labels);
    gl.texStorage3D(target,1,gl.R16UI,1000,1110,10);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH,10000);
    for (let k=0;k<10;k++)
        gl.texSubImage3D(target,0,0,0,k,1000,1110,1,gl.RED_INTEGER,gl.UNSIGNED_SHORT,ids,k*1000);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH,0);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.clearColor(0,0,0,0);
    if(gl.getError()!==gl.NO_ERROR)throw Error("Could not load mesh geometry and masks.");
    function draw(c,mode='natural',selectedID=0,hoveredID=0) {
        camera=c;
        gl.viewport(0,0,canvas.width,canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        for (const k of ['eye','right','up','front']) gl.uniform3fv(u[k],c[k]);
        gl.uniform2f(u.tangent,c.tanX,c.tanY);
        gl.uniform1i(u.mode,mode==='color'?2:mode==='outline'?1:0);
        gl.uniform1ui(u.selectedID,selectedID||0); gl.uniform1ui(u.hoveredID,hoveredID||0);
        gl.uniform1f(u.px,Math.min(3,canvas.width/(canvas.clientWidth||canvas.width)));
        let tile=-1;
        triangles=0;pending=0;
        const shown=mesh.patches.filter(p=>visible(p,c));
        const distance=i=>Math.abs(i*4-18-c.target[0]);
        const nearest=[...new Set(shown.map(p=>p.tile))].sort((i,j)=>distance(i)-distance(j)).slice(0,capacity);
        for (const patch of shown) {
            if (tile!==patch.tile) {
                tile=patch.tile;
                const full=c.radius<10&&nearest.includes(tile);
                const texture=full?detail(tile):textures[tile];
                if(full&&loading.has(tile))pending++;
                gl.uniform1i(u.tile,tile);gl.bindTexture(gl.TEXTURE_2D,texture);
            }
            triangles+=(c.base?patch.count:patch.top)/3;
            gl.drawElements(gl.TRIANGLES,c.base?patch.count:patch.top,gl.UNSIGNED_INT,4*patch.first);
        }
    }
    function dispose() {
        disposed=true;
        for (const t of [...textures,...detailed.values(),labels]) gl.deleteTexture(t);
        for (const b of buffers) gl.deleteBuffer(b);
        gl.deleteProgram(program); camera=null;
    }
    return {draw,pick,dispose,stats:()=>({n:triangles,pending,refined:detailed.size})};
}
