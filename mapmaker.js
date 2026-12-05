/* Map maker (DM only): turn a flat-colour Paint sketch into a textured, gridded battle map, then save it to a
   campaign's battle maps (with its grid already lined up) or to the Atlas.
   Ported from the standalone Sketch to Battlemap tool. The rendering below is that tool's code, unchanged apart
   from its element ids (mm-…) and storage keys, so the same sketch, settings and variation give the same map.
   Everything is drawn in the browser; only the finished picture is ever sent, and only when you save it.
   How it works, in short: each colour in the sketch is matched to a material (the dropdowns), natural edges are
   wobbled with noise while walls, floors and roads keep their exact shapes, then every pixel is painted from the
   material's procedural texture, with shores, wall shadows, lava glow, trees, bushes and boulders added on top. */
window.HandbookMapMaker = (H = {}) => {
  const Notes = H.Notes;
  const sb = () => Notes && Notes.client && Notes.client();
  const friendly = e => (Notes && Notes.friendly ? Notes.friendly(e) : String((e && e.message) || e));
  const admin = () => !!(H.isAdmin && H.isAdmin());
  const MAX_SIDE = 2400;              // the longest side a map on the site may have (battle maps and the Atlas alike)
  const MAX_BYTES = 8 * 1024 * 1024;  // the storage buckets' limit

  // the page is built once and kept, so a map in progress survives switching tabs
  const root = document.createElement('div');
  root.className = 'mm-page';
  root.innerHTML = `
  <h1 class="tb-title">Map maker</h1>
  <p class="d-note">Paint flat colours in MS Paint, then paste (Ctrl+V), drop or choose the sketch here. Each colour becomes a material; you get a textured map with the grid already lined up, ready to save as a battle map.</p>
  <div class="mm-wrap">
    <section class="mm-stage">
      <div class="mm-view" id="mm-view"><canvas id="mm-out" width="10" height="10"></canvas><span class="mm-hint">Drop an image, paste with Ctrl+V, or choose a file</span><div id="mm-prog" class="mm-prog"><span id="mm-plabel">Rendering…</span><b><i id="mm-pbar"></i></b></div></div>
      <div class="mm-bar">
        <button class="btn primary" id="mm-save" type="button">Download</button>
        <select id="mm-fmt" class="select" aria-label="File format"><option value="png">PNG</option><option value="jpg">JPG</option><option value="webp">WebP</option></select>
        <button class="btn" id="mm-copy" type="button">Copy image</button>
        <button class="btn" id="mm-zoom" type="button">Actual size</button>
        <span id="mm-msg" class="mm-msg" role="status"></span>
        <span class="mm-info" id="mm-info"></span>
      </div>
      <section class="lab-card mm-keep">
        <h2 class="section-head">Save it to the site</h2>
        <div class="mm-f2">
          <label class="mm-lab">Name<input type="text" id="mm-name" maxlength="120" placeholder="e.g. The mill at dusk"></label>
          <label class="mm-lab">Campaign<select id="mm-camp" class="select"><option value="">Opening your campaigns…</option></select></label>
        </div>
        <div class="mm-row">
          <button class="btn primary" id="mm-tobattle" type="button">Save as a battle map</button>
          <button class="btn" id="mm-toatlas" type="button">Add to the Atlas</button>
        </div>
        <p class="bs-fine" id="mm-savenote">The battle map gets its grid lined up already, without grid lines painted in (the battle map draws its own), and your Wall colour comes along as walls for party sight (Walls &amp; light on the battle map). The Atlas copy starts hidden from players; reveal it from the Atlas when you're ready.</p>
        <p class="notes-msg" id="mm-savemsg" role="status" hidden></p>
      </section>
    </section>
    <aside class="mm-panel">
      <section class="lab-card">
        <h2 class="section-head">Sketch</h2>
        <div class="mm-row">
          <label class="btn primary mm-file">Choose image<input type="file" id="mm-file" accept="image/*"></label>
          <button class="btn" id="mm-watch" type="button" hidden>Open &amp; watch file</button>
          <button class="btn" id="mm-example" type="button">Example</button>
        </div>
        <canvas id="mm-thumb" class="mm-thumb" width="10" height="10"></canvas>
        <p class="bs-fine" id="mm-watchnote">Tip: in Paint press Ctrl+A, Ctrl+C, then click here and press Ctrl+V.</p>
      </section>
      <section class="lab-card">
        <h2 class="section-head">Colours in your sketch</h2>
        <div id="mm-colors"></div>
        <p class="bs-fine">Each colour you used, with the share of the map it covers. Change a dropdown and the map redraws; your choices are remembered per colour on this device.</p>
      </section>
      <section class="lab-card">
        <h2 class="section-head">Scale and grid</h2>
        <div class="mm-f"><label for="mm-across">Grid squares across</label><input type="number" id="mm-across" min="1" max="400" value="30"></div>
        <div class="mm-f"><label for="mm-pps">Pixels per square</label><input type="number" id="mm-pps" min="20" max="300" value="70"></div>
        <label class="toggle"><input type="checkbox" id="mm-grid" checked> Draw the grid (for downloads)</label>
        <div class="mm-f"><label for="mm-gop">Grid strength</label><input type="range" id="mm-gop" min="5" max="100" value="35"></div>
        <div class="mm-f"><label for="mm-gcol">Grid colour</label><select id="mm-gcol" class="select"><option value="0,0,0">Dark</option><option value="255,255,255">Light</option></select></div>
        <p class="bs-fine" id="mm-sizeinfo"></p>
      </section>
      <section class="lab-card">
        <h2 class="section-head">Look</h2>
        <div class="mm-f"><label for="mm-wob">Natural edge wobble</label><input type="range" id="mm-wob" min="0" max="100" value="60"></div>
        <div class="mm-f"><label for="mm-dens">Tree density</label><input type="range" id="mm-dens" min="50" max="160" value="100"></div>
        <div class="mm-f"><label for="mm-seed">Variation</label><div class="mm-row mm-nowrap"><input type="number" id="mm-seed" value="7"><button class="btn" id="mm-reroll" type="button" aria-label="New random variation">New</button></div></div>
        <label class="toggle"><input type="checkbox" id="mm-shadows" checked> Wall and tree shadows</label>
        <label class="toggle"><input type="checkbox" id="mm-clean" checked> Clean up anti-aliased edges and specks</label>
      </section>
      <section class="lab-card">
        <details open><summary class="mm-sum">Default colour key</summary>
        <div class="mm-key" id="mm-key"></div>
        <p class="bs-fine">These are the MS Paint palette colours (plus a few pure ones). Any other colour snaps to the nearest. Draw walls at least a few pixels thick; buildings, roads and floors keep your exact shapes, while grass, water and other natural edges get wobbled.</p></details>
      </section>
    </aside>
  </div>`;
  const $ = id => root.querySelector('#mm-' + id);
  // paste, drop and file watching only act while the DM has this page open
  const live = () => root.isConnected && admin();

  /* ================= the standalone tool, unchanged ================= */
const MATS=['Grass','Meadow','Forest','Bushes','Water','Deep water','Dirt path','Sand','Cobblestone','Stone floor','Wooden floor','Wall','Rocky ground','Snow','Lava','Pit / chasm'];
const GR=0,ME=1,FO=2,BU=3,WA=4,DE=5,DI=6,SA=7,CO=8,FL=9,PL=10,WL=11,RO=12,SN=13,LA=14,PI=15;
const HARD=new Uint8Array(16);[CO,FL,PL,WL].forEach(m=>HARD[m]=1);
const PAL=[[34,177,76,GR,'Green'],[0,255,0,GR],[181,230,29,ME,'Lime'],[0,100,0,FO,'Dark green'],[0,128,0,FO],[128,128,0,BU,'Olive'],[0,162,232,WA,'Turquoise'],[0,0,255,WA],[153,217,234,WA,'Light turquoise'],[63,72,204,DE,'Indigo'],[0,0,128,DE],[185,122,87,DI,'Brown'],[128,64,0,DI],[239,228,176,SA,'Light yellow'],[255,242,0,SA,'Yellow'],[127,127,127,CO,'Gray'],[195,195,195,FL,'Light gray'],[255,127,39,PL,'Orange'],[0,0,0,WL,'Black'],[112,146,190,RO,'Blue-gray'],[255,255,255,SN,'White'],[237,28,36,LA,'Red'],[163,73,164,PI,'Purple']];
const FLOWERS=[[246,246,236],[250,214,70],[228,122,172],[168,128,226]];
const store={get(k,d){try{const v=localStorage.getItem('hb-mapmaker.'+k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem('hb-mapmaker.'+k,JSON.stringify(v))}catch(e){}}};
let overrides=store.get('ov',{});
const hex=(r,g,b)=>'#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
const clamp01=t=>t<0?0:t>1?1:t;
const sm=(a,b,x)=>{const t=clamp01((x-a)/(b-a));return t*t*(3-2*t)};
let msgT=0;function msg(t){const m=$('msg');m.textContent=t;clearTimeout(msgT);msgT=setTimeout(()=>m.textContent='',5000)}

/* ---------- noise ---------- */
function rng(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function h2(x,y,s){let h=(Math.imul(x|0,374761393)+Math.imul(y|0,668265263)+Math.imul(s|0,1442695041))|0;h=Math.imul(h^(h>>>13),1274126177);h^=h>>>16;return(h>>>0)/4294967296}
function gr(h,x,y){switch(h&7){case 0:return x+y;case 1:return -x+y;case 2:return x-y;case 3:return -x-y;case 4:return x;case 5:return -x;case 6:return y;default:return -y}}
function Noise(seed){const r=rng(seed),p=new Uint8Array(256);for(let i=0;i<256;i++)p[i]=i;for(let i=255;i>0;i--){const j=Math.floor(r()*(i+1)),t=p[i];p[i]=p[j];p[j]=t}this.p=new Uint8Array(512);for(let i=0;i<512;i++)this.p[i]=p[i&255]}
Noise.prototype.n=function(x,y){const p=this.p;let X=Math.floor(x),Y=Math.floor(y);x-=X;y-=Y;X&=255;Y&=255;const u=x*x*x*(x*(x*6-15)+10),v=y*y*y*(y*(y*6-15)+10);const a=p[X]+Y,b=p[X+1]+Y;const g00=gr(p[a],x,y),g10=gr(p[b],x-1,y),g01=gr(p[a+1],x,y-1),g11=gr(p[b+1],x-1,y-1);const x1=g00+u*(g10-g00),x2=g01+u*(g11-g01);return x1+v*(x2-x1)};
Noise.prototype.f=function(x,y,o){let s=0,a=1,t=0;for(let i=0;i<o;i++){s+=a*this.n(x,y);t+=a;x=x*2.03+17.1;y=y*2.03+9.7;a*=.5}return s/t};
let F1=0,F2=0,FID=0,FX=0,FY=0;
function worley(x,y,s,jit){const xi=Math.floor(x),yi=Math.floor(y);let f1=9,f2=9;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const cx=xi+i,cy=yi+j;const px=cx+.5+(h2(cx,cy,s)-.5)*jit,py=cy+.5+(h2(cx,cy,s+7)-.5)*jit;const dx=px-x,dy=py-y,d=Math.sqrt(dx*dx+dy*dy);if(d<f1){f2=f1;f1=d;FID=h2(cx,cy,s+13);FX=dx;FY=dy}else if(d<f2)f2=d}F1=f1;F2=f2}

/* chamfer distance (units of 1/5 px) to nearest seed pixel */
function dist(W,H,seed){const d=new Uint16Array(W*H);for(let i=0;i<d.length;i++)d[i]=seed[i]?0:65535;
for(let y=0;y<H;y++){const o=y*W;for(let x=0;x<W;x++){const i=o+x;let v=d[i];if(!v)continue;let t;if(x>0){t=d[i-1]+5;if(t<v)v=t}if(y>0){t=d[i-W]+5;if(t<v)v=t;if(x>0){t=d[i-W-1]+7;if(t<v)v=t}if(x<W-1){t=d[i-W+1]+7;if(t<v)v=t}}d[i]=v}}
for(let y=H-1;y>=0;y--){const o=y*W;for(let x=W-1;x>=0;x--){const i=o+x;let v=d[i];if(!v)continue;let t;if(x<W-1){t=d[i+1]+5;if(t<v)v=t}if(y<H-1){t=d[i+W]+5;if(t<v)v=t;if(x<W-1){t=d[i+W+1]+7;if(t<v)v=t}if(x>0){t=d[i+W-1]+7;if(t<v)v=t}}d[i]=v}}
return d}

/* ---------- sketch loading ---------- */
let sk=null,colors=[];
const thumb=$('thumb');
async function loadBlob(blob,keep){try{const bm=await createImageBitmap(blob);loadImg(bm,keep)}catch(e){msg('Could not read that image.')}}
function loadImg(img,keep){const w=img.width,h=img.height;if(w*h>9e6){msg('That sketch is very large — scale it below about 3000×3000.');return}
const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0);
const same=sk&&sk.w===w&&sk.h===h;sk={w,h,data:x.getImageData(0,0,w,h).data};
thumb.width=w;thumb.height=h;thumb.getContext('2d').drawImage(c,0,0);
if(!(keep&&same))$('across').value=w<=96?w:Math.max(4,Math.round(30*Math.min(1,w/h)));
analyse()}
function analyse(){const d=sk.data,n=sk.w*sk.h,cnt=new Map();
for(let i=0;i<n;i++){const j=i*4;const k=d[j+3]<128?0xffffff:(d[j]<<16)|(d[j+1]<<8)|d[j+2];cnt.set(k,(cnt.get(k)||0)+1)}
const arr=[...cnt].sort((a,b)=>b[1]-a[1]),main=[],thr=n*.002;
for(const[k,c]of arr){const r=k>>16,g=k>>8&255,b=k&255;let bd=1e9;for(const m of main){const e=(m.r-r)**2+(m.g-g)**2+(m.b-b)**2;if(e<bd)bd=e}
if(bd<38*38)continue;if(c>=thr&&main.length<24)main.push({r,g,b})}
if(!main.length){const k=arr[0][0];main.push({r:k>>16,g:k>>8&255,b:k&255})}
const lut=new Map();for(const[k]of arr){const r=k>>16,g=k>>8&255,b=k&255;let bi=0,bd=1e9;main.forEach((m,i)=>{const e=(m.r-r)**2+(m.g-g)**2+(m.b-b)**2;if(e<bd){bd=e;bi=i}});lut.set(k,bi|(bd<24*24?256:0))}
sk.idx=new Uint8Array(n);sk.cert=new Uint8Array(n);const counts=new Array(main.length).fill(0);
for(let i=0;i<n;i++){const j=i*4;const k=d[j+3]<128?0xffffff:(d[j]<<16)|(d[j+1]<<8)|d[j+2];const v=lut.get(k);sk.idx[i]=v&255;sk.cert[i]=v>>8;counts[v&255]++}
colors=main.map((m,i)=>{const hx=hex(m.r,m.g,m.b);let mat=overrides[hx];if(mat==null){let bd=1e9;for(const p of PAL){const e=(p[0]-m.r)**2+(p[1]-m.g)**2+(p[2]-m.b)**2;if(e<bd){bd=e;mat=p[3]}}}return{...m,hex:hx,count:counts[i],mat}}).sort((a,b)=>b.count-a.count);
const order=main.map(m=>colors.findIndex(c=>c.r===m.r&&c.g===m.g&&c.b===m.b));for(let i=0;i<n;i++)sk.idx[i]=order[sk.idx[i]];
buildColors();schedule(0)}
function buildColors(){const n=sk.w*sk.h,opts=MATS.map((m,i)=>`<option value="${i}">${m}</option>`).join('');
$('colors').innerHTML=colors.map((c,i)=>`<div class="crow"><span class="sw" style="background:${c.hex}"></span><span class="ch">${c.hex}<small>${(c.count/n*100).toFixed(c.count/n<.01?1:0)}% of sketch</small></span><select data-i="${i}" aria-label="Material for ${c.hex}">${opts}</select></div>`).join('');
$('colors').querySelectorAll('select').forEach(s=>{const c=colors[+s.dataset.i];s.value=c.mat;s.onchange=()=>{c.mat=+s.value;overrides[c.hex]=c.mat;store.set('ov',overrides);schedule(0)}})}

/* ---------- label map at sketch resolution ---------- */
function labels(spps){const w=sk.w,h=sk.h,n=w*h,L=new Uint8Array(n);for(let i=0;i<n;i++)L[i]=colors[sk.idx[i]].mat;
if(!$('clean').checked)return L;
const C=sk.cert,L2=L.slice(),c=new Int32Array(16);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(C[i])continue;let best=-1,bc=0;
for(let r=1;r<=3&&bc===0;r++){c.fill(0);for(let dy=-r;dy<=r;dy++){const yy=y+dy;if(yy<0||yy>=h)continue;for(let dx=-r;dx<=r;dx++){const xx=x+dx;if(xx<0||xx>=w)continue;const k=yy*w+xx;if(!C[k])continue;const v=++c[L[k]];if(v>bc){bc=v;best=L[k]}}}}
if(bc)L2[i]=best}
if(spps<3)return L2;
const L3=L2.slice();
for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x,m=L2[i];let same=false;c.fill(0);let best=m,bc=0;
for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const k=L2[i+dy*w+dx];if(k===m){same=true;break}const v=++c[k];if(v>bc){bc=v;best=k}}
if(!same)L3[i]=best}
return L3}

