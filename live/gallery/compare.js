import {$,el,assets,frame,input,pretty,download,diffs} from './shared.js';
const build=await assets(),current=build.current,base=build.baseline;
const show=(s,err=false)=>{const n=$('status');n.textContent=s;n.classList.toggle('unknown',err)};
let items=[],catalog=null,active=null,lastFamily=null,view=[-22,12,1],when=0,clip='Idle',playing=false,af,zero=0,max=4.5,queued=Promise.resolve(),generation=0,lastFrame=0,nextMeter=0;
const clone=v=>JSON.parse(JSON.stringify(v));
const signed=v=>Number.isFinite(v),validSeed=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
const pValid=p=>!!p&&(p.recipe&&validSeed(p.seed)||typeof p.snapshot==='string'&&p.snapshot.startsWith('g1.')&&p.snapshot.length<=4096);
function check(s){const i=s?.input;if(!i||!pValid(i.a)||(i.cross&&(!pValid(i.b)||!validSeed(i.crossSeed)||!Number.isInteger(i.candidate)||i.candidate<0||i.candidate>=36))||!signed(i.size)||i.size<=0||i.size>3||!signed(i.maturity)||i.maturity<0||i.maturity>1||!Array.isArray(s.view)||s.view.length!==3||!s.view.every(signed)||!signed(s.time)||typeof s.version!=='string')throw Error('生成入力、版、視点または時刻を読み取れません');if(s.version!==current.version&&s.version!==base?.version)throw Error('この版の生成器は未記録です。同じ個体として表示しません。');return s}
function stop(){playing=false;cancelAnimationFrame(af);$('play').textContent='▶ 再生';}
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();links()}});
function pose(){const ink=$('layout').value==='prototype'?$('ink').value:'full';for(const i of items){if(i.result)i.api.pose(clip,when,view,ink,i.build.study)}$('time').value=when;$('sec').textContent=when.toFixed(2)+' 秒';}
function animate(t){if(!playing)return;if(t>=nextMeter){nextMeter=t+800;const fps=Math.min(...items.map(i=>Number(i.api.state?.fps)||0));$('load').textContent=fps>0?('描画 約'+Math.round(fps)+' fps'+(fps<18?' · 動きの採否は単体で確認':'')):''}if(t-lastFrame>32){lastFrame=t;when=((t-zero)/1000)%max;pose()}af=requestAnimationFrame(animate)}
$('play').onclick=()=>{if(playing){stop();links();return}playing=true;zero=performance.now()-when*1000;$('play').textContent='Ⅱ 停止';af=requestAnimationFrame(animate)};
$('time').oninput=()=>{stop();when=Number($('time').value);pose();links()};
for(const [n,k] of ['yaw','pitch','zoom'].entries())$(k).oninput=()=>{view[n]=Number($(k).value);pose();links()};
$('motion').onchange=()=>{stop();clip=$('motion').value;when=0;pose();syncDuration();links()};
$('ink').onchange=()=>{pose();links()};
function spotlight(n){const area=$('canvases');area.classList.toggle('spotlight',n!=='all');for(const item of items)item.box.classList.toggle('lead',String(item.box.dataset.slot)===n);$('focusPane').value=n}
$('focusPane').onchange=()=>spotlight($('focusPane').value);
$('canvases').onclick=e=>{const box=e.target.closest('figure[data-slot]');if(box&&matchMedia('(max-width:680px)').matches&&!$('camera').disabled)spotlight(box.dataset.slot)};
function mountOrbit(stage){
 if(stage.orbit)return;const pad=el('div',{class:'orbit-surface','aria-hidden':'true'});stage.box.append(pad);stage.orbit=pad;
 let drag=null;pad.onpointerdown=e=>{if(e.pointerType==='touch'||e.button!==0)return;drag=e.pointerId;pad.dataset.drag='';pad.setPointerCapture(drag)};
 pad.onpointermove=e=>{if(e.pointerId!==drag)return;view[0]=((view[0]+e.movementX*.45+540)%360)-180;view[1]=Math.max(-25,Math.min(80,view[1]+e.movementY*.28));$('yaw').value=view[0];$('pitch').value=view[1];pose();links()};
 pad.onlostpointercapture=pad.onpointercancel=pad.onpointerup=()=>{drag=null;delete pad.dataset.drag};
}
function syncDuration(){max=Math.max(.1,Math.min(...items.filter(i=>i.result).map(i=>Number(i.api.state.duration)||4.5)));$('time').max=max;when=Math.min(when,max);pose()}
async function boot(){const x=await frame($('canvases'),current,'親A');items=[x];catalog=x.api.catalog;for(const id of ['a','b']){const s=$(id);for(const f of catalog.founders)s.add(new Option(f.name+(f.prototype?'（試作）':''),f.id));s.onchange=()=>{const f=catalog.founders.find(y=>y.id===s.value);if(f)$(id==='a'?'sa':'sb').value=f.seed;}}$('a').value='drake';$('b').value='shell';$('form').disabled=false;return x}
function parent(slot){return $(slot).value==='~dna'?active?.input?.[slot]:{recipe:$(slot).value,seed:Number($(slot==='a'?'sa':'sb').value)}}
function setParent(slot,item){if(!item)return;const s=$(slot);s.querySelector('[value="~dna"]')?.remove();if(item.snapshot){s.add(new Option('記録されたDNA','~dna'));s.value='~dna'}else{s.value=item.recipe;$(slot==='a'?'sa':'sb').value=item.seed;}}
function populate(s){const i=s.input;setParent('a',i.a);setParent('b',i.b);$('draw').value=i.cross?i.crossSeed:20309;$('pick').value=(i.candidate||0)+1;$('size').value=i.size;$('age').value=i.maturity;$('morph').checked=!!i.trialMorphology;$('tail').checked=!!i.prototypeTailTips;view=[...s.view];['yaw','pitch','zoom'].forEach((k,j)=>$(k).value=view[j]);when=s.time;clip=s.clip||'Idle';if(['version','family','prototype'].includes(s.mode))$('layout').value=s.mode;if(s.proposal&&['moon-ear','ridge-drake'].includes(s.proposal))$('proposal').value=s.proposal;if(['silhouette','clay','full'].includes(s.ink))$('ink').value=s.ink}
function fresh(){for(const n of ['sa','sb','draw','pick','size','age'])if(!$(n).reportValidity())throw Error('生成条件を確認してください');
 const i=input(parent('a'),parent('b'),{crossSeed:+$('draw').value,candidate:+$('pick').value-1,size:+$('size').value,maturity:+$('age').value,trialMorphology:$('morph').checked,prototypeTailTips:$('tail').checked});
 return {version:current.version,input:i,view:[...view],time:when,clip,mode:$('layout').value}}
