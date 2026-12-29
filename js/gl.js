// WebGL2 develop engine. Every edit is a uniform; the photo itself is never changed.
import { SPACE, between } from './color.js';
import { canWide } from './wide.js';
const VS = `#version 300 es
in vec2 p; out vec2 uv; uniform float flip;
void main(){ uv=p*.5+.5; gl_Position=vec4(p.x, flip>.5?-p.y:p.y, 0., 1.); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
`;
// 1. crop, rotate, resample
const F_GEO = HEAD + `uniform sampler2D src; uniform mat3 m; uniform vec2 size; uniform float up;
vec4 cubic(vec2 u){
  vec2 q=u*size, c=floor(q-.5)+.5, f=q-c;
  vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f);
  vec2 w12=w1+w2, t0=(c-1.)/size, t3=(c+2.)/size, t12=(c+w2/w12)/size;
  vec4 r=textureLod(src,vec2(t12.x,t0.y),0.)*w12.x*w0.y + textureLod(src,vec2(t0.x,t12.y),0.)*w0.x*w12.y
   + textureLod(src,t12,0.)*w12.x*w12.y + textureLod(src,vec2(t3.x,t12.y),0.)*w3.x*w12.y + textureLod(src,vec2(t12.x,t3.y),0.)*w12.x*w3.y;
  return clamp(r/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y),0.,1.);
}
void main(){ vec2 s=(m*vec3(uv,1.)).xy; o = up>.5 ? cubic(s) : texture(src,s,-.4); }`;
// 1b. makes a photo smaller for saving, one direction at a time, with a filter that keeps fine detail (Lanczos)
const F_FIT = HEAD + `uniform sampler2D src; uniform vec2 dir; uniform float n;
void main(){ float R=max(1.,n), at=dot(uv,dir)*dot(vec2(textureSize(src,0)),dir), a=ceil(at-3.*R-.5); vec2 one=dir/vec2(textureSize(src,0)); vec4 s=vec4(0.); float w=0.;
  for(int i=0;i<64;i++){ float p=a+float(i), d=abs(p+.5-at)/R; if(p+.5-at>3.*R) break; if(d<3.){ float x=3.14159265*d, k=d<1e-4?1.:3.*sin(x)*sin(x/3.)/(x*x); s+=k*texture(src,uv*(1.-dir)+one*(p+.5)); w+=k; } }
  o=clamp(s/w,0.,1.); }`;
// 2. noise reduction (edge-preserving, luma and colour separately)
const F_NR = HEAD + `uniform sampler2D src; uniform vec2 px; uniform float nl, nc, stepPx;
float Y(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  vec4 c0=texture(src,uv); vec3 c=c0.rgb; float y=Y(c); vec3 ch=c-y;
  float sl=.012+nl*.09, sc=.02+nc*.22, wl=0., wc=0., al=0.; vec3 ac=vec3(0.);
  for(int j=-3;j<=3;j++) for(int i=-3;i<=3;i++){
    vec2 d=vec2(i,j); float g=exp(-dot(d,d)/9.);
    vec3 s=texture(src,uv+d*px*stepPx).rgb; float ys=Y(s); vec3 cs=s-ys;
    float dl=(ys-y)/sl, w=g*exp(-dl*dl*.5); al+=ys*w; wl+=w;
    vec3 e=(cs-ch)/sc; float v=g*exp(-dot(e,e)*.5)*exp(-abs(ys-y)*6.); ac+=cs*v; wc+=v;
  }
  float yo=mix(y, al/wl, min(1.,nl*3.)); vec3 co=mix(ch, ac/wc, min(1.,nc*3.));
  o=vec4(clamp(yo+co,0.,1.),c0.a);
}`;
// 3. wide blur used for local tone, clarity and haze; alpha holds the darkest channel
const F_BLUR = HEAD + `uniform sampler2D src; uniform vec2 dir; uniform float first;
vec4 g(vec2 u){ vec4 c=texture(src,u); if(first>.5) c.a=min(c.r,min(c.g,c.b)); return c; }
void main(){ vec4 a=vec4(0.); float w=0.;
  for(int i=-12;i<=12;i++){ float k=exp(-float(i*i)/60.); a+=g(uv+dir*float(i))*k; w+=k; } o=a/w; }`;