/* ---------- render ---------- */
let gen=0,timer=0,base=null,last=0,lastDims=null,lastWalls=null;
function schedule(ms){clearTimeout(timer);timer=setTimeout(render,ms)}
function prog(p,t){$('prog').classList.add('on');$('pbar').style.width=(p*100).toFixed(1)+'%';if(t)$('plabel').textContent=t}
async function tick(my,p,t){const now=performance.now();if(now-last<45)return my!==gen;last=now;prog(p,t);await new Promise(r=>setTimeout(r,0));return my!==gen}
function dims(){const across=Math.max(1,+$('across').value||30),P=Math.max(20,Math.min(300,+$('pps').value||70));const spps=sk.w/across,sc=P/spps;return{across,P,spps,sc,W:Math.round(sk.w*sc),H:Math.round(sk.h*sc)}}
function sizeInfo(){if(!sk)return;saveState();const{across,W,H,P}=dims();$('sizeinfo').textContent=`${across} × ${Math.round(H/P*10)/10} squares — ${W} × ${H} px output${W*H>14e6?' (too large: lower pixels per square or squares across)':''}`}

async function render(){if(!sk)return;const my=++gen,t0=performance.now();
const{P,spps,sc,W,H}=dims();sizeInfo();
if(W*H>14e6){msg('Output too large — lower pixels per square or squares across.');return}
store.set('set',{pps:P,grid:$('grid').checked,gop:$('gop').value,gcol:$('gcol').value,wob:$('wob').value,dens:$('dens').value,shadows:$('shadows').checked,clean:$('clean').checked});
prog(0,'Reading sketch');await new Promise(r=>setTimeout(r,0));if(my!==gen)return;
const sw=sk.w,sh=sk.h,L=labels(spps);
const seed=(+$('seed').value|0),N1=new Noise(seed),N2=new Noise(seed+101),N3=new Noise(seed+202);
// sketch-level boundary distance, to skip warping far from edges
const sb=new Uint8Array(sw*sh);for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){const i=y*sw+x,m=L[i];if(x<sw-1&&L[i+1]!==m){sb[i]=1;sb[i+1]=1}if(y<sh-1&&L[i+sw]!==m){sb[i]=1;sb[i+sw]=1}}
const dSk=dist(sw,sh,sb);
const A=(+$('wob').value/100)*.45*P,reach=(A*1.3)/sc+1.5;
const out=new Uint8Array(W*H);
for(let y=0;y<H;y++){const sy=Math.min(sh-1,(y/sc)|0),o=y*W;
 for(let x=0;x<W;x++){const sx=Math.min(sw-1,(x/sc)|0),si=sy*sw+sx,b=L[si];
  if(HARD[b]||A===0||dSk[si]/5>reach){out[o+x]=b;continue}
  const u=x/P,v=y/P;
  const wx=(N1.n(u*.7+3.1,v*.7)*.7+N1.n(u*1.9,v*1.9+7.7)*.3)*A+N2.n(u*6,v*6)*A*.22;
  const wy=(N2.n(u*.7,v*.7+5.3)*.7+N2.n(u*1.9+2.2,v*1.9)*.3)*A+N3.n(u*6+9,v*6)*A*.22;
  const fx=(x+wx)/sc-.5,fy=(y+wy)/sc-.5;let x0=Math.floor(fx),y0=Math.floor(fy);const ax=fx-x0,ay=fy-y0;
  const x1=x0+1>=sw?sw-1:x0+1<0?0:x0+1,y1=y0+1>=sh?sh-1:y0+1<0?0:y0+1;x0=x0<0?0:x0>=sw?sw-1:x0;y0=y0<0?0:y0>=sh?sh-1:y0;
  const l0=L[y0*sw+x0],l1=L[y0*sw+x1],l2=L[y1*sw+x0],l3=L[y1*sw+x1],w0=(1-ax)*(1-ay),w1=ax*(1-ay),w2=(1-ax)*ay,w3=ax*ay;
  let lab=l0,bw=-1;for(const c of [l0,l1,l2,l3]){const s=(l0===c?w0:0)+(l1===c?w1:0)+(l2===c?w2:0)+(l3===c?w3:0);if(s>bw){bw=s;lab=c}}
  if(HARD[lab])lab=b;out[o+x]=lab}
 if(await tick(my,y/H*.2,'Shaping terrain'))return}