async function arrange(s){
 check(s);stop();if(matchMedia('(max-width:680px)').matches){$('inputs').open=false;$('history').open=false;$('transfer').open=false;if($('canvases').getBoundingClientRect().bottom<0)$('canvases').scrollIntoView({block:'start'})}spotlight('all');$('focusPane').disabled=true;$('load').textContent='';$('camera').disabled=$('viewControls').disabled=true;$('form').disabled=true;$('share').hidden=true;$('inspect').hidden=true;$('save').disabled=true;show('同じ入力で個体を生成中…');
 const mode=$('layout').value;const source=s.version===current.version?current:base;const i=s.input;let slots;
 $('prototype').hidden=mode!=='prototype';
 if(mode==='version'){
   slots=[...(base?[{label:'基準版',build:base,input:i}]:[]),{label:'現行版',build:current,input:i}];
 }else if(mode==='prototype'){
   const id=$('proposal').value,similar=id==='moon-ear'?'hound':'drake',pick=(rid)=>{const r=catalog.founders.find(f=>f.id===rid);if(!r)throw Error('比較対象が未登録：'+rid);return r};
   const p=pick(id),ref=pick(similar);const f=(r,on)=>input({recipe:r.id,seed:r.seed},null,{size:i.size,maturity:i.maturity,trialMorphology:on});
   slots=[{label:ref.name+' · 既存',build:current,input:f(ref,false)},{label:p.name+' · 試作器官なし',build:current,input:f(p,false)},{label:p.name+' · 試作器官あり',build:current,input:f(p,true)}];
 }else{
   const par=p=>({...i,a:p,b:null,cross:false,crossSeed:0,candidate:0});
   slots=i.cross?[{label:'親A',build:source,input:par(i.a),expected:{dna:s.parentADna}},{label:'子 · 候補 '+(i.candidate+1),build:source,input:i,expected:s},{label:'親B',build:source,input:par(i.b),expected:{dna:s.parentBDna}}]:[{label:'個体',build:source,input:i,expected:s}];
 }
 // Never substitute the current renderer for an unrecorded older version.
 const old=items.slice();items=[];
 const need=new Map();for(const s of slots)need.set(s.build.version,1+(need.get(s.build.version)||0));for(let z=old.length-1;z>=0;z--){const k=old[z].build.version,n=need.get(k)||0;if(n)need.set(k,n-1);else await old.splice(z,1)[0].close()}
 try{
 for(let j=0;j<slots.length;j++){const d=slots[j];let stage=old.find(x=>x&&x.build.version===d.build.version);if(stage)old.splice(old.indexOf(stage),1);else stage=await frame($('canvases'),d.build,d.label);
   items.push(stage);stage.box.classList.remove('lead');stage.caption.textContent=d.label;stage.result=null;stage.box.hidden=false;stage.box.setAttribute('aria-busy','true');mountOrbit(stage);stage.box.style.order=j;stage.box.dataset.slot=j;
   const expect=d.expected||(mode==='version'&&d.build.version===s.version?s:{});
   stage.result=await stage.api.generate(d.input,expect);stage.box.removeAttribute('aria-busy');stage.caption.textContent=d.label+' · '+stage.result.data.dna.slice(0,8);
 }
 }finally{for(const x of old)await x.close();}
 const anchor=mode==='prototype'?items[2]:mode==='version'?items.find(x=>x.build.version===s.version)||items.at(-1):i.cross?items[1]:items[0];
 if(mode==='family'&&i.cross){const d=anchor.result.data;if(items[0].result.data.dna!==d.parentADna||items[2].result.data.dna!==d.parentBDna)throw Error('親のDNAと子の出自が不一致');}
 const common=items[0].result.clips.filter(k=>items.every(x=>x.result.clips.includes(k)));if(!common.length)throw Error('共通して再生できる動作がありません');
 const changed=!common.includes(clip);if(changed)clip=common.includes('Idle')?'Idle':common[0];
 $('focusPane').replaceChildren(new Option('全体','all'),...slots.map((d,j)=>new Option(d.label,j)));$('focusPane').disabled=false;spotlight(slots.length===3?'1':'all');
 $('motion').replaceChildren(...common.map(k=>new Option(pretty(k),k)));$('motion').value=clip;pose();syncDuration();
 const d=anchor.result.data;active={schema:1,mode,version:anchor.build.version,input:d.input,specimen:d.specimen,dna:d.dna,parentADna:d.parentADna,parentBDna:d.parentBDna};
 if(mode==='family')lastFamily=clone(active);
 $('versions').textContent=mode==='version'?('基準 '+(base?.version||'未記録')+' ／ 現行 '+current.version):anchor.build.version;
 const drift=mode==='version'&&base&&items[0].result.data.dna!==items[1].result.data.dna;
 show([mode==='version'&&!base?'基準版未記録。現行だけを表示します。':(drift?'同じ生成入力ですが、版間でDNAが一致しません。':'同じ視点・時刻で表示中。'),changed?'指定の動作は共通しないため '+pretty(clip)+' を表示。':''].join(' '),drift);
 $('camera').disabled=$('viewControls').disabled=false;$('form').disabled=false;$('save').disabled=false;$('inspect').hidden=false;links();
}
function run(s){const n=++generation;queued=queued.then(async()=>{if(n!==generation)return;try{await arrange(s)}catch(e){stop();for(const x of items) x.box.hidden=true;$('camera').disabled=$('viewControls').disabled=true;$('form').disabled=false;show(e.message,true);active=null}});return queued}
function record(){return {...active,view:[...view],time:when,clip,mode:$('layout').value,ink:$('ink').value,proposal:$('proposal').value}}
function links(){if(!active)return;const s=record(),q=new URL(location.href);q.hash=new URLSearchParams({r:JSON.stringify(s)});const share=$('share');share.hidden=q.href.length>4096;if(share.hidden)share.removeAttribute('href');else share.href=q.href;$('transferType').textContent=share.hidden?'親DNAを含む長い条件です。JSONファイルで渡してください。':'';
 const u=new URL('../index.html',location.href);u.hash=new URLSearchParams({lf:JSON.stringify({...s,follow:true})});$('inspect').href=u.href}
