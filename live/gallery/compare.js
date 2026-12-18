import {$,el,assets,input,pretty,download,diffs} from './shared.js?front=0db7aad4467c';
import {ScenePanel} from './batch-panel.js?front=0db7aad4467c';
import {showTraits} from './batch-traits.js?front=0db7aad4467c';

const {current,baseline:base,archives=[]}=await assets();
const builds=new Map([current,base,...archives].filter(Boolean).map(x=>[x.version,x]));
const modes=['family','brood','version','prototype'];
const mode=()=>$('layout').value, show=(message,error=false)=>{$('status').textContent=message;$('status').classList.toggle('unknown',error)};
const seed=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
const parentOK=x=>!!x&&(x.recipe&&seed(x.seed)||typeof x.snapshot==='string'&&x.snapshot.startsWith('g1.')&&x.snapshot.length<=4096);
const scene=new ScenePanel($('canvases'),show,pick);
let active=null,lastParents=null,parents={},part='',playing=false,start,af,wait=0,when=0,max=4.5,clip='Idle',
    v=[-22,12,1],focused=false,returnToBrood=null,chain=Promise.resolve(),runID=0,ready=false,poseHandle;
function validate(s){
 const x=s?.input;
 if(!x||!parentOK(x.a)||x.cross&&(!parentOK(x.b)||!seed(x.crossSeed)||!Number.isInteger(x.candidate)||x.candidate<0||x.candidate>=36)
   ||!Number.isFinite(x.size)||x.size<=0||x.size>3||!Number.isFinite(x.maturity)||x.maturity<0||x.maturity>1
   ||!Array.isArray(s.view)||s.view.length!==3||!s.view.every(Number.isFinite)||!Number.isFinite(s.time))throw Error('生成入力・視点・時刻を確認してください');
 if(!builds.has(s.version))throw Error('この版の生成器は未記録です。同じ個体として表示しません。');
 return s;
}
function toggleControls(on){
 ready=on;
 $('camera').disabled=$('viewControls').disabled=$('form').disabled=$('save').disabled=!on;
}
function stop(){playing=false;cancelAnimationFrame(af);$('play').textContent='▶ 再生';}
function animate(t){
 if(!playing)return;
 if(t>=wait){wait=t+48;when=((t-start)/1000)%max;pose();
  if(scene.report?.fps>0)$('load').textContent='描画 約'+Math.round(scene.report.fps)+' fps';}
 af=requestAnimationFrame(animate);
}
function pose(){if(ready)scene.pose(clip,when);$('time').value=when;$('sec').textContent=when.toFixed(2)+' 秒'}
function frameView(){if(ready){$('scaleStatus').textContent=!scene.usingBatch?'記録版は単体':$('sharedScale').checked?'全個体を同じ倍率で表示':'個体ごとに表示枠へ合わせる';scene.reframe({yaw:v[0],pitch:v[1],zoom:v[2],sharedScale:$('sharedScale').checked,treatment:mode()==='prototype'?$('ink').value:'full'});if(!scene.usingBatch)pose()}}
function optionsClips(available){
 const list=[...new Set(available?.length?available:['Idle'])];
 if(!list.includes(clip))clip=list.includes('Idle')?'Idle':list[0];
 $('motion').replaceChildren(...list.map(k=>new Option(pretty(k),k)));$('motion').value=clip;
 max=Number(scene.report?.duration)||({Idle:3,Walk:4.5,Turn:5.5,Flare:3.625,Flexion:4,Flight:3.0625,Swim:4.5,Circuit:6.25,Recoil:2.5}[clip]||4.5);
 when=Math.min(max,Math.max(0,when));$('time').max=max;
}
function setForm(s){
 const i=s.input;
 for(const [side,item] of [['a',i.a],['b',i.b]])if(item){
   const node=$(side),n=side==='a'?'sa':'sb';parents[side]=item;node.querySelector('[value="~dna"]')?.remove();
   if(item.snapshot){node.add(new Option('記録されたDNA','~dna'));node.value='~dna'}
   else{node.value=item.recipe;$(n).value=item.seed}
 }
 $('draw').value=i.cross?i.crossSeed:20309;$('pick').value=(i.candidate||0)+1;$('size').value=i.size;$('age').value=i.maturity;
 $('morph').checked=!!i.trialMorphology;$('tail').checked=!!i.prototypeTailTips;
 v=[...s.view];['yaw','pitch','zoom'].forEach((k,j)=>$(k).value=v[j]);when=s.time;clip=s.clip||'Idle';$('sharedScale').checked=s.sharedScale!==false;
 if(modes.includes(s.mode))$('layout').value=s.mode;
 if(['moon-ear','ridge-drake'].includes(s.proposal))$('proposal').value=s.proposal;
 if(['silhouette','clay','full'].includes(s.ink))$('ink').value=s.ink;
}
function starts(){
 for(const field of ['sa','sb','draw','pick','size','age']) if(!$(field).reportValidity())throw Error('生成条件を確認してください');
 const p=side=>$(side).value==='~dna'?parents[side]:{recipe:$(side).value,seed:+$(side==='a'?'sa':'sb').value};
 return {version:current.version,input:input(p('a'),p('b'),{crossSeed:+$('draw').value,candidate:+$('pick').value-1,size:+$('size').value,
   maturity:+$('age').value,trialMorphology:$('morph').checked,prototypeTailTips:$('tail').checked}),mode:mode(),view:[...v],time:when,clip};
}
function record(){return {...active,mode:focused?'family':mode(),view:[...v],time:when,clip,proposal:$('proposal').value,ink:$('ink').value,sharedScale:$('sharedScale').checked}}
const sample=(item,version)=>({version,input:item.input,specimen:item.specimen,dna:item.dna,parentADna:item.parentADna,parentBDna:item.parentBDna});
function links(){
 if(!ready||!active||!scene.item)return;
 const share=$('share'),url=new URL(location.href);url.hash=new URLSearchParams({r:JSON.stringify(record())});share.hidden=url.href.length>4096;
 if(share.hidden)share.removeAttribute('href');else share.href=url.href;
 $('transferType').textContent=share.hidden?'長いDNAを含むためJSONで共有できます。':'';
 const jump=new URL('../index.html',location.href);jump.hash=new URLSearchParams({lf:JSON.stringify({...record(),...sample(scene.item,scene.build.version),follow:true,kind:part||undefined})});$('inspect').href=jump.href;
}
function pick(j){
 if(!scene.items[j])return;
 stop();scene.choose(j);$('selected').value=j;
 const d=scene.item;$('picked').textContent=scene.label(j)+' · '+d.dna.slice(0,8);
 if(mode()==='brood'&&!focused){
   if(d.input.cross){active=sample(d,scene.build.version);lastParents=active;$('pick').value=d.input.candidate+1;}
   if(d.clips?.length)optionsClips(d.clips);
 }
 showTraits(scene,part);pose();links();
}
async function arrange(s){
 validate(s);stop();toggleControls(false);$('load').textContent='';$('anatomy').hidden=true;
 $('share').hidden=$('inspect').hidden=true;part='';
 const selectedMode=mode();if(selectedMode!=='brood')focused=false;
 const kind=focused?'single':selectedMode;
 $('isolateView').hidden=selectedMode!=='brood';$('isolateView').textContent=focused?'36候補の一覧に戻る':'この個体だけ動かす';
 $('prototype').hidden=kind!=='prototype';$('versionChoice').hidden=kind!=='version';
 $('versionView').options[1].disabled=!base;if(!base)$('versionView').value='current';
 if(matchMedia('(max-width:680px)').matches)$('inputs').open=false;
 const target=kind==='version'?(base&&$('versionView').value==='baseline'?base:current):kind==='prototype'?current:builds.get(s.version);
 const available=await scene.generate(target,kind,s.input,$('proposal').value,s.version===target.version?s:{});
 active=sample(scene.item,target.version);
 if(['family','brood'].includes(kind))lastParents=active;
 $('selected').replaceChildren(...scene.items.map((_,j)=>new Option(scene.label(j),j)));
 $('zoom').max=scene.usingBatch?'1.18':'3';$('zoom').step=scene.usingBatch?'.02':'.05';v[2]=Math.min(v[2],Number($('zoom').max));$('zoom').value=v[2];
 optionsClips(available);toggleControls(true);$('sharedScale').disabled=!scene.usingBatch||scene.items.length<2;
 frameView();pick(scene.selected);$('inspect').hidden=false;$('anatomy').hidden=!scene.usingBatch;
 $('versions').textContent=kind==='version'?'比較中 '+target.version+' / 基準 '+(base?.version||'未記録'):target.version;
 $('sceneHint').textContent=kind==='brood'?'両親と候補36体は同じシーン。動作と時刻は選んだ個体に適用。':
  '同じ視点・時刻で比較。個体を選ぶと、外見の形質と器官が分かります。';
 show(focused?'選んだ1体を同じシーンに拡大表示中。':kind==='version'&&!base?'基準版未記録。現行だけを表示します。':kind==='brood'?'両親と候補36体を表示中。':
  !scene.usingBatch&&kind!=='version'?'記録版は単体再現。一括描画には対応していません。':
  kind==='version'&&s.dna&&s.dna!==active.dna?'同じ入力ですが、版間のDNAは異なります。':'表示中。');
}
function run(s){const id=++runID;chain=chain.then(async()=>{
 if(id!==runID)return;
 try{await arrange(s)}catch(e){stop();toggleControls(false);$('form').disabled=false;show(e.message,true);active=null}
 });return chain}