// distance fields at output resolution
prog(.2,'Measuring shores and walls');await new Promise(r=>setTimeout(r,0));if(my!==gen)return;
const has=new Uint8Array(16);for(let i=0;i<out.length;i+=7)has[out[i]]=1;
const grp=m=>m===DE?WA:m;const seedA=new Uint8Array(W*H);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x,m=grp(out[i]);if(x<W-1&&grp(out[i+1])!==m){seedA[i]=1;seedA[i+1]=1}if(y<H-1&&grp(out[i+W])!==m){seedA[i]=1;seedA[i+W]=1}}
const dEdge=dist(W,H,seedA);
const mk=f=>{for(let i=0;i<out.length;i++)seedA[i]=f(out[i])?1:0;return dist(W,H,seedA)};
const dDeO=has[DE]&&has[WA]?mk(m=>m===DE):null,dDeI=has[DE]?mk(m=>m!==DE):null;
const hasLiq=has[WA]||has[DE],dLiq=hasLiq?mk(m=>m===WA||m===DE):null,dWall=has[WL]?mk(m=>m===WL):null,dLava=has[LA]?mk(m=>m===LA):null;
if(await tick(my,.3,'Painting textures'))return;
const shadows=$('shadows').checked,img=new ImageData(W,H),D=img.data,Ls=.32*P,step=Math.max(1,Ls/14);
for(let y=0;y<H;y++){const o=y*W;
 for(let x=0;x<W;x++){const i=o+x,m=out[i],u=x/P,v=y/P;let r,g,b,t,n;
  switch(m){
  case GR:case BU:case ME:{
   t=clamp01(.5+N1.f(u*.35,v*.35,3)*1.4);
   if(m===ME){r=104+36*t;g=140+28*t;b=56+16*t}else{r=62+46*t;g=96+44*t;b=40+16*t}
   n=N2.n(u*3.2,v*3.2)*14+N3.n(u*16,v*16)*12;r+=n*.6;g+=n;b+=n*.4;
   const tu=N3.n(u*7+40,v*7);if(tu>.3){const k=1-(tu-.3)*.7;r*=k;g*=k;b*=k}
   if(m===ME){const cs=.14,gx=Math.floor(u/cs),gy=Math.floor(v/cs),hh=h2(gx,gy,seed+5);
    if(hh<.18){const fx=(gx+.2+.6*h2(gx,gy,seed+6))*cs,fy=(gy+.2+.6*h2(gx,gy,seed+8))*cs,dd=Math.hypot(u-fx,v-fy);
     if(dd<.03){if(dd<.011){r=240;g=196;b=60}else{const c=FLOWERS[Math.floor(hh/.18*4)];r=c[0];g=c[1];b=c[2]}}}}
   break}
  case FO:{t=clamp01(.5+N1.f(u*.8,v*.8,3)*1.5);r=46+38*t;g=68-2*t;b=34+6*t;n=N3.n(u*14,v*14)*14;r+=n;g+=n;b+=n*.6;break}
  case WA:case DE:{const de=dEdge[i]/5/P;
   if(m===DE)t=Math.min(.8+.2*sm(0,.45,dDeI[i]/5/P),.4+sm(0,.5,de));else{t=.6*sm(0,1.3,de);if(dDeO)t=Math.max(t,.8*(1-sm(0,.45,dDeO[i]/5/P))*sm(0,.25,de))}t=clamp01(t+N1.f(u*.5,v*.5,2)*.25);
   if(t<.5){const k=t*2;r=88-42*k;g=162-50*k;b=166-20*k}else{const k=(t-.5)*2;r=46-28*k;g=112-60*k;b=146-54*k}
   const rp=1-Math.abs(N2.n(u*2.2+N3.n(u*.7,v*.7)*1.5,v*3.5));const rr=rp**10*28*(1-t*.5);r+=rr;g+=rr;b+=rr;
   const fw=.07+.05*N3.n(u*3,v*3);
   if(de<fw){const k=(1-de/fw)*.85;r+=(228-r)*k;g+=(236-g)*k;b+=(236-b)*k}
   else if(m===WA){const band=Math.abs(de-.2-.05*N2.n(u*2,v*2));if(band<.025&&N3.n(u*8,v*8)>0){const k=(1-band/.025)*.35;r+=(228-r)*k;g+=(236-g)*k;b+=(236-b)*k}}
   break}
  case DI:{t=clamp01(.5+N1.f(u*.6,v*.6,3)*1.6);r=128-30*t;g=98-26*t;b=66-18*t;n=N3.n(u*22,v*22)*10+(h2(x,y,seed)-.5)*10;r+=n;g+=n;b+=n*.8;
   worley(u*6,v*6,seed+50,.9);if(FID<.35&&F1<.14){const l=(FX+FY)*90,tone=FID*60-10;r=150+tone+l;g=140+tone+l;b=122+tone+l;if(F1>.11){r*=.78;g*=.78;b*=.78}}break}
  case SA:{t=.5+N1.f(u*.5,v*.5,3)*1.2;r=222-20*t;g=198-20*t;b=148-18*t;const rip=Math.sin((u*1.3+v*.6)*14+N2.f(u*.6,v*.6,2)*8)*5,gn=(h2(x,y,seed+3)-.5)*14;r+=rip+gn;g+=rip+gn;b+=rip*.8+gn;break}
  case CO:{worley(u*4.2,v*4.2,seed+60,.8);const e=F2-F1;
   if(e<.07){n=N3.n(u*20,v*20)*10;r=74+n;g=69+n;b=60+n}
   else{const tone=(FID-.5)*38,l=(FX+FY)*36,k=.72+.28*sm(.07,.2,e);n=N3.n(u*25,v*25)*8;r=(134+tone+l+n)*k;g=(129+tone+l+n)*k;b=(119+tone*.9+l+n)*k;
    if(FID>.85){r+=8;g+=2;b-=4}}break}
  case FL:{const ts=.5,row=Math.floor(v/ts),off=(row&1)*.25,uu=(u+off)/ts,col=Math.floor(uu),fx=uu-col,fy=v/ts-row;
   const ed=Math.min(fx,1-fx,fy,1-fy)*ts,gw=.02;
   if(ed<gw){n=N3.n(u*20,v*20)*8;r=82+n;g=78+n;b=72+n}
   else{const tone=(h2(col,row,seed+70)-.5)*28,s=N1.f(u*1.5,v*1.5,3)*30;n=N3.n(u*30,v*30)*6;r=150+tone+s+n;g=145+tone+s+n;b=136+tone+s*.9+n;
    if(ed<gw+.035){const k=1-(ed-gw)/.035,lit=(Math.min(fx,fy)*ts===ed)?14:-16;r+=lit*k;g+=lit*k;b+=lit*k}
    if(Math.abs(N2.n(u*3,v*3))<.012&&h2(col,row,seed+71)<.35){r*=.62;g*=.62;b*=.62}}break}
  case PL:{const pw=.2,row=Math.floor(v/pw),fy=v/pw-row,Lp=1.6,off=h2(row,0,seed+80)*Lp,uu=(u+off)/Lp,seg=Math.floor(uu),fx=uu-seg,id=h2(row,seg,seed+81);
   const tone=(id-.5)*30;r=146+tone;g=100+tone*.8;b=60+tone*.5;
   const gn=Math.sin((fy*5+N2.n(u*1.2+id*20,fy*2+row)*2.2)*6.283)*7+N3.n(u*3,v*40)*5;r+=gn;g+=gn*.8;b+=gn*.5;
   if(fy<.07||fy>.96||fx*Lp<.012){r=58;g=38;b=24}
   else if(fy<.16){r*=1.06;g*=1.06;b*=1.06}
   else if(fy>.86){r*=.9;g*=.9;b*=.9}break}
  case WL:{const de=dEdge[i]/5;n=N1.f(u*2,v*2,3)*22+N3.n(u*18,v*18)*8;r=92+n;g=89+n;b=84+n;
   const bw=.33,row=Math.floor(v/bw),uu=u/bw+(row&1)*.5;if(uu-Math.floor(uu)<.05||v/bw-row<.05){r*=.84;g*=.84;b*=.84}
   const bev=.07*P;if(de<bev){const k=1-de/bev;r+=26*k;g+=26*k;b+=24*k}
   if(de<Math.max(1.2,P*.018)){r=34;g=32;b=30}break}
  case RO:{t=.5+N1.f(u*.6,v*.6,4)*1.4;r=124-26*t;g=118-24*t;b=106-20*t;const c1=Math.abs(N2.f(u*1.8,v*1.8,2));if(c1<.02){const k=.62+c1/.02*.38;r*=k;g*=k;b*=k}
   n=(h2(x,y,seed+4)-.5)*16+N3.n(u*12,v*12)*10;r+=n;g+=n;b+=n;break}
  case SN:{t=clamp01(.5+N1.f(u*.5,v*.5,4)*1.6);r=244-36*t;g=246-28*t;b=250-14*t;n=N3.n(u*10,v*10)*6;r+=n;g+=n;b+=n;if(h2(x,y,seed+9)>.9985){r+=20;g+=20;b+=20}break}
  case LA:{worley(u*2.4+N1.n(u,v)*.4,v*2.4+N2.n(u,v)*.4,seed+90,.9);const e=F2-F1;let cr=sm(.06,.16,e);
   const de=dEdge[i]/5/P;cr=Math.max(cr,1-sm(0,.18,de+N3.n(u*4,v*4)*.08));
   const mr=255,mg=236-140*sm(0,.07,e),mb=140-120*sm(0,.05,e);n=N3.n(u*12,v*12)*12;
   const kr=58+n,kg=28+n*.6,kb=22+n*.5;r=mr*(1-cr)+kr*cr;g=mg*(1-cr)+kg*cr;b=mb*(1-cr)+kb*cr;break}
  default:{const de=dEdge[i]/5/P;t=sm(0,.7,de+N1.n(u*2,v*2)*.15);n=N3.n(u*10,v*10)*12+N2.f(u*1.5,v*1.5,2)*20;r=(92+n)*(1-t)+8*t;g=(84+n)*(1-t)+7*t;b=(76+n)*(1-t)+9*t}
  }
  if(hasLiq&&m!==WA&&m!==DE&&m!==WL){const dl=dLiq[i]/5/P;if(dl<.18){const k=1-.28*(1-dl/.18);r*=k;g*=k;b*=k*1.03}}
  if(dLava&&m!==LA){const dl=dLava[i]/5/P;if(dl<.6){const k=(1-dl/.6)**2;r+=110*k;g+=40*k;b+=5*k}}
  if(dWall&&m!==WL&&shadows){const dw=dWall[i]/5;if(dw<Ls){let s=0;for(let d=step;d<=Ls;d+=step){const xx=Math.round(x-d*.6),yy=Math.round(y-d*.8);if(xx<0||yy<0)break;if(out[yy*W+xx]===WL){s=1-(d/Ls)*.5;break}}
   const ao=dw<.1*P?(1-dw/(.1*P))*.25:0,k=1-Math.max(s*.45,ao);r*=k;g*=k;b*=k}}
  const dz=(h2(x,y,seed+99)-.5)*4,j=i*4;D[j]=r+dz;D[j+1]=g+dz;D[j+2]=b+dz;D[j+3]=255}
 if(await tick(my,.3+y/H*.6,'Painting textures'))return}