// 4. develop
const F_DEV = HEAD + `
uniform sampler2D src, blur, curve, mk, orig; uniform sampler3D lut; uniform vec2 px; uniform mat3 mkM; uniform float mkMode, mkAmt, dith;
uniform float local, split, bw, lutAmt, lutN, sharpR, texR, aspect, seed, noisy;
uniform float exposure,contrast,highlights,shadows,whites,blacks,vibrance,saturation,texAmt,clarity,dehaze,vignette,grain,sharpen;
uniform mat3 cm; uniform float cg; uniform vec3 wb, lutMin, lutMax; uniform vec3 mix8[8]; uniform vec3 gr[3]; uniform float grBal;
float Y(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 gam(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
// From the space the photo is edited in to the space it is wanted in. Colors that do not fit are eased in, which keeps their detail.
vec3 give(vec3 c){
  if(cg<.5) return c; vec3 l=cm*lin(c); float lo=min(l.r,min(l.g,l.b)), hi=max(l.r,max(l.g,l.b)), y=clamp(Y(l),0.,1.), k=1.;
  if(lo<0.) k=min(k,y/(y-lo)); if(hi>1.) k=min(k,(1.-y)/(hi-y+1e-5)); l=clamp(mix(l,y+(l-y)*k,.3),0.,1.);
  return cg>1.5 ? pow(l,vec3(256./563.)) : gam(l);
}
vec3 expose(vec3 c){
  vec3 l=lin(c)*wb*exp2(exposure);
  vec3 k=l; const float a=.7; k=mix(l, a+(1.-a)*(1.-exp(-(l-a)/(1.-a))), step(a,l));
  return gam(mix(l,k,smoothstep(0.,.6,exposure)));
}
vec3 toHsl(vec3 c){ float a=max(c.r,max(c.g,c.b)), b=min(c.r,min(c.g,c.b)), d=a-b, l=(a+b)*.5, h=0., s=0.;
  if(d>1e-5){ s=d/(1.-abs(2.*l-1.)+1e-5); h = a==c.r ? mod((c.g-c.b)/d,6.) : a==c.g ? (c.b-c.r)/d+2. : (c.r-c.g)/d+4.; h/=6.; } return vec3(h,clamp(s,0.,1.),l); }
vec3 toRgb(vec3 h){ vec3 k=clamp(abs(mod(h.x*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.); return h.z+h.y*(k-.5)*(1.-abs(2.*h.z-1.)); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec4 s0=texture(src,uv); vec3 c=s0.rgb;
  if(uv.x<split){ s0=texture(orig,uv); o=vec4(give(s0.rgb),s0.a); return; }
  vec4 B = local>.5 ? texture(blur,uv) : vec4(c,min(c.r,min(c.g,c.b)));
  if(local>.5 && (sharpen>0. || texAmt!=0.)){
    vec3 a=vec3(0.), t=vec3(0.);
    for(int i=0;i<8;i++){ float an=float(i)*.7853982; vec2 d=vec2(cos(an),sin(an))*px; a+=texture(src,uv+d*sharpR).rgb; t+=texture(src,uv+d*texR).rgb+texture(src,uv+d*texR*.5).rgb; }
    float y=Y(c), hi=y-Y(a/8.), md=y-Y(t/16.);
    if(sharpen>0.){ // only where there is more going on than noise, and hardly past the brightest and darkest neighbor, so edges get no halo
      float lo=y, up=y, s1=0., s2=0.; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ float v=Y(texture(src,uv+vec2(i,j)*px*max(1.,sharpR/1.1)).rgb); lo=min(lo,v); up=max(up,v); s1+=v; s2+=v*v; }
      float sd=sqrt(max(s2/9.-s1*s1/81.,0.)), z=y+hi*sharpen*2.4*smoothstep(noisy*1.1+.002,noisy*2.6+.012,sd), e=(up-lo)*.18+.004;
      z-=max(z-up-e,0.)*.85; z+=max(lo-e-z,0.)*.85; c+=z-y;
    }
    c+=clamp(md*texAmt*1.3*(texAmt>0.&&noisy>0.?smoothstep(noisy*.4,noisy*1.4,abs(md)):1.),-.2,.2);
  }
  // haze: lift the veil estimated from the darkest channel nearby
  if(dehaze>0.){ float h=clamp(B.a,0.,.95)*dehaze*.62; c=max((c-h)/(1.-h),0.); float hb=h; B.rgb=max((B.rgb-hb)/(1.-hb),0.); c=mix(vec3(Y(c)),c,1.+dehaze*.12); }
  else if(dehaze<0.) { c=mix(c,vec3(.86),-dehaze*.45); B.rgb=mix(B.rgb,vec3(.86),-dehaze*.45); }
  c=expose(max(c,0.)); vec3 b=expose(B.rgb);
  float L=Y(c), Lb=Y(b), m=clamp(mix(L,Lb,.65),0.,1.), N=L;
  N*=exp2(shadows*1.35*pow(1.-m,3.)*(shadows>0.?smoothstep(0.,.08,L)*.35+.65:1.));
  N*=exp2(highlights*(highlights<0.?.75*(1.-.4*smoothstep(.88,1.,L)):.4)*pow(m,2.6)); // blown areas stay light instead of turning grey
  N*=1.+whites*.28*pow(clamp(L,0.,1.),2.);
  N+=blacks*.16*pow(1.-clamp(L,0.,1.),4.);
  if(local>.5) { float d=L-Lb; N+=d/(1.+3.2*abs(d))*clarity*.8*(1.-pow(abs(2.*clamp(L,0.,1.)-1.),3.)); }
  float x=clamp(N,0.,1.), S=x*x*(3.-2.*x);
  N = contrast>0. ? mix(N,S,contrast*.85) : mix(N,.48+(N-.48)*.45,-contrast);
  // lifting dark colors raises their saturation less than their brightness, so deep reds and blues do not glow
  { float k=max(N,0.)/max(L,.001); c = L>.001 ? max(max(N,0.)+(c-L)*(k>1.?pow(k,.5):k),0.) : c+max(N,0.); }
  { float over=max(c.r,max(c.g,c.b)); if(over>1.){ float y=min(Y(c),1.); c=mix(vec3(y),c,clamp((1.-y)/(over-y+1e-4),0.,1.)*.6+.4*step(over,1.)); } }
  c=clamp(c,0.,1.);
  c=vec3(texture(curve,vec2(c.r*.99609+.00195,.5)).r,texture(curve,vec2(c.g*.99609+.00195,.5)).g,texture(curve,vec2(c.b*.99609+.00195,.5)).b);
  // colour mixer
  vec3 h=toHsl(c); float H=h.x*360.; vec3 adj=vec3(0.);
  float ctr[9]=float[9](0.,30.,60.,120.,180.,225.,275.,320.,360.);
  for(int i=0;i<8;i++){ if(H>=ctr[i]&&H<=ctr[i+1]){ float t=smoothstep(0.,1.,(H-ctr[i])/(ctr[i+1]-ctr[i])); adj=mix(mix8[i],mix8[(i+1)%8],t); break; } }
  float sw=smoothstep(.02,.2,h.y);
  if(bw>.5){ float g=Y(c); c=vec3(clamp(g*(1.+adj.z*.9*h.y),0.,1.)); }
  else {
    h.x=fract(h.x+adj.x*sw*.09+1.); vec3 k=toRgb(h); float y0=Y(c); k*= (y0+1e-4)/(Y(k)+1e-4); c=mix(c,k,step(.0001,abs(adj.x)));
    float y=Y(c), sat=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
    float skin=1.-.55*smoothstep(35.,0.,abs(H-25.));
    float f=(1.+saturation)*(1.+vibrance*(vibrance>0.?(1.-sat)*(1.-sat)*1.3*skin:.8*(1.-sat*.5)))*(1.+adj.y*sw);
    c=y+(c-y)*max(f,0.); c*=exp2(adj.z*sw*.9*min(1.,h.y*1.6));
  }
  c=clamp(c,0.,1.);
  { float y=Y(c), p=.5-grBal*.25; float ws=1.-smoothstep(0.,p+.15,y), wh=smoothstep(p-.15,1.,y), wm=clamp(1.-ws-wh,0.,1.); c+=gr[0]*ws*(.35+y)+gr[1]*wm+gr[2]*wh; }
  c=clamp(c,0.,1.);
  if(lutAmt>0.){ vec3 q=clamp((c-lutMin)/(lutMax-lutMin),0.,1.); c=mix(c,texture(lut,(q*(lutN-1.)+.5)/lutN).rgb,lutAmt); }
  if(vignette!=0.){ vec2 d=(uv-.5)*vec2(mix(1.,aspect,.5),mix(1.,1./aspect,.5)); float v=smoothstep(.22,.82,length(d)*1.15); c= vignette<0. ? c*(1.+vignette*v*.95) : mix(c,vec3(1.),vignette*v*.85); }
  if(grain>0.){ vec2 g=uv*vec2(aspect,1.)*620.; float n=noise(g+seed)*.6+noise(g*2.1+seed)*.4-.5; float y=Y(c); c+=n*grain*.34*(1.-.7*abs(2.*y-1.)); }
  if(mkMode==1.){ float a=texture(mk,(mkM*vec3(uv,1.)).xy).r*mkAmt; c=mix(s0.rgb,clamp(c,0.,1.),a)+dith*(hash(uv*917.3+seed)-.5)/255.; o=vec4(clamp(c,0.,1.),s0.a); return; }
  c=give(clamp(c,0.,1.)); if(mkMode==2.) c=mix(c,vec3(1.,.16,.25),texture(mk,(mkM*vec3(uv,1.)).xy).r*.55);
  o=vec4(c,s0.a);
}`;
// 5. a mask: invert, then grow or shrink by cutting a blurred copy above or below its middle
const F_MASK = HEAD + `uniform sampler2D src; uniform float raw,inv,cut;
void main(){ vec4 c=texture(src,uv); float a=raw>.5?c.a:c.r; if(inv>.5) a=1.-a; if(cut>0.) a=smoothstep(cut-.1,cut+.1,a); o=vec4(a); }`;

