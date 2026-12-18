import {$,assets,download,el,frame,readLocal,saveLocal} from './shared.js?front=12dcac9bccf8';

const labels={survey:'未選別の抽選',held:'未見の別抽選',fixed:'固定の回帰確認',proposals:'試案の比較',heldPairs:'未見入力の前後比較'};
const basePanels=['survey','held','fixed','proposals'];
const descriptions={
 survey:'ゲームと同じ条件の野生と交配を、出現順や系統名を表示せずに見ます。',
 held:'未選別の別入力です。先の抽選とは別集計です。',
 heldPairs:'未見の同じ入力を、試作の有無を伏せて見ます。他のセットとは別集計です。',
 fixed:'飛膜竜・甲殻類・交配の固定入力です。出現率の推定には使いません。',
 proposals:'試作と比較対象を混ぜ、どちらの版か伏せて見ます。輪郭、無彩色、通常色の順に表示します。'
};
const stageName={silhouette:'輪郭',clay:'無彩色',full:'通常距離の全身',face:'顔',idle:'待機',move:'移動'};
const stagesFor=panel=>panel==='proposals'?['silhouette','clay','full','face','idle','move']:['full','face','idle','move'];
const impressions={cool:'かっこいい',cute:'かわいい',uncanny:'不気味',other:'その他',none:'印象なし'};
const replies=new Set(['yes','no','unsure']);
const reasons=new Set(['answered','skipped','unsupported','view-error']);
const VIEW=[-27,14,.98], KEY='monsters-appeal-review-1';
const form=$('answer');
let build,study,identity,heldIdentity,key,db={active:{},sessions:[],archived:[]};
let panel='survey',session=null,queue=[],step=null,player=null,result=null,lastRow=null;
let raf=0,clock=0,observed=false,loading=false;

const plain=Object.fromEntries;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const available=row=>!row.error&&!row.duplicateOf;
const hasPanel=p=>own(labels,p)&&Array.isArray(study.panels[p]);
async function digest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const canAggregate=()=>!session&&db.sessions.some(s=>s.panel===panel);
const safeText=(x,n)=>typeof x==='string'&&x.length<=n;