// objects: trees, bushes, boulders
prog(.92,'Planting trees');await new Promise(r=>setTimeout(r,0));if(my!==gen)return;
const cv=document.createElement('canvas');cv.width=W;cv.height=H;const ctx=cv.getContext('2d');ctx.putImageData(img,0,0);
const R=rng(seed*7+3),dens=+$('dens').value/100;
const scatter=(mat,spacing,prob,f)=>{const sp=spacing*P,res=[];for(let gy=0;gy*sp<H+sp;gy++)for(let gx=-1;gx*sp<W+sp;gx++){const a=R(),bx=R(),by=R();if(a>prob)continue;const x=(gx+.1+bx*.8+(gy&1?.5:0))*sp,y=(gy+.1+by*.8)*sp;if(x<0||y<0||x>=W||y>=H)continue;if(out[(y|0)*W+(x|0)]!==mat)continue;res.push(f(x,y))}return res};
const mkObj=(x,y,r)=>({x,y,r,ph:R()*6.283,ph2:R()*6.283,k:5+Math.floor(R()*3),h:88+R()*40,s:30+R()*18,l:21+R()*8,sd:(R()*1e9)|0});
const trees=has[FO]?scatter(FO,.9/Math.sqrt(dens),1,(x,y)=>mkObj(x,y,(.48+.32*R())*P)):[];
const bushes=has[BU]?scatter(BU,.45/Math.sqrt(dens),1,(x,y)=>{const o=mkObj(x,y,(.2+.12*R())*P);o.s+=8;o.l+=3;return o}):[];
const rocks=has[RO]?scatter(RO,.7,.45,(x,y)=>{const o=mkObj(x,y,(.1+.24*R()**2)*P);o.k=3;return o}):[];
const all=[...trees,...bushes];
if(shadows&&(all.length||rocks.length)){const sc2=document.createElement('canvas');sc2.width=W;sc2.height=H;const sx=sc2.getContext('2d');sx.fillStyle='#000';
 for(const o of all){blob(sx,o.x+o.r*.28,o.y+o.r*.34,o.r,o.k,.09,o.ph,o.ph2);sx.fill()}
 for(const o of rocks){blob(sx,o.x+o.r*.3,o.y+o.r*.38,o.r,3,.15,o.ph,o.ph2);sx.fill()}
 ctx.save();ctx.globalAlpha=.4;try{ctx.filter=`blur(${Math.max(1,P*.035)}px)`}catch(e){}ctx.drawImage(sc2,0,0);ctx.restore()}