export class Engine {
  constructor(canvas) { this.canvas = canvas; this.init(); }
  init() {
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false });
    if (!gl) throw new Error('This browser has no WebGL2, which the editor needs.');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.P = { geo: this.prog(F_GEO), fit: this.prog(F_FIT), nr: this.prog(F_NR), blur: this.prog(F_BLUR), dev: this.prog(F_DEV), mask: this.prog(F_MASK) }; this.mk = new Map();
    this.rt = {}; this.luts = new Map(); this.srcTex = null; this.geoKey = '';
    this.curveTex = this.tex(); this.setCurve(null); this.flat = this.curveTex; this.curveTex = this.tex(); this.setCurve(null);
    this.noLut = this.makeLut({ n: 2, data: new Float32Array([0,0,0,1,0,0,0,1,0,1,1,0,0,0,1,1,0,1,0,1,1,1,1,1]) });
  }
  prog(fs) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h);
      if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(h));
      gl.attachShader(p, h);
    }
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = [gl.getUniformLocation(p, a.name), a.type]; }
    return { p, u };
  }
  tex(target) {
    const gl = this.gl, t = gl.createTexture(), g = target || gl.TEXTURE_2D; gl.bindTexture(g, t);
    for (const k of ['TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'TEXTURE_WRAP_R']) gl.texParameteri(g, gl[k], gl.CLAMP_TO_EDGE);
    gl.texParameteri(g, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(g, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }
  target(name, w, h, half) {
    const gl = this.gl; let r = this.rt[name];
    if (r && r.w === w && r.h === h) return r;
    if (r) { gl.deleteTexture(r.t); gl.deleteFramebuffer(r.f); }
    const t = this.tex(), f = gl.createFramebuffer(); half = half && this.half;
    gl.texImage2D(gl.TEXTURE_2D, 0, half ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, half ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return this.rt[name] = { t, f, w, h };
  }
  freeBig() { for (const k of ['xgeo', 'xnr', 'xout']) { const r = this.rt[k]; if (r) { this.gl.deleteTexture(r.t); this.gl.deleteFramebuffer(r.f); delete this.rt[k]; } } }
  // Photos with more colors than sRGB are edited in Display P3
  setSource(canvas) {
    const gl = this.gl; this.space = canvas.wide ? 'p3' : 'srgb'; if (canWide()) { gl.unpackColorSpace = canvas.wide ? 'display-p3' : 'srgb'; gl.drawingBufferColorSpace = canvas.wide ? 'display-p3' : 'srgb'; } if (this.srcTex) gl.deleteTexture(this.srcTex);
    this.srcTex = this.tex(); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.sw = canvas.width; this.sh = canvas.height; this.geoKey = '';
  }
  patchSource(canvas, x, y) {
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, canvas); gl.generateMipmap(gl.TEXTURE_2D); this.geoKey = '';
  }
  setCurve(bytes) {
    const gl = this.gl; if (!bytes) { bytes = new Uint8Array(1024); for (let i = 0; i < 256; i++) bytes.fill(i, i * 4, i * 4 + 4); }
    gl.bindTexture(gl.TEXTURE_2D, this.curveTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }
  makeLut(l) {
    const gl = this.gl, t = this.tex(gl.TEXTURE_3D), n = l.n, d = new Float32Array(n * n * n * 4);
    for (let i = 0, j = 0; i < l.data.length; i += 3, j += 4) { d[j] = l.data[i]; d[j + 1] = l.data[i + 1]; d[j + 2] = l.data[i + 2]; d[j + 3] = 1; }
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, d); return t;
  }
  lut(l) {
    if (!l) return this.noLut; let t = this.luts.get(l.id);
    if (!t) { if (this.luts.size > 40) { const [k, v] = this.luts.entries().next().value; this.gl.deleteTexture(v); this.luts.delete(k); } t = this.makeLut(l); }
    else this.luts.delete(l.id);
    this.luts.set(l.id, t); return t;
  }
  draw(prog, target, uni, w, h) {
    const gl = this.gl; gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
    gl.viewport(0, 0, w ?? target.w, h ?? target.h); let unit = 0; uni.flip = target ? 0 : 1;
    for (const k in uni) {
      const a = prog.u[k]; if (!a) continue; const v = uni[k], l = a[0];
      if (a[1] === gl.SAMPLER_2D || a[1] === gl.SAMPLER_3D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(a[1] === gl.SAMPLER_3D ? gl.TEXTURE_3D : gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); }
      else if (a[1] === gl.FLOAT_MAT3) gl.uniformMatrix3fv(l, false, v);
      else if (a[1] === gl.FLOAT_VEC3) gl.uniform3fv(l, v);
      else if (a[1] === gl.FLOAT_VEC2) gl.uniform2fv(l, v);
      else gl.uniform1f(l, v);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // The wide blur that local tone, clarity and haze look at
  soft(from, w, h, pre) {
    const gl = this.gl, k = 288 / Math.max(w, h), bw = Math.max(8, Math.round(w * k)), bh = Math.max(8, Math.round(h * k));
    // step down gently first so the wide blur does not alias
    let cw = w, ch = h, i = 0;
    while (cw > bw * 3) { cw = Math.max(bw, cw >> 1); ch = Math.max(bh, ch >> 1); const s = this.target(pre + 'ds' + i++, cw, ch); this.draw(this.P.geo, s, { src: from.t, m: [1,0,0,0,1,0,0,0,1], size: [1, 1], up: 0 }); from = s; }
    const b1 = this.target(pre + 'b1', bw, bh, true), b2 = this.target(pre + 'b2', bw, bh, true);
    this.draw(this.P.blur, b1, { src: from.t, dir: [1 / bw, 0], first: 1 }); this.draw(this.P.blur, b2, { src: b1.t, dir: [0, 1 / bh], first: 0 });
    if (pre) for (let j = 0; j < i; j++) this.drop(pre + 'ds' + j);
    return b2;
  }
  drop(name) { const r = this.rt[name]; if (r) { this.gl.deleteTexture(r.t); this.gl.deleteFramebuffer(r.f); delete this.rt[name]; } }
  // Where a mask applies, after invert, edge and feather. m: {id, src: canvas, v: its version, inv, edge, feather}
  mask(m) {
    const gl = this.gl; let e = this.mk.get(m.id); if (!e) this.mk.set(m.id, e = { t: this.tex() });
    if (e.v !== m.v || e.c !== m.src) { gl.bindTexture(gl.TEXTURE_2D, e.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, m.src); e.v = m.v; e.c = m.src; e.key = ''; }
    const key = [m.inv, m.edge, m.feather].join(), name = 'mk' + m.id; if (e.key === key) return this.rt[name].t; e.key = key;
    const W = m.src.width, H = m.src.height, L = Math.max(W, H), grow = Math.abs(m.edge) / 100 * .025 * L, sig = (m.feather / 100) ** 1.5 * .07 * L;
    const blur = (from, s, to) => { const k = Math.min(1, 5.48 / s), bw = Math.max(8, Math.round(W * k)), bh = Math.max(8, Math.round(H * k)), f = s * k / 5.48; let cw = W, ch = H, i = 0; while (cw > bw * 2) { cw = Math.max(bw, cw >> 1); ch = Math.max(bh, ch >> 1); const q = this.target('md' + i++, cw, ch); this.draw(this.P.mask, q, { src: from.t, raw: 0, inv: 0, cut: 0 }); from = q; } const a = this.target('mb', bw, bh, true), b = this.target(to, bw, bh, true); this.draw(this.P.blur, a, { src: from.t, dir: [f / bw, 0], first: 0 }); this.draw(this.P.blur, b, { src: a.t, dir: [0, f / bh], first: 0 }); return b; };
    let c = this.target(grow || sig ? 'mr' : name, W, H); this.draw(this.P.mask, c, { src: e.t, raw: 1, inv: m.inv ? 1 : 0, cut: 0 });
    if (grow) { const b = blur(c, grow, 'mg'); c = this.target(sig ? 'mr' : name, W, H); this.draw(this.P.mask, c, { src: b.t, raw: 0, inv: 0, cut: m.edge > 0 ? .16 : .84 }); }
    if (sig) c = blur(c, sig, name); return c.t;
  }
  clearMasks() { for (const [id, e] of this.mk) { this.gl.deleteTexture(e.t); this.drop('mk' + id); } this.mk.clear(); for (const k of Object.keys(this.rt)) if (/^(m[rgb]$|md)/.test(k)) this.drop(k); }
  // opts: {w,h, matrix, full:[w,h] of the finished photo, lut, split, screen, prefix, masks, show: a mask to color in}
  render(a, opts) {
    const { w, h, matrix, lut, split = 0, screen = false, pre = '' } = opts, gl = this.gl;
    const nl = a.nr / 100, nc = a.cnr / 100, fullW = opts.full[0], sc = Math.max(1, w / fullW), rel = Math.min(1, w / fullW);
    const key = [w, h, matrix.join(), nl, nc].join('|'); let geo = this.rt[pre + 'geo'], out = geo;
    if (pre || key !== this.geoKey || !geo) {
      geo = this.target(pre + 'geo', w, h);
      if (opts.fine && w < fullW * .98) { // full size first, then down with the finer filter
        const k = Math.min(1, w * 10 / fullW), W = Math.min(this.maxTex, Math.round(fullW * k)), H = Math.min(this.maxTex, Math.round(opts.full[1] * k)), a = this.target(pre + 'fa', W, H); this.draw(this.P.geo, a, { src: this.srcTex, m: matrix, size: [this.sw, this.sh], up: k === 1 ? 1 : 0 });
        const b = this.target(pre + 'fb', w, H, true); this.draw(this.P.fit, b, { src: a.t, dir: [1, 0], n: W / w }); this.draw(this.P.fit, geo, { src: b.t, dir: [0, 1], n: H / h });
      } else this.draw(this.P.geo, geo, { src: this.srcTex, m: matrix, size: [this.sw, this.sh], up: w > fullW * .98 ? 1 : 0 });
      out = geo;
      if (nl || nc) { out = this.target(pre + 'nr', w, h); this.draw(this.P.nr, out, { src: geo.t, px: [1 / w, 1 / h], nl, nc, stepPx: Math.max(sc, 1) * (rel < .5 ? .7 : 1) }); }
      if (!pre) { this.geoKey = key; this.geoOut = out; this.maskKey = null; }
    } else out = this.geoOut;
    const size = { px: [1 / w, 1 / h], local: 1, aspect: w / h, noisy: (this.noise || 0) / 255 * rel * (1 - nl * .8), sharpR: Math.max(1, sc * 1.1), texR: Math.max(1.5, Math.max(w, h) / 420), seed: 7 };
    // Masked edits come first, one after another, so that the whole-photo edits, looks and LUTs sit evenly on top.
    // Off screen they swap between two pictures that are needed anyway, which keeps memory low for large exports.
    const clean = out, masks = opts.masks || [], mkey = masks.map(m => m.key).join('~'), other = () => out === this.rt[pre + 'out'] ? this.rt[pre + 'geo'] : this.target(pre + 'out', w, h);
    if (pre || mkey !== this.maskKey) {
      masks.forEach((m, i) => {
        const mk = this.mask(m), b = this.soft(out, w, h, pre), to = pre ? other() : this.target(i % 2 ? 'lb' : 'la', w, h, true), u = this.uniforms(m.adj, null);
        Object.assign(u, size, { src: out.t, orig: out.t, blur: b.t, split: 0, curve: this.flat, mk, mkM: matrix, mkMode: 1, mkAmt: m.amt / 100, dith: pre || !this.half ? 1 : 0, seed: 7 + i }); this.draw(this.P.dev, to, u); out = to;
      });
      this.soft(out, w, h, pre); if (!pre) { this.maskKey = mkey; this.maskOut = out; if (masks.length < 2) this.drop('lb'); if (!masks.length) this.drop('la'); }
    } else out = this.maskOut;
    const shown = opts.show ? this.mask(opts.show) : null, u = this.uniforms(a, lut), to = opts.out || (screen ? this.space : 'srgb');
    if (to !== this.space) { const m = between(SPACE[this.space].m, SPACE[to].m); u.cm = [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => m[i]); u.cg = to === 'adobe' ? 2 : 1; }
    Object.assign(u, size, { src: out.t, orig: split ? clean.t : out.t, blur: this.rt[pre + 'b2'].t, split }); if (shown) Object.assign(u, { mk: shown, mkM: matrix, mkMode: 2 });
    if (screen) { this.draw(this.P.dev, null, u, w, h); return null; }
    const t = other(); this.draw(this.P.dev, t, u); return t;
  }
  uniforms(a, lut) {
    const T = a.temp / 100, t = a.tint / 100, g = [Math.exp(.42 * T + .08 * t), Math.exp(-.22 * t), Math.exp(-.5 * T + .08 * t)], y = .2126 * g[0] + .7152 * g[1] + .0722 * g[2];
    const mix8 = new Float32Array(24); a.mix.forEach((m, i) => m.forEach((v, j) => mix8[i * 3 + j] = v / 100));
    const gr = new Float32Array(9);
    a.grade.forEach(([hue, sat, lum], i) => { const f = n => { const k = (n + hue / 60) % 6; return Math.max(0, Math.min(1, k, 4 - k)); }, c = [f(5), f(3), f(1)].map(v => 1 - v), m = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; for (let j = 0; j < 3; j++) gr[i * 3 + j] = (c[j] - m) * sat / 100 * .38 + lum / 100 * .22; });
    const p = k => a[k] / 100;
    return { curve: this.curveTex, lut: this.lut(lut), lutN: lut ? lut.n : 2, lutAmt: lut ? a.lutAmt / 100 : 0, lutMin: lut?.min || [0, 0, 0], lutMax: lut?.max || [1, 1, 1], wb: g.map(v => v / y),
      exposure: a.exposure, contrast: p('contrast'), highlights: p('highlights'), shadows: p('shadows'), whites: p('whites'), blacks: p('blacks'), vibrance: p('vibrance'), saturation: p('saturation'),
      texAmt: p('texture'), clarity: p('clarity'), dehaze: p('dehaze'), vignette: p('vignette'), grain: p('grain'), sharpen: p('sharpen'), bw: a.bw ? 1 : 0, mix8, gr, grBal: a.gradeBal / 100, cm: [1, 0, 0, 0, 1, 0, 0, 0, 1], cg: 0, mk: this.flat, orig: this.flat, mkM: [1, 0, 0, 0, 1, 0, 0, 0, 1], mkMode: 0, mkAmt: 1, dith: 0 };
  }
  read(t) { const gl = this.gl, d = new Uint8ClampedArray(t.w * t.h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, d); return d; }
  // Bakes the colour part of an edit into a cube of n^3 colours
  bake(a, lut, n = 33) {
    const c = document.createElement('canvas'); c.width = n * n; c.height = n; const id = new ImageData(n * n, n); let k = 0;
    for (let g = 0; g < n; g++) for (let b = 0; b < n; b++) for (let r = 0; r < n; r++) { id.data[k++] = r * 255 / (n - 1); id.data[k++] = g * 255 / (n - 1); id.data[k++] = b * 255 / (n - 1); id.data[k++] = 255; }
    const gl = this.gl, t = this.tex(); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, id);
    const u = this.uniforms({ ...a, dehaze: 0, vignette: 0, grain: 0 }, lut), o = this.target('bake', n * n, n);
    Object.assign(u, { src: t, blur: t, px: [1, 1], local: 0, split: 0, aspect: 1, sharpR: 1, texR: 1, seed: 0 }); this.draw(this.P.dev, o, u);
    const d = this.read(o), out = new Float32Array(n * n * n * 3); gl.deleteTexture(t);
    for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const q = (g * n * n + b * n + r) * 4; out[i++] = d[q] / 255; out[i++] = d[q + 1] / 255; out[i++] = d[q + 2] / 255; }
    return { n, data: out };
  }
}