function report(text){$('status').textContent=text}
function save(){
 const ok=saveLocal(key,db);
 $('export').disabled=!(db.sessions.length||db.archived.length);
 $('saveStatus').textContent=ok?'このブラウザに途中経過を保存済み。':'自動保存できません。回答を書き出して保存してください。';
}
function shuffle(rows){
 const order=rows.map(r=>r.id);
 for(let i=order.length-1;i>0;--i){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 return order;
}
function start(){
 const id=globalThis.crypto?.randomUUID?.()??Date.now()+'-'+Math.random().toString(36).slice(2);
 session={id,panel,...(panel==='heldPairs'?{panelIdentity:heldIdentity}:{}),
   started:new Date().toISOString(),order:shuffle(study.panels[panel].filter(available)),answers:{},draft:null};
 db.sessions.push(session);db.active[panel]=id;save();
}
function stop(){
 cancelAnimationFrame(raf);raf=0;
 $('play').textContent=observed?'↻ もう一度等速で見る':'▶ 等速で見る';
}
function endMotion(){
 observed=true;stop();$('submit').disabled=false;
 $('viewHint').textContent='等速で確認しました。';
}
function pose(t){
 if(step&&player&&result)player.api.pose(step.clip,t,VIEW,['silhouette','clay','face'].includes(step.stage)?step.stage:'full',build.study);
}
function beginMotion(){
 if(!step?.motion||!step.clip)return;
 if(raf){stop();$('viewHint').textContent='途中で停止しました。最初から再生できます。';return}
 let start=null,lastSample=null;clock=0;
 $('play').textContent='Ⅱ 停止';
 const run=(ms)=>{
   if(document.hidden){stop();$('viewHint').textContent='別画面に移ったため停止しました。';return}
   if(start===null)start=ms;
   if(lastSample!==null&&ms-lastSample>350){stop();$('viewHint').textContent='表示が途切れました。先頭から再生し直せます。';return}
   lastSample=ms;
   const t=Math.min(step.duration,(ms-start)/1000);
   if(ms-clock>=30||t===step.duration){
     clock=ms;
     try{pose(t===step.duration?Math.max(0,t-.001):t)}
     catch{stop();$('viewHint').textContent='再生できません。無回答で進めます。';return}
     $('clock').textContent=t.toFixed(2)+' / '+step.duration.toFixed(2)+' 秒';
   }
   if(t>=step.duration){endMotion();return}
   raf=requestAnimationFrame(run);
 };
 raf=requestAnimationFrame(run);
}
function readAnswer(){
 const data=new FormData(form);
 return {want:data.get('want')||'',impressions:data.getAll('impression'),reason:String(data.get('reason')||'').trim()};
}
function showDraft(draft){
 form.reset();
 if(!draft||draft.row!==step?.row.id||draft.stage!==step.stage)return;
 for(const node of form.querySelectorAll('[name=want]'))node.checked=node.value===draft.want;
 for(const node of form.querySelectorAll('[name=impression]'))node.checked=draft.impressions.includes(node.value);
 $('reason').value=draft.reason;
}
function record(state){
 const previous=session.answers[step.row.id]??{};
 const last=stagesFor(panel).slice(0,stagesFor(panel).indexOf(step.stage)).reverse().map(k=>previous[k]).find(v=>v?.state==='answered');
 const answer=state==='answered'?readAnswer():{want:'',impressions:[],reason:''};
 const changed=last&&state==='answered'&&(answer.want!==last.want||
   [...answer.impressions].sort().join()!==[...last.impressions].sort().join());
 session.answers[step.row.id]={...previous,[step.stage]:{...answer,state,changed:!!changed,
   viewed:!step.motion||observed,clip:step.clip||'',duration:step.motion&&observed?step.duration:0}};
 session.draft=null;save();return next(true);
}
function setLoading(value){loading=value;$('panel').disabled=value;$('start').disabled=value;$('again').disabled=value;}
function showStep(focus){
 $('observe').hidden=false;$('result').hidden=true;$('start').hidden=true;$('aggregate').hidden=true;
 const first=step.stage===stagesFor(panel)[0];
 $('step').textContent=stageName[step.stage];
 $('progress').textContent='個体 '+step.index+' / '+queue.length+'　·　'+(stagesFor(panel).indexOf(step.stage)+1)+' / '+stagesFor(panel).length+' 段階';
 $('impressionLabel').textContent=first?'第一印象（複数可）':'今の印象（複数可）';
 $('reasonLabel').textContent=first?'そう感じた理由（任意）':'印象が変わった点と、その理由（任意）';
 showDraft(session.draft);$('viewHint').textContent='';
 $('motion').hidden=true;$('clock').textContent='';$('submit').disabled=true;
 $('skip').textContent='無回答で進む';$('choices').disabled=true;
 if(focus)$('step').focus({preventScroll:true});
}
async function next(focus=false){
 stop();
 const stages=stagesFor(panel);
 const pending=queue.flatMap((row,i)=>stages.map(stage=>({row,stage,index:i+1,motion:stage==='idle'||stage==='move'})))
   .find(s=>!session.answers[s.row.id]?.[s.stage]);
 step=pending;observed=false;
 if(!step){await closePlayer();showResults();return}
 setLoading(true);showStep(focus);
 try{
   const row=step.row;
   if(row.buildVersion&&row.buildVersion!==build.version)throw Error('生成器の版が違います');
   if(!player){
     $('reviewStage').replaceChildren();
     player=await frame($('reviewStage'),build,'匿名の個体',false);
   }
   if(lastRow!==row.id){
     report('匿名の個体を生成中');
     result=await player.api.generate(row.input,row);
     lastRow=row.id;
   }
   step.clip=step.motion?(step.stage==='idle'?result.clips.find(c=>c==='Idle'):['Walk','Swim','Crawl','Flight'].find(x=>result.clips.includes(x)))
     :result.clips.includes('Idle')?'Idle':result.clips[0];
   if(!step.clip){
     step.unavailable='unsupported';
     $('viewHint').textContent='この個体はこの動作に対応していません。確認できなかった段階として記録できます。';
     $('skip').textContent='未確認として進む';
   }else{
     pose(0);
     if(step.motion){
       step.duration=Math.max(.1,Number(player.api.state.duration)||4.5);
       $('clock').textContent='0.00 / '+step.duration.toFixed(2)+' 秒';
       $('motion').hidden=false;
       $('play').textContent='▶ 等速で見る';
       $('viewHint').textContent='先頭から等速で見てから回答できます。';
     }
     $('submit').disabled=step.motion;
   }
   report('');
 }catch{
   // Never expose source identifiers or trial variants while answers are blind.
   await closePlayer();step.unavailable='view-error';
   report('この個体は表示できません。未確認として記録できます。');
   $('skip').textContent='未確認として進む';
 }finally{setLoading(false);$('choices').disabled=false;$('rating').disabled=!!step.unavailable;}
}
async function closePlayer(){
 if(player){try{await player.close()}catch{}player=null}
 result=lastRow=null;$('reviewStage').replaceChildren();
}
function table(caption,head,rows){
 const t=el('table');t.append(el('caption',{},caption));
 const h=el('tr');for(const v of head)h.append(el('th',{scope:'col'},v));const top=el('thead');top.append(h);t.append(top);
 const body=el('tbody');for(const r of rows){const tr=el('tr');r.forEach((v,i)=>tr.append(el(i?'td':'th',i?{}:{scope:'row'},String(v))));body.append(tr)}t.append(body);
 return t;
}
function totals(rows,sessions,stage){
 const replies=sessions.flatMap(s=>rows.map(r=>s.answers[r.id]?.[stage])).filter(Boolean);
 const answered=replies.filter(r=>r.state==='answered');
 const denominator=rows.length*sessions.length;
 return [denominator,answered.length,denominator-answered.length,answered.filter(a=>a.want==='yes').length,
   ...Object.keys(impressions).map(v=>answered.filter(a=>a.impressions.includes(v)).length),
   answered.filter(a=>a.changed).length];
}
function showResults(){
 $('observe').hidden=true;$('start').hidden=true;$('aggregate').hidden=true;$('result').hidden=false;report('');
 const rows=study.panels[panel],valid=rows.filter(available),runs=db.sessions.filter(s=>s.panel===panel);
 const dup=rows.filter(r=>r.duplicateOf&&!r.error),failed=rows.filter(r=>r.error);
 $('counts').textContent='入力 '+rows.length+' 件 · 評価対象 '+valid.length+' 件 · 発生失敗 '+failed.length+' 件 · 重複 '+dup.length+' 件 · 回答記録 '+runs.length+' 件';
 $('issueRows').replaceChildren(...[...failed,...dup].map(r=>el('li',{},(r.family||r.group)+' ／ '+r.id+'：'+(r.error||'重複 '+r.duplicateOf))));
 $('issues').hidden=!failed.length&&!dup.length;
 const header=['区分','母数','回答','無回答・未確認','仲間にしたい',...Object.values(impressions),'前段階から変化'];
 const grouped=new Map();
 for(const row of valid){
   const group=({wild:'野生',cross:'交配',fixed:'固定',prototype:'試案'})[row.group]||'その他';
   const k=group+' ／ '+(row.family||'系統不明');
   if(!grouped.has(k))grouped.set(k,[]);
   grouped.get(k).push(row);
 }
 $('totals').replaceChildren(...stagesFor(panel).map(stage=>table(stageName[stage],header,
   [['全体',...totals(valid,runs,stage)],...[...grouped].map(([name,list])=>[name,...totals(list,runs,stage)])])));
 const variants=new Map();
 for(const row of valid)if(row.pair&&row.variant){
   const variant=({before:'基準',after:'変更',reference:'近い体型'})[row.variant]||row.variant;
   const k=row.pair+' ／ '+variant;
   if(!variants.has(k))variants.set(k,[]);
   variants.get(k).push(row);
 }
 const pairRows=[];
 if(panel==='heldPairs'){
   const groupedPairs=new Map();
   for(const row of valid)if(row.pair&&['before','after'].includes(row.variant)){
     const pair=groupedPairs.get(row.pair)||{};
     pair[row.variant]=row;groupedPairs.set(row.pair,pair);
   }
   for(const stage of ['full','move']){
     let complete=0,up=0,down=0,unchanged=0;
     for(const {before,after} of groupedPairs.values())for(const run of runs){
       const a=run.answers[before?.id]?.[stage],b=run.answers[after?.id]?.[stage];
       if(a?.state!=='answered'||b?.state!=='answered')continue;
       complete++;
       if(a.want!=='yes'&&b.want==='yes')up++;
       else if(a.want==='yes'&&b.want!=='yes')down++;
       else unchanged++;
     }
     pairRows.push([stageName[stage],complete,up,down,unchanged]);
   }
 }
 $('pairs').replaceChildren(...(variants.size?[table('版別の回答（回答終了後に表示）',header,
   [...variants].map(([name,list])=>[name,...totals(list,runs,'full')]))]:[]),
   ...(pairRows.length?[table('同じ未見入力での「仲間にしたい」の変化',
     ['段階','両方に回答','いいえ／迷う → はい','はい → いいえ／迷う','そのほかの組'],pairRows)]:[]));
}
async function choose(focus=false){
 stop();step=null;setLoading(true);
 await closePlayer();
 panel=$('panel').value;
 $('panelNote').textContent=descriptions[panel];
 session=db.sessions.find(s=>s.id===db.active[panel])||null;
 queue=session?session.order.map(id=>study.panels[panel].find(r=>r.id===id)):[];
 $('observe').hidden=true;$('result').hidden=true;$('aggregate').hidden=!canAggregate();setLoading(false);
 if(session)return next(focus);
 const count=study.panels[panel].filter(available).length;
 $('start').hidden=!count;
 report(count?count+' 個体を無記名・順不同で見ます。':'このセットには評価できる個体がありません。');
 if(!count&&study.panels[panel].length)showResults();
}
function foreignPair(s){
 return s?.panel==='heldPairs'&&safeText(s.id,80)&&safeText(s.panelIdentity,64)&&
   /^[a-f0-9]{64}$/.test(s.panelIdentity)&&s.panelIdentity!==heldIdentity;
}
function validateSession(s){
 if(!s||!safeText(s.id,80)||!hasPanel(s.panel)||s.panel==='heldPairs'&&s.panelIdentity!==heldIdentity||
   !safeText(s.started,64)||!Array.isArray(s.order)||
   !s.answers||Array.isArray(s.answers)||typeof s.answers!=='object')return null;
 const ids=study.panels[s.panel].filter(available).map(r=>r.id);
 if(s.order.length!==ids.length||new Set(s.order).size!==ids.length||s.order.some(id=>!ids.includes(id)))return null;
 const allowed=stagesFor(s.panel),answerRows=[];
 for(const [id,values] of Object.entries(s.answers)){
   if(!ids.includes(id)||!values||typeof values!=='object')return null;
   const result=[];
   for(const [stage,a] of Object.entries(values)){
     if(!allowed.includes(stage)||!a||!reasons.has(a.state)||!safeText(a.reason,1000)||!Array.isArray(a.impressions)||
       a.impressions.some(v=>!own(impressions,v))||new Set(a.impressions).size!==a.impressions.length||
       (a.state==='answered'?(!replies.has(a.want)||!a.impressions.length):a.want!==''))return null;
     result.push([stage,{state:a.state,want:a.want,impressions:a.impressions,reason:a.reason,changed:a.changed===true,
       viewed:a.viewed===true,clip:safeText(a.clip,64)?a.clip:'',duration:Number.isFinite(a.duration)&&a.duration>=0?a.duration:0}]);
   }
   answerRows.push([id,plain(result)]);
 }
 let draft=null;
 const d=s.draft;
 if(d&&ids.includes(d.row)&&allowed.includes(d.stage)&&(d.want===''||replies.has(d.want))&&Array.isArray(d.impressions)&&
   d.impressions.every(v=>own(impressions,v))&&safeText(d.reason,1000))draft={row:d.row,stage:d.stage,want:d.want,impressions:d.impressions,reason:d.reason};
 return {id:s.id,panel:s.panel,...(s.panel==='heldPairs'?{panelIdentity:heldIdentity}:{}),
   started:s.started,order:s.order,answers:plain(answerRows),draft};
}
$('panel').onchange=()=>{if(!loading)void choose(true)};
$('start').onclick=$('again').onclick=()=>{
 if(loading)return;
 start();
 queue=session.order.map(id=>study.panels[panel].find(r=>r.id===id));
 void next(true);
};
$('aggregate').onclick=()=>{if(!loading&&canAggregate())showResults()};
$('play').onclick=beginMotion;
$('skip').onclick=()=>{if(!loading&&step)void record(step.unavailable||'skipped')};
form.onsubmit=e=>{
 e.preventDefault();
 if(loading||!step||step.unavailable||step.motion&&!observed)return;
 const a=readAnswer();
 if(!replies.has(a.want)||!a.impressions.length){
   $('viewHint').textContent='「仲間にしたい？」と印象の両方を選んでください。';return;
 }
 void record('answered');
};
form.oninput=e=>{
 if(!step||loading)return;
 if(e.target.name==='impression'&&e.target.checked){
   if(e.target.value==='none')for(const box of form.querySelectorAll('[name=impression]:not([value=none])'))box.checked=false;
   else form.querySelector('[name=impression][value=none]').checked=false;
 }
 session.draft={row:step.row.id,stage:step.stage,...readAnswer()};save();
};
$('export').onclick=()=>download('monsters-review.json',{schema:1,identity,sessions:[...db.sessions,...db.archived]});
$('import').onchange=async e=>{
 try{
   if(loading||!e.target.files[0]||e.target.files[0].size>5_000_000)throw Error();
   const data=JSON.parse(await e.target.files[0].text());
   if(data.schema!==1||data.identity!==identity||!Array.isArray(data.sessions)||data.sessions.length>300)throw Error();
   const merged=new Map(db.sessions.map(s=>[s.id,s]));
   const archived=new Map(db.archived.map(s=>[s.id,s]));
   for(const item of data.sessions){
     const clean=validateSession(item);
     if(!clean){
       // Adopt current inputs only. Keep future/older pair records as an
       // exportable backup rather than misclassifying or discarding them.
       if(!foreignPair(item)||merged.has(item.id))throw Error();
       const old=archived.get(item.id);
       if(old&&JSON.stringify(old)!==JSON.stringify(item))throw Error();
       archived.set(item.id,item);continue;
     }
     archived.delete(clean.id);
     const old=merged.get(clean.id);
     if(old&&JSON.stringify(validateSession(old))!==JSON.stringify(clean))throw Error();
     merged.set(clean.id,clean);
   }
   if(merged.size+archived.size>300)throw Error();
   db.sessions=[...merged.values()];db.archived=[...archived.values()];save();
   if(!$('result').hidden)showResults();else $('aggregate').hidden=!canAggregate();
   $('saveStatus').textContent='照合できた回答を集計に追加しました。';
 }catch{$('saveStatus').textContent='同じ版の回答ではないか、既存の回答と競合したため追加していません。'}
 finally{e.target.value=''}
};

try{
 const builds=await assets(), old=[builds.baseline,...(builds.archives||[])].filter(x=>x?.study&&x.deck);
 const asked=new URLSearchParams(location.search).get('version');
 build=asked?[builds.current,...old].find(x=>x.version===asked):builds.current;
 if(!build)throw Error('この評価版は未記録です');
 if(old.length){
   const selector=$('reviewBuild');selector.replaceChildren(new Option('現行の評価',builds.current.version),
    ...old.map(x=>new Option('以前の評価 '+x.version,x.version)));
   selector.value=build.version;$('reviewBuildRow').hidden=false;
   selector.onchange=()=>{const url=new URL(location.href);
    if(selector.value===builds.current.version)url.searchParams.delete('version');else url.searchParams.set('version',selector.value);
    location.assign(url)};
 }
 const deck=await fetch(build.deck||'study.json',{cache:'no-cache'});
 if(!deck.ok)throw Error('評価入力が見つからない');
 study=await deck.json();
 if(!build?.study||study.schema!==1||study.buildVersion&&study.buildVersion!==build.version||
   basePanels.some(k=>!Array.isArray(study.panels?.[k])))throw Error();
 for(const rows of Object.values(study.panels)){
   if(rows.some(r=>!safeText(r.id,96)||!r.id||['__proto__','constructor','prototype'].includes(r.id)||!r.error&&!r.input)||
     new Set(rows.map(r=>r.id)).size!==rows.length)throw Error();
 }
 // Preserve the four original panels' saved answers when an optional
 // panel is added. The optional panel has its own additional identity.
 const originals=plain(Object.entries(study.panels).filter(([k])=>basePanels.includes(k)));
 identity=await digest([build.version,originals]);
 if(hasPanel('heldPairs'))heldIdentity=await digest([build.version,study.panels.heldPairs]);
 const heldOption=$('panel').querySelector('[value=heldPairs]');
 heldOption.hidden=heldOption.disabled=!heldIdentity;
 key=KEY+':'+identity;
 const stored=readLocal(key);
 if(stored&&Array.isArray(stored.sessions)){
   for(const s of [...stored.sessions,...(Array.isArray(stored.archived)?stored.archived:[])]){
     const clean=validateSession(s);
     if(clean)db.sessions.push(clean);
     else if(foreignPair(s))db.archived.push(s);
   }
   db.active=stored.active||{};
 }
 $('panel').value=hasPanel(stored?.selected)?stored.selected:'survey';
 $('panel').addEventListener('change',()=>{db.selected=$('panel').value;save()});
 $('import').disabled=false;$('export').disabled=!(db.sessions.length||db.archived.length);
 await choose();
}catch{report('この公開版の生成器と評価入力を照合できません。別の版を同じ個体として表示しません。');}