for(const o of rocks)drawRock(ctx,o);
all.sort((a,b)=>a.y-b.y);for(const o of all)drawTree(ctx,o);
base=cv;lastDims={W,H,P};
// which grid squares are wall, for the battle map's walls (a square is wall if over a third of it is)
{const cols=Math.round(W/P),rows=Math.round(H/P),cells=new Uint8Array(cols*rows);
 for(let gy=0;gy<rows;gy++)for(let gx=0;gx<cols;gx++){let n=0;for(let j=0;j<5;j++)for(let k=0;k<5;k++){const x=Math.min(W-1,((gx+(k+.5)/5)*P)|0),y=Math.min(H-1,((gy+(j+.5)/5)*P)|0);if(out[y*W+x]===WL)n++}cells[gy*cols+gx]=n>=9?1:0}
 lastWalls={cols,rows,cells}}
compose();
$('prog').classList.remove('on');
$('info').textContent=`${W} × ${H} px · rendered in ${((performance.now()-t0)/1000).toFixed(1)} s`;saveState()}

function blob(c,x,y,r,k,amt,ph,ph2){const n=Math.max(14,Math.min(56,Math.round(r*.9)));c.beginPath();for(let i=0;i<=n;i++){const a=i/n*6.2832,rr=r*(1+amt*Math.sin(a*k+ph)+amt*.5*Math.sin(a*(k*2+1)+ph2)),px=x+Math.cos(a)*rr,py=y+Math.sin(a)*rr;i?c.lineTo(px,py):c.moveTo(px,py)}c.closePath()}
const hsl=(h,s,l,a=1)=>`hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a})`;
function drawTree(c,o){const{x,y,r,h,s,l}=o,q=rng(o.sd);
 blob(c,x,y,r,o.k,.09,o.ph,o.ph2);c.fillStyle=hsl(h,s,l-6);c.fill();c.lineWidth=Math.max(1,r*.05);c.strokeStyle=hsl(h,s,l-14,.75);c.stroke();
 const np=6+Math.floor(q()*3),puffs=[];for(let i=0;i<np;i++){const a=o.ph+i/np*6.283+q()*.4,d=r*(.36+q()*.14),pr=r*(.44+q()*.12);puffs.push([x+Math.cos(a)*d,y+Math.sin(a)*d,pr])}
 puffs.push([x-r*.12,y-r*.14,r*.5]);puffs.sort((a,b)=>(b[0]+b[1])-(a[0]+a[1]));
 for(const[px,py,pr]of puffs){const gd=c.createRadialGradient(px-pr*.35,py-pr*.38,pr*.05,px,py,pr);gd.addColorStop(0,hsl(h,s+4,l+13));gd.addColorStop(.62,hsl(h,s,l+2));gd.addColorStop(1,hsl(h,s,l-4,0));c.fillStyle=gd;c.beginPath();c.arc(px,py,pr,0,6.2832);c.fill()}
 const nd=Math.min(70,Math.round(r*r/30));for(let i=0;i<nd;i++){const a=q()*6.283,d=Math.sqrt(q())*r*.85,px=x+Math.cos(a)*d,py=y+Math.sin(a)*d,lit=(px-x)+(py-y)<0;c.fillStyle=lit?hsl(h,s+6,l+20,.4):hsl(h,s,l-10,.45);c.beginPath();c.arc(px,py,Math.max(.8,r*(.04+q()*.04)),0,6.2832);c.fill()}}