$('save').onclick=()=>{if(active)download('monsters-gallery-input.json',record())};
$('file').onchange=async ev=>{try{const f=ev.target.files[0];if(!f)return;if(f.size>150000)throw Error('再現入力が大きすぎます');const s=check(JSON.parse(await f.text()));active=s;populate(s);await run(s)}catch(e){show(e.message,true)}finally{ev.target.value=''}};
$('apply').onclick=()=>{try{run(fresh())}catch(e){show(e.message,true)}};
$('layout').onchange=()=>{if(!active)return;const mode=$('layout').value;const saved=(mode==='family'||mode==='version')&&active.mode==='prototype'&&lastFamily?lastFamily:active;run({...record(),...saved,mode})};
$('proposal').onchange=()=>{if(active)run(record())};
$('checkHistory').onclick=async()=>{const l=$('diff');l.replaceChildren();if(!base){l.textContent='基準版未記録';return}const btn=$('checkHistory');btn.disabled=true;
 let temp;try{const prior=items.find(x=>x.build.version===base.version);if(!prior){if(items.length>=3){$('layout').value='version';await run({...record(),mode:'version'});}if(!items.some(x=>x.build.version===base.version)){temp=await frame(l,base,'基準版のカタログ');temp.box.hidden=true}}
 const recorded=prior||items.find(x=>x.build.version===base.version)||temp;const delta=diffs(recorded.api.catalog,catalog);if(!delta.length)l.append(el('p',{},'登録内容の差分なし'));
 for(const d of delta){const f=d.current||d.old;const row=el('div');row.append(el('span',{},d.change+' · '+(f.name||f.id)+' / '+(d.group==='kinds'?'器官':'始祖')));const representative=d.group==='kinds'?f.representative:f.id;
 const found=(d.current?catalog:recorded.api.catalog).founders.find(x=>x.id===representative);
 if(found){const b=el('button',{},'この版の個体を開く');const bv=d.current?current:base;b.onclick=()=>{const u=new URL('../index.html',location.href);const req={version:bv.version,input:input({recipe:found.id,seed:found.seed},null,{prototypeTailTips:d.group==='kinds'&&!!(f.prototypeTailTips??f.prototype),trialMorphology:d.group==='kinds'&&!!f.trialMorphology}),view:[-22,12,1],clip:'Idle',time:0,follow:true,kind:d.group==='kinds'?f.id:undefined};u.hash=new URLSearchParams({lf:JSON.stringify(req)});location.assign(u)};row.append(b)}else row.append(el('small',{},'代表個体未登録'));l.append(row)}
 }catch(e){l.textContent=e.message}finally{if(temp)await temp.close();btn.disabled=false}};
try{await boot();const p=new URLSearchParams(location.hash.slice(1)),r=p.get('r')||p.get('lf');let s=r?check(JSON.parse(r)):fresh();if(r){active=s;populate(s)}await run(s)}catch(e){show(e.message,true);for(const x of items)x.box.hidden=true}