$('play').onclick=()=>{if(playing){stop();links();return}playing=true;wait=0;start=performance.now()-when*1000;$('play').textContent='Ⅱ 停止';af=requestAnimationFrame(animate)};
$('time').oninput=()=>{stop();when=Number($('time').value);$('sec').textContent=when.toFixed(2)+' 秒';
 cancelAnimationFrame(poseHandle);poseHandle=requestAnimationFrame(()=>{pose();links()});};
$('motion').onchange=()=>{stop();clip=$('motion').value;when=0;optionsClips([...$('motion').options].map(x=>x.value));pose();links()};
$('selected').onchange=()=>pick(+$('selected').value);
$('partChoice').onchange=()=>{part=$('partChoice').value;showTraits(scene,part,false);links()};
for(const [n,k] of ['yaw','pitch','zoom'].entries())$(k).oninput=()=>{v[n]=Number($(k).value);frameView();links()};
scene.onDrag=next=>{v=next;['yaw','pitch'].forEach((k,j)=>$(k).value=v[j]);pose();links()};
$('sharedScale').onchange=$('ink').onchange=()=>{frameView();links()};
$('save').onclick=()=>{if(active)download('monsters-gallery-input.json',record())};
$('file').onchange=async ev=>{try{const f=ev.target.files[0];if(!f)return;
 if(f.size>150000)throw Error('再現入力が大きすぎます');const s=validate(JSON.parse(await f.text()));setForm(s);await run(s);
 }catch(e){show(e.message,true)}finally{ev.target.value=''}};