function drawRock(c,o){const{x,y,r}=o;const gd=c.createLinearGradient(x-r,y-r,x+r,y+r);gd.addColorStop(0,'#b6b1a6');gd.addColorStop(1,'#66625b');
 blob(c,x,y,r,3,.15,o.ph,o.ph2);c.fillStyle=gd;c.fill();c.lineWidth=Math.max(1,r*.08);c.strokeStyle='rgba(32,30,27,.75)';c.stroke();
 blob(c,x-r*.25,y-r*.3,r*.42,3,.12,o.ph2,o.ph);c.fillStyle='rgba(255,255,255,.13)';c.fill()}

const outC=$('out');
function compose(){if(!base)return;const{W,H,P}=lastDims;outC.width=W;outC.height=H;const c=outC.getContext('2d');c.drawImage(base,0,0);
 if($('grid').checked){c.strokeStyle=`rgba(${$('gcol').value},${+$('gop').value/100})`;const lw=Math.max(1,Math.round(P/60));c.lineWidth=lw;const off=lw%2?.5:0;c.beginPath();
  for(let x=0;x<=W+.5;x+=P){const xx=Math.min(W-lw/2,Math.round(x))+off;c.moveTo(xx,0);c.lineTo(xx,H)}
  for(let y=0;y<=H+.5;y+=P){const yy=Math.min(H-lw/2,Math.round(y))+off;c.moveTo(0,yy);c.lineTo(W,yy)}c.stroke()}}

/* ---------- export ---------- */
$('save').onclick=async()=>{if(!base)return;const f=$('fmt').value,mime={png:'image/png',jpg:'image/jpeg',webp:'image/webp'}[f];
 const blobOut=await new Promise(r=>outC.toBlob(r,mime,.92));if(!blobOut){msg('Could not encode the image.');return}
 const name=`battlemap-${lastDims.W}x${lastDims.H}.${f}`;
 const a=document.createElement('a');a.href=URL.createObjectURL(blobOut);a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000)};
$('copy').onclick=async()=>{if(!base)return;try{const b=await new Promise(r=>outC.toBlob(r,'image/png'));await navigator.clipboard.write([new ClipboardItem({'image/png':b})]);msg('Copied — paste it into your VTT or Discord')}catch(e){msg('Copying images is blocked here — use Download.')}};
$('zoom').onclick=()=>{const v=$('view');v.classList.toggle('actual');$('zoom').textContent=v.classList.contains('actual')?'Fit to view':'Actual size'};

/* ---------- inputs ---------- */
$('file').onchange=e=>{const f=e.target.files[0];if(f)loadBlob(f);e.target.value=''};
document.addEventListener('paste',e=>{if(!live())return;for(const it of (e.clipboardData||{}).items||[]){if(it.type.startsWith('image/')){loadBlob(it.getAsFile());e.preventDefault();return}}});
document.addEventListener('dragover',e=>{if(!live())return;e.preventDefault();root.classList.add('drag')});
document.addEventListener('dragleave',e=>{if(!live())return;if(!e.relatedTarget)root.classList.remove('drag')});
document.addEventListener('drop',e=>{if(!live())return;e.preventDefault();root.classList.remove('drag');const f=[...(e.dataTransfer.files||[])].find(f=>f.type.startsWith('image/'));if(f)loadBlob(f)});
let handle=null,lastMod=0,watchT=0;
if('showOpenFilePicker' in window)$('watch').hidden=false;
$('watch').onclick=async()=>{try{[handle]=await window.showOpenFilePicker({types:[{description:'Images',accept:{'image/*':['.png','.bmp','.jpg','.jpeg','.gif','.webp']}}]});const f=await handle.getFile();lastMod=f.lastModified;await loadBlob(f);clearInterval(watchT);watchT=setInterval(poll,1500);$('watchnote').textContent='Watching '+f.name+' — save it in Paint (Ctrl+S) and the map updates.'}catch(e){if(e&&e.name!=='AbortError'){$('watch').hidden=true;msg('File watching is not available in this view — use Choose image.')}}};
async function poll(){if(!live())return;try{const f=await handle.getFile();if(f.lastModified!==lastMod){lastMod=f.lastModified;loadBlob(f,true)}}catch(e){}}
['across','pps','wob','dens','seed','shadows','clean'].forEach(id=>$(id).addEventListener('input',()=>{sizeInfo();schedule(350)}));
['grid','gop','gcol'].forEach(id=>$(id).addEventListener('input',()=>{compose();store.set('set',{...store.get('set',{}),grid:$('grid').checked,gop:$('gop').value,gcol:$('gcol').value})}));
$('reroll').onclick=()=>{$('seed').value=Math.floor(Math.random()*9999);schedule(0)};
$('example').onclick=example;
$('key').innerHTML=PAL.filter(p=>p[4]).map(p=>`<span class="chip"><i style="background:rgb(${p[0]},${p[1]},${p[2]})"></i>${p[4]} → ${MATS[p[3]]}</span>`).join('');
const st=store.get('set',null);if(st){$('pps').value=st.pps??70;$('grid').checked=st.grid??true;$('gop').value=st.gop??35;$('gcol').value=st.gcol??'0,0,0';$('wob').value=st.wob??60;$('dens').value=st.dens??100;$('shadows').checked=st.shadows??true;$('clean').checked=st.clean??true}