$('apply').onclick=()=>{try{focused=false;returnToBrood=null;run(starts())}catch(e){show(e.message,true)}};
$('layout').onchange=()=>{if(active){focused=false;returnToBrood=null;const s=record();run(['family','brood'].includes(mode())&&lastParents?{...s,...lastParents,mode:mode()}:s)}};
$('isolateView').onclick=()=>{
 if(!ready||!active||mode()!=='brood')return;
 if(focused){const previous=returnToBrood;focused=false;returnToBrood=null;if(previous)run(previous);return}
 const saved=record();returnToBrood=saved;focused=true;
 run({...saved,...sample(scene.item,scene.build.version)});
};
$('proposal').onchange=$('versionView').onchange=()=>{if(active)run(record())};
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();links()}});
$('checkHistory').onclick=async()=>{
 const btn=$('checkHistory'),list=$('diff');list.replaceChildren();btn.disabled=true;
 try{
   if(!base){list.textContent='基準版未記録';return}
   if(!scene.catalogues.has(base.version)){
     if(!active)throw Error('先に個体を読み込んでください');const s=record();stop();toggleControls(false);await scene.engine(base);await run(s);
   }
   const prior=scene.catalogues.get(base.version),live=scene.catalogues.get(current.version);
   if(!prior||!live)throw Error('生成器の記録がありません');
   const rows=diffs(prior,live);if(!rows.length)list.textContent='登録内容の差分なし';
   for(const x of rows){
     const f=x.current||x.old,catalog=x.current?live:prior,target=x.current?current:base;
     const row=el('div');row.append(el('span',{},x.change+' · '+(f.name||f.id)+' / '+(x.group==='kinds'?'器官':'始祖')));
     const r=catalog.founders.find(y=>y.id===(x.group==='kinds'?f.representative:f.id));
     if(r){const jump=new URL('../index.html',location.href);jump.hash=new URLSearchParams({lf:JSON.stringify({
       version:target.version,input:input({recipe:r.id,seed:r.seed},null,{prototypeTailTips:x.group==='kinds'&&!!(f.prototypeTailTips??f.prototype),
        trialMorphology:x.group==='kinds'&&!!f.trialMorphology}),view:v,time:when,clip,follow:true,kind:x.group==='kinds'?f.id:undefined})});
       row.append(el('a',{href:jump.href},'この版の個体を開く'));
     }else row.append(el('small',{},'代表入力未登録'));
     list.append(row);
   }
 }catch(e){list.textContent=e.message}finally{btn.disabled=false}
};
try{
 await scene.engine(current);const catalog=scene.catalog;
 for(const side of ['a','b']){
   const e=$(side);for(const f of catalog.founders)e.add(new Option(f.name+(f.prototype?'（試作）':''),f.id));
   e.onchange=()=>{const f=catalog.founders.find(x=>x.id===e.value);if(f)$(side==='a'?'sa':'sb').value=f.seed};
   e.value=side==='a'?'drake':'shell';e.onchange();
 }
 $('form').disabled=false;const q=new URLSearchParams(location.hash.slice(1)),raw=q.get('r')||q.get('lf');
 const saved=raw?validate(JSON.parse(raw)):starts();if(raw)setForm(saved);await run(saved);
}catch(e){show(e.message,true)}