function example(){const w=600,h=420,c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');
 const F=s=>x.fillStyle=s,S=s=>x.strokeStyle=s;
 F('rgb(34,177,76)');x.fillRect(0,0,w,h);
 F('rgb(181,230,29)');x.beginPath();x.ellipse(120,95,95,55,.3,0,7);x.fill();
 F('rgb(0,100,0)');x.beginPath();x.moveTo(370,0);x.lineTo(600,0);x.lineTo(600,180);x.bezierCurveTo(540,200,470,160,440,115);x.bezierCurveTo(410,70,360,45,370,0);x.fill();
 F('rgb(239,228,176)');x.beginPath();x.ellipse(305,330,58,34,.5,0,7);x.fill();
 const river=()=>{x.beginPath();x.moveTo(250,-30);x.bezierCurveTo(300,120,170,215,250,300);x.bezierCurveTo(310,365,290,400,320,460);x.stroke()};
 x.lineCap='round';S('rgb(0,162,232)');x.lineWidth=66;river();S('rgb(63,72,204)');x.lineWidth=22;river();
 S('rgb(185,122,87)');x.lineWidth=18;x.beginPath();x.moveTo(70,250);x.bezierCurveTo(70,200,120,170,110,130);x.stroke();
 S('rgb(127,127,127)');x.lineCap='butt';x.lineWidth=38;x.beginPath();x.moveTo(0,250);x.lineTo(600,250);x.stroke();
 F('rgb(255,127,39)');x.fillRect(178,226,104,48);
 F('rgb(195,195,195)');x.fillRect(380,290,190,115);
 S('rgb(0,0,0)');x.lineWidth=10;x.strokeRect(380,290,190,115);x.beginPath();x.moveTo(480,290);x.lineTo(480,405);x.stroke();
 F('rgb(255,127,39)');x.fillRect(485,295,80,105);
 F('rgb(195,195,195)');x.fillRect(410,284,32,12);x.fillRect(470,330,20,28);
 F('rgb(128,128,0)');for(let i=0;i<5;i++){x.beginPath();x.arc(352,300+i*24,13,0,7);x.fill()}
 F('rgb(112,146,190)');x.beginPath();x.moveTo(20,330);x.bezierCurveTo(80,300,150,330,140,380);x.bezierCurveTo(130,420,40,425,20,400);x.fill();
 loadImg(c)}

  /* ================= saving to the site ================= */
  let camps = null, saving = false;
  const CAMP_KEY = 'hb-mapmaker.camp';
  const campPref = () => { try { return localStorage.getItem(CAMP_KEY) || ''; } catch (e) { return ''; } };
  async function loadCamps() {
    if (!sb()) return;
    const r = await sb().from('campaigns').select('id, name').order('name', { ascending: true });
    camps = r.error ? [] : (r.data || []);
    const s = $('camp'), want = campPref();
    s.replaceChildren(...(camps.length ? camps.map(c => { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; o.selected = c.id === want; return o; })
      : [Object.assign(document.createElement('option'), { value: '', textContent: 'No campaigns yet (make one on the Notes tab)' })]));
    saveState();
  }
  $('camp').onchange = e => { try { localStorage.setItem(CAMP_KEY, e.target.value); } catch (er) { /* fine */ } };

  // whether the current map can be saved, and why not
  function blocker() {
    if (!sk || !base || !lastDims) return 'Render a map first.';
    const d = dims(), long = Math.max(d.W, d.H);
    if (long > MAX_SIDE) {
      const most = Math.floor(MAX_SIDE / (long / d.P));
      return `Maps on the site are at most ${MAX_SIDE} px across, and this one would be ${long} px. Lower pixels per square to ${most} or fewer to save it.`;
    }
    // a change still drawing: save once the map on screen matches the settings
    if ($('prog').classList.contains('on') || d.W !== lastDims.W || d.H !== lastDims.H || d.P !== lastDims.P) return 'Wait for the map to finish drawing.';
    return '';
  }
  function saveState() {
    const why = blocker(), busyOrWhy = saving || !!why;
    $('tobattle').disabled = busyOrWhy || !$('camp').value;
    $('toatlas').disabled = busyOrWhy;
    $('savenote').textContent = why && base && why !== 'Wait for the map to finish drawing.' ? why : 'The battle map gets its grid lined up already, without grid lines painted in (the battle map draws its own), and your Wall colour comes along as walls for party sight (Walls &amp; light on the battle map). The Atlas copy starts hidden from players; reveal it from the Atlas when you’re ready.';
  }
  function say(text, ok, action) {
    const m = $('savemsg');
    m.hidden = !text; m.classList.toggle('ok', !!ok); m.replaceChildren(text || '');
    if (action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small mm-go'; b.textContent = action[0]; b.onclick = action[1]; m.append(' ', b); }
  }
  // the map without grid lines, as WebP (JPEG where the browser can't), small enough for the storage bucket
  async function encode() {
    const enc = (t, q) => new Promise(r => base.toBlob(r, t, q));
    for (const q of [0.9, 0.8, 0.7]) { const b = await enc('image/webp', q); if (b && b.type === 'image/webp') { if (b.size <= MAX_BYTES) return { blob: b, ext: 'webp', type: 'image/webp' }; } else break; }
    for (const q of [0.88, 0.78, 0.68]) { const b = await enc('image/jpeg', q); if (b && b.size <= MAX_BYTES) return { blob: b, ext: 'jpg', type: 'image/jpeg' }; }
    throw new Error('The map is too big to save even after compressing it. Lower pixels per square and try again.');
  }
  const nameOf = () => ($('name').value.trim() || 'Sketch map').slice(0, 120);
  async function guard(fn) {
    if (saving) return;
    const why = blocker(); if (why) { say(why); return; }
    if (!sb()) { say('Sign in as the DM to save maps.'); return; }
    saving = true; saveState(); say('Saving…', true);
    try { await fn(); } catch (e) { say(/bucket|not found/i.test(String(e && e.message)) ? 'Run the latest supabase/setup.sql to switch on picture uploads.' : friendly(e)); }
    saving = false; saveState();
  }
  // the edges between wall squares and open ones, joined into long runs: the battle map's walls (battlemap.js)
  function wallLines() {
    if (!lastWalls) return [];
    const { cols, rows, cells } = lastWalls, at = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows ? cells[y * cols + x] : 0, out = [];
    for (let y = 1; y < rows; y++) { let s = -1; for (let x = 0; x <= cols; x++) { const edge = x < cols && at(x, y - 1) !== at(x, y); if (edge && s < 0) s = x; if (!edge && s >= 0) { out.push([s, y, x, y, 0]); s = -1; } } }
    for (let x = 1; x < cols; x++) { let s = -1; for (let y = 0; y <= rows; y++) { const edge = y < rows && at(x - 1, y) !== at(x, y); if (edge && s < 0) s = y; if (!edge && s >= 0) { out.push([x, s, x, y, 0]); s = -1; } } }
    return out;
  }
  $('tobattle').onclick = () => guard(async () => {
    const camp = $('camp').value; if (!camp) { say('Choose a campaign first.'); return; }
    const pic = await encode(), label = nameOf(), { P } = lastDims;
    // the sketch's walls come along, ready for party sight (off until the DM turns it on)
    const walls = wallLines();
    const row = { campaign_id: camp, name: label, grid: { size: P, ox: 0, oy: 0, feet: 5 } };
    let ins = await sb().from('battle_maps').insert(walls.length ? { ...row, vision: { on: false, amb: 'bright', walls, lights: [] } } : row).select('id').single();
    if (ins.error && walls.length && /vision/i.test(String(ins.error.message))) ins = await sb().from('battle_maps').insert(row).select('id').single();
    if (ins.error) throw ins.error;
    const path = `${ins.data.id}/map.${pic.ext}`;
    const up = await sb().storage.from('battlemaps').upload(path, pic.blob, { contentType: pic.type, upsert: true });
    if (up.error) { await sb().from('battle_maps').delete().eq('id', ins.data.id); throw up.error; }
    const r = await sb().from('battle_maps').update({ image_path: path }).eq('id', ins.data.id);
    if (r.error) throw r.error;
    const cn = ((camps || []).find(c => c.id === camp) || {}).name || 'the campaign';
    say(`Saved ${label} to ${cn}’s battle maps, with the grid lined up${walls.length ? ` and its walls drawn in (${walls.length} wall lines, for Walls & light)` : ''}. Pick it under Set up on the battle map.`, true, ['Open the table screen', () => H.go && H.go({ tab: 'screen', sel: null }, true)]);
  });
  $('toatlas').onclick = () => guard(async () => {
    const pic = await encode(), label = nameOf();
    const ins = await sb().from('atlas').insert({ kind: 'place', name: label, summary: '', revealed: false }).select('id').single();
    if (ins.error) throw ins.error;
    const path = `${ins.data.id}/${Date.now().toString(36)}.${pic.ext}`;
    const up = await sb().storage.from('atlas').upload(path, pic.blob, { contentType: pic.type, upsert: false });
    if (up.error) { await sb().from('atlas').delete().eq('id', ins.data.id); throw up.error; }
    const r = await sb().from('atlas').update({ image_path: path, image_url: null }).eq('id', ins.data.id);
    if (r.error) throw r.error;
    if (H.Atlas && H.Atlas.api) H.Atlas.api.load();
    say(`Added ${label} to the Atlas, hidden from players.`, true, ['Open it in the Atlas', () => H.go && H.go({ tab: 'atlas', ent: ins.data.id, sel: null }, true)]);
  });

  /* ================= the page ================= */
  let started = false;
  function renderList(box, meta) {
    meta.textContent = '';
    if (!admin()) { box.replaceChildren(Object.assign(document.createElement('div'), { className: 'empty', textContent: 'Only the DM can make maps here.' })); return; }
    if (root.parentNode !== box || box.childNodes.length !== 1) box.replaceChildren(root);
    if (!camps) loadCamps();
    // the example sketch the first time the page opens, as the standalone tool does
    if (!started) { started = true; example(); }
    saveState();
  }
  return { renderList };
};
