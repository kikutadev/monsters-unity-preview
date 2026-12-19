// The gallery owns generation. Direction only sends a sampled pose for the current specimen.
window.openDirectionWorkbench = ({target=null,entry=null,readOnly=false,onClose,onBrowse,onSave,onReady,...initial}) => {
  if(stage.classList.contains("directing")||!displayed||state.busy||!state.duration)return null;
  pause();
  const duration=Math.round(state.duration*1e6),us=Math.max(0,Math.min(duration,entry?.us??initial.time??Math.round(state.time*1e6)));
  const camera=()=>({yaw:+$("yaw").value,pitch:+$("pitch").value,zoom:+$("zoom").value,
    panX:0,panY:0,follow:$("follow").checked,inspect:$("inspect").value,kind:$("kind").value});
  const {input,dna,parentADna,parentBDna}=displayed;
  const source={input,dna,parentADna,parentBDna,clip:state.clip,build:catalog.version,
    direction:$("direction").value,cue:$("cue").value,coast:$("coast").checked,
    gait:$("gait").value,repeatTurn:$("repeatTurn").checked,
    baseUs:initial.baseUs??Math.max(0,Math.round((state.elapsed-state.time)/state.duration)*duration)};
  let currentBase=entry?.baseUs??source.baseUs, requestedEntry=entry, availableEntry=entry;
  const shared=$("allInstructions"),sharedHome=shared.parentNode;
  let prepared=false,hasTarget=entry!=null||typeof target==="string";
  const cameraView=entry?.view?{...camera(),...entry.view}:camera();
  const start=Math.round(state.loopStart*1e6),end=Math.round(state.loopEnd*1e6);
  const repeat=0<=start&&start<end&&end<=duration?{start,end}:{start:0,end:duration};
  const s={duration,us,...repeat,repeat,speed:+$("speed").value,playing:false,
    selected:entry?.part??target??"",active:"",loop:true,cycle:["Walk","Swim"].includes(state.clip),
    mode:"view",axis:"all",rotate:false,trail:hasTarget,ghosts:false,body:false,inkSpeed:false,
    guides:true,compare:"original",view:cameraView,frame:{points:[]},doc:{start:0,end:duration,cycle:false,items:[]}};
  const hints={view:"部位を選択 · 空白をドラッグで回転",pose:"選んだ部位の点をドラッグ",path:"実測の線をつまむか、なぞって描き直す",time:"下の部位行の印を左右に移動"};
  const types={key:"姿勢",path:"軌道",pin:"接地",hold:"保持",note:"メモ"};
  const nodes=[], controller=new AbortController(), signal=controller.signal;
  function panel(id,html=""){
    const el=document.createElement("div");el.id=id;el.innerHTML=html;
    stage.append(el);nodes.push(el);return el;
  }
  const buttons=map=>Object.entries(map).map(([id,label])=>'<button id="d'+id+'">'+label+'</button>').join("");
  const line=map=>'<div class="dLine">'+buttons(map)+'</div>';
  const options=list=>list.map(t=>'<option>'+t+'</option>').join("");
  stage.classList.add("directing");
  panel("dTop",'<strong id="dWorkbenchTitle">モーション指導</strong>'+buttons({Exit:"個体・動作",Toggle:"対象と指示",Camera:"視点",More:"その他",Name:"",Original:"元の動き",Proposal:"指示案",Ghost:"重ねる",Watch:"等速で見る",Undo:"取り消す",Redo:"やり直す"})+
    '<span id="dStatus" role="status"></span>');
  panel("dViews",buttons({Side:"横",Front:"正面",Above:"上",Free:"自由",Reset:"全身",Follow:"追従",Guides:"補助表示"})+'<span id="dHint"></span>');
  const surface=panel("dSurface"),detail=panel("dDetail",
    '<header class="objectHeader">'+buttons({Close:"パネルを閉じる"})+
    '<label>対象<select id="dPart" aria-label="指示する部位"></select></label><span id="dTargetTime"></span>'+buttons({ClearSelection:"選択解除"})+'</header><p id="dInfo"></p>'+
    '<div id="dChoosePrompt"><p>気になる部位を3D画面で選ぶと、その部位への指示が出ます。</p>'+buttons({FullTarget:"全身を選ぶ"})+'</div>'+
    '<section id="dNoteTools"><label for="dText" class="sr">この対象への指示</label><textarea id="dText" placeholder="この部位をどう動かしたい？" rows="2"></textarea>'+
    line({Instant:"この瞬間",Range:"再生区間",NewNote:"＋ 別のメモ"})+
    '<details id="dIntent"><summary>補足を付ける</summary><div class="dLine"><select aria-label="分類" id="dKind"><option value="">指定しない</option>'+options(["直す","残す","判断保留"])+'</select><select aria-label="対象範囲" id="dScope">'+options(["この個体","同じ体型にも","この動作全般にも"])+'</select></div></details>'+
    line({Recall:"記録視点へ"})+'<p id="dSavedView"></p><div id="dScreenMark"></div></section>'+
    '<section id="dObjectActions"><h3>この対象に指示する</h3>'+line({PoseAction:"姿勢を実演",PathAction:"軌道を描き直す"})+
    line({TimeAction:"タイミングを指定",FinishTool:"操作を終える"})+
    '<div id="dPoseTools">'+line({Move:"移動",Rotate:"回転"})+
    '<select id="dAxis" aria-label="操作軸"><option value="all">画面に沿って移動</option><option value="x">前後 X</option><option value="y">上下 Y</option><option value="z">左右 Z</option></select>'+
    line({Left:"←",Up:"↑",Down:"↓",Right:"→"})+buttons({Key:"ここに姿勢の印を置く"})+'</div>'+
    '<details id="dLock"><summary>接地・姿勢の固定</summary><div class="dLine"><label>開始（秒）<input type="number" step=".001" id="dFrom"></label><label>終了（秒）<input type="number" step=".001" id="dTo"></label></div>'+
    line({Pin:"接地を守る",Hold:"ここで保つ"})+'</details>'+
    '<div id="dPathTools">'+buttons({Ink:"描いた速さを使う"})+'</div></section>'+
    '<section><h3>動きの観察</h3><p class="curveLegend"><span>水色破線：元の軌道</span> <span>緑実線：指示案</span></p>'+line({Trail:"軌跡",Ghosts:"残像",Body:"胴体基準"})+'</section>'+
    '<section id="dThisDraft"><strong id="dCount"></strong><div id="dList"></div>'+line({Mute:"一時停止",Delete:"選択を削除"})+
    '<details><summary>この案の管理</summary>'+buttons({Previous:"前の案に戻る",ClearPart:"この部位の指示を削除",Clear:"この案を全消去"})+'</details></section>');
  detail.append(shared);
  const openDetails=()=>detail.classList.add("open");
  if(!matchMedia("(max-height:560px)").matches)openDetails();
  const bottom=panel("dTime"), toast=panel("dToast");toast.hidden=true;
  const name=state.specimen+" ／ "+$("clip").selectedOptions[0].text;
  $("dName").textContent=name;
  let presentation,overlay,timeline,store,seq=0,accepted=0,closed=false,raf,last,toastId,scheduled=false;
  let frames=[],sampleId=0,sampleKey="",preview=null,previewBase,previewSamples,watch,rangeNote=false,armPending=false;
  let undo=[],redo=[],revision=0,listed,listedActive,bounds="",pendingKey=null;
  let noteAnchor=null,typing=false,composing=false;
  const curves=window.directionCurves, clone=structuredClone;
  const joint=(id=s.selected)=>s.frame.points.find(p=>p.id===id);
  const current=()=>s.doc.items.find(e=>e.id===s.active)||(availableEntry?.id===s.active?availableEntry:null);
  const owned=()=>s.doc.items.find(e=>e.id===s.active);
  const editable=()=>hasTarget&&!readOnly&&!!store&&!requestedEntry;
  const seconds=t=>+(t/1e6).toFixed(6);
  const api={s,update,seek,select,commit,message,restore,key,path,samples:()=>frames,hasTarget:()=>hasTarget,canEdit:editable,
    status:text=>$("dStatus").textContent=text,
    pick:(seq,u,v)=>send("PickDirection",JSON.stringify({seq,u,v})),
    previewPath(samples){previewSamples=samples;sampleKey="";sample();},
    preview(delta){
      if(!editable())return;
      if(!preview)previewBase=joint();
      preview=delta?makeKey(delta,previewBase):null;
      if(preview)s.compare="proposal";
      request();
    }};
  function message(text){
    toast.textContent=text;toast.hidden=false;clearTimeout(toastId);
    toastId=setTimeout(()=>toast.hidden=true,5500);
  }
  function choose(text,choices){
    const box=document.createElement("dialog");box.className="dDialog";
    const p=document.createElement("p");p.textContent=text;box.append(p);
    for(const [title,action] of Object.entries(choices)){
      const b=document.createElement("button");b.textContent=title;
      b.onclick=()=>{box.close();action?.()};box.append(b);
    }
    box.onclose=()=>box.remove();stage.append(box);box.showModal();
  }
  function showNote(e){
    noteAnchor=e?.type==="note"?e:null;typing=false;composing=false;
    $("dText").value=noteAnchor?.text??"";
    $("dKind").value=noteAnchor?.kind??"";$("dScope").value=noteAnchor?.scope??"この個体";
    rangeNote=!!noteAnchor&&noteAnchor.us!==noteAnchor.end;
  }
  function restore(data,base){
    revision++;s.doc=data.doc;
    if(!prepared){
      prepared=true;
      if(requestedEntry&&s.doc.items.some(e=>e.id===requestedEntry.id))showEntry(requestedEntry,false);
      if(!entry&&Number.isFinite(base))currentBase=initial.baseUs??base;
    }else if(requestedEntry&&s.doc.items.some(e=>e.id===requestedEntry.id)){
      showEntry(requestedEntry,false);
    }else if(document.activeElement!==$("dText")&&!composing&&current()?.type==="note"){
      showNote(current());
    }
    render();request();
  }
  function change(doc,noteInput=false){
    s.doc=doc;revision++;s.playing=false;if(!noteInput)s.compare="proposal";
    if(!current())s.active="";
    if(!noteInput)showNote(current());
    store.save();onSave?.();render();if(!noteInput)request();
  }
  function commit(doc){
    if(!editable())return;
    if(s.frame.reason && (doc.warp||doc.items.some(e=>e.type!=="note")))return message(s.frame.reason);
    undo.push(s.doc);if(undo.length>100)undo.shift();redo=[];change(doc);
  }
  function update(patch){
    if(patch.playing===false && s.playing && s.frame.us!=null){
      s.us=s.frame.us;
      if(accepted!==seq)request();
    }
    if(patch.playing)last=performance.now();
    Object.assign(s,patch);render();
    if(["view","compare","us","guides"].some(k=>k in patch))request();
    else sample();
  }
  function seek(us){
    const t=Math.max(0,Math.min(duration,Math.round(us)));
    s.playing=false;update({us:t});
  }
  function clearTarget(){
    flushComposition();overlay.cancel();hasTarget=false;s.selected="";s.active="";
    s.mode="view";s.rotate=false;s.trail=false;preview=null;armPending=false;
    requestedEntry=null;availableEntry=null;showNote(null);render();request();
  }
  function select(part,id=""){
    if(part==="__unselected"){clearTarget();return;}
    const changed=!hasTarget||part!==s.selected;
    if(changed){flushComposition();overlay.cancel();s.mode="view";s.trail=true;preview=null;armPending=false;}
    hasTarget=true;
    s.selected=part||"";s.active=id||"";s.playing=false;presentation?.picked();
    if(!joint()?.rotatable)s.rotate=false;
    const e=current();
    if(e){showEntry(e,false);return;}
    requestedEntry=null;availableEntry=null;showNote(null);render();
  }
  function showEntry(raw,scroll=true){
    overlay.cancel();s.mode="view";s.playing=false;hasTarget=true;s.trail=true;
    const stored=s.doc.items.find(e=>e.id===raw.id),e=stored||raw;
    requestedEntry=stored||raw.type==="warp"?null:raw;
    availableEntry=stored?null:e;s.active=e.id;s.selected=e.part||"";
    if(e.part&&!Array.from($("dPart").options).some(o=>o.value===e.part))$("dPart").add(new Option(e.label||e.part,e.part));
    showNote(e);currentBase=e.baseUs??source.baseUs;
    if(e.view)s.view={...s.view,...clone(e.view)};
    // A point can lie anywhere on the timeline without changing the loop.
    // A recorded range, unlike a single mark, is also a playback instruction.
    if(e.end>e.us){s.start=Math.max(0,e.us);s.end=Math.min(duration,e.end);}
    if(e.type!=="note"&&(s.doc.items.includes(e)||(e.type==="warp"&&s.doc.warp?.length)))s.compare="proposal";
    if(scroll){openDetails();detail.scrollTop=0;}
    update({us:Math.max(0,Math.min(e.us,duration))});sampleKey="";
  }
  function item(type,us,end=us){
    return {type,us,end,id:crypto.randomUUID(),part:s.selected,label:joint()?.label||"全身",enabled:true,baseUs:currentBase,view:clone(s.view)};
  }
  function put(e,remove=()=>false){
    if(!editable())return;
    const doc=clone(s.doc);
    if(e.type!=="note"){
      // The automatic repeat window is for observation, not an edit constraint.
      // A range chosen by the author still defines the initial edit window.
      const authorRange=s.start!==s.repeat.start||s.end!==s.repeat.end;
      if(authorRange&&!doc.items.some(a=>a.type!=="note")&&!doc.cycle){doc.start=s.start;doc.end=s.end}
      if(e.us<doc.start||e.end>doc.end)return message("指定が編集範囲の外です。下の編集範囲を広げてください。");
      if(!doc.cycle&&e.type==="key"&&(e.us===doc.start||e.us===doc.end)){
        if(e.us===0||e.us===duration)return message("端では元の姿に戻ります。少し内側に印を置いてください。");
        if(!confirm("範囲の端では元の姿に戻ります。編集範囲を前後に広げますか？"))return;
        doc.start=Math.max(0,doc.start-80000);doc.end=Math.min(duration,doc.end+80000);
      }
    }
    doc.items=doc.items.filter(a=>a.id!==e.id&&!remove(a));doc.items.push(e);s.active=e.id;commit(doc);
  }
  function makeKey(delta,p){
    const old=s.compare==="original"?null:curves.evaluate(s.doc,s.us).find(a=>a.id===s.selected);
    const e=item("key",s.us);
    for(const k of "xyz")e[k]=p[k]-p["o"+k]+(delta[k]||0);
    Object.assign(e,curves.rotation(delta,old));
    const prior=s.doc.items.find(a=>a.part===s.selected&&a.type==="key"&&a.us===s.us);
    if(prior)e.id=prior.id;
    return e;
  }
  function key(delta){
    if(!editable()||!joint()?.editable||s.frame.reason)return;
    const e=preview||makeKey(delta,joint());preview=null;
    if(s.playing||s.us!==s.frame.us){request();return message("停止して表示された姿勢で指定してください")}
    if(s.doc.items.some(a=>a.enabled&&a.part===e.part&&["hold","pin"].includes(a.type)&&a.us<=s.us&&s.us<=a.end)){
      request();return message("この部位は固定中です。固定の区間を変更してください。");
    }
    pendingKey=e;put(e);if(current()?.id!==e.id){pendingKey=null;request()}
  }
  function path(samples){
    if(!editable())return;
    const e={...item("path",s.start,s.end),samples};
    const overlap=a=>a.part===e.part&&a.us<=e.end&&a.end>=e.us;
    const replace=a=>overlap(a)&&a.type==="path";
    const keys=s.doc.items.filter(a=>overlap(a)&&a.type==="key");
    if(keys.length)choose("この軌道には "+keys.map(a=>seconds(a.us)+"秒").join("、")+" の印があります。",{
      "印を通す":()=>put(e,replace),"範囲内の印を置き換える":()=>put(e,a=>replace(a)||keys.some(k=>k.id===a.id)),"戻る":null});
    else put(e,replace);
  }
  function lock(type){
    const p=joint(),a=Math.round(+$("dFrom").value*1e6),b=Math.round(+$("dTo").value*1e6);
    if(!(0<=a&&a<b&&b<=duration))return message("開始と終了を動作内で指定してください");
    if(!p?.editable||type==="pin"&&!p.pinnable)return;
    if(s.us<a||s.us>b)return message("固定区間内の姿勢を選んでください");
    if(s.us!==s.frame.us||s.playing)return message("固定したい姿勢で止めてください");
    const e=item(type,a,b),prior=current();
    if(type==="hold")e.us=s.us;
    if(e.us===b)return message("保持の終了を現在時刻より後にしてください");
    if(prior?.type===type&&prior.part===e.part)e.id=prior.id;
    if(s.doc.items.some(i=>i.part===e.part&&i.id!==e.id&&i.enabled&&["pin","hold","key"].includes(i.type)&&i.us<=b&&i.end>=e.us))
      return message(p.label+" の印か固定が区間に重なっています");
    const c=joint(s.frame.chest);
    e.body=type==="hold"&&s.body&&!!c;
    for(const k of "xyz")e[k]=p[k]-(e.body?c["o"+k]:0);
    Object.assign(e,curves.rotation(curves.evaluate(s.doc,s.us).find(a=>a.id===e.part)));
    put(e);
  }
  function sample(){
    if(closed||!s.frame.seq||!(s.trail||s.ghosts||s.mode==="path"))return;
    const k=[revision,s.start,s.end,currentBase].join();
    if(k===sampleKey)return;
    sampleKey=k;
    const doc=previewSamples?{...s.doc,items:[...s.doc.items.filter(a=>a.type!=="path"||a.part!==s.selected),
      {...item("path",s.start,s.end),samples:previewSamples}]}:s.doc;
    const count=Math.min(95,Math.max(1,Math.ceil((s.end-s.start)/33333)));
    const times=Array.from({length:count+1},(_,i)=>s.start+Math.round((s.end-s.start)*i/count));
    const id=++sampleId;
    window.onLFSamples=result=>{
      if(closed||result.seq!==id)return;
      frames=result.frames.map((f,i)=>({...f,us:times[i]}));overlay.render();
      if(armPending&&s.mode==="path"){
        armPending=false;
        if(!overlay.armPath?.())message("選択区間の軌道を取得できません。");
      }
    };
    queueMicrotask(()=>{
      if(!closed&&id===sampleId)send("SampleDirection",JSON.stringify({seq:id,frames:times.map(t=>({
        us:curves.sourceTime(doc,t),baseUs:currentBase,edits:curves.evaluate(doc,t)}))}));
    });
  }
  function request(){
    if(closed||scheduled)return;
    scheduled=true;
    queueMicrotask(()=>{
      scheduled=false;if(closed)return;
      const {yaw,pitch,zoom,follow,panX,panY}=s.view;
      const r=surface.getBoundingClientRect(),scale=Math.min(1,Math.max(1,r.width/Math.max(r.height,1))/1.4);
      send("SetView",[yaw,pitch,Math.max(.5,zoom*scale)].join(","));send("SetFollow",follow?"1":"0");
      const orig=s.compare==="original";
      const edits=orig?[]:curves.evaluate(s.doc,s.us).filter(e=>!preview||e.id!==preview.part);
      if(preview)edits.push({...preview,id:preview.part});
      const time=s.us,token=++seq;
      window.onLFDirection=frame=>{
        if(closed||frame.seq!==token)return;
        accepted=token;frame.us=time;s.frame=frame;
        const first=!store;
        if(first){
          store=window.directionStore(api,source);
          $("dPart").replaceChildren(new Option("部位を選ぶ","__unselected"),new Option("全身",""),...frame.points.map(p=>new Option(p.label+(p.editable?"":" ・観察"),p.id)));
          store.load();
          if(entry&&!prepared)showEntry(entry);
          if(initial.candidates?.length)overlay.setCandidates?.(initial.candidates);
        }
        if(pendingKey&&current()===pendingKey&&s.us===pendingKey.us&&s.compare!=="original"){
          const e=pendingKey,p=joint(e.part);pendingKey=null;
          if(p?.limited){
            const pins=s.doc.items.filter(i=>i.type==="pin"&&i.enabled&&i.us<=time&&time<=i.end);
            const cause=pins.length?pins.map(i=>i.label).join("・")+"を固定中です。":"";
            const replace=patch=>{
              const doc=clone(s.doc);
              Object.assign(doc.items.find(i=>i.id===e.id),patch);change(doc);
            };
            const actual={x:p.x,y:p.y,z:p.z};
            const actions={"希望だけ記録":()=>replace({wish:true,actual}),"取り消す":()=>historyStep(undo,redo)};
            if(Math.hypot(e.qx,e.qy,e.qz)<.00001)actions["届く位置を採用"]=()=>replace({x:p.x-p.ox,y:p.y-p.oy,z:p.z-p.oz,actual});
            choose(cause+p.label+"の希望が骨の長さ・可動域を超えています。中空の印が希望位置です。",actions);
          }
        }
        render();sample();
        if(first)onReady?.();
      };
      send("DirectPose",JSON.stringify({seq:token,us:orig?time:curves.sourceTime(s.doc,time),
        baseUs:currentBase,panX,panY,ghost:s.compare==="ghost"||!!preview,edits}));
    });
  }
  function tick(now){
    if(closed)return;
    if(s.playing&&accepted===seq){
      let t=s.us+Math.round(Math.min(150,now-last)*1000*s.speed);
      if(t>s.end||t<s.start){
        if(s.loop)t=s.start+((t-s.start)%(s.end-s.start)+(s.end-s.start))%(s.end-s.start);
        else{t=s.speed>0?s.end:s.start;s.playing=false}
      }
      s.us=t;last=now;request();
      if(!s.playing&&watch)stopWatch();
    }
    raf=requestAnimationFrame(tick);
  }
  function stopWatch(){
    if(!watch)return;
    const old=watch;watch=null;update({...old,playing:false});
  }
  function historyStep(stack,other){
    if(!editable()||!stack.length)return;
    other.push(s.doc);change(stack.pop());
  }
  function render(){
    if(closed)return;
    const p=joint(),e=current(),pose=s.mode==="pose",moving=editable()&&!!p?.editable&&!s.frame.reason;
    const flags={PoseAction:pose,PathAction:s.mode==="path",TimeAction:s.mode==="time",
      Original:s.compare==="original",Proposal:s.compare==="proposal",Ghost:s.compare==="ghost",
      Watch:!!watch,Guides:s.guides,Follow:s.view.follow,Ink:s.inkSpeed,Trail:s.trail,Ghosts:s.ghosts,Body:s.body,
      Rotate:s.rotate,Move:!s.rotate,Range:rangeNote,Instant:!rangeNote};
    for(const [id,on] of Object.entries(flags))$("d"+id).setAttribute("aria-pressed",String(on));
    $("dHint").textContent=hints[s.mode];
    $("dText").disabled=!store||!!requestedEntry;$("dText").readOnly=!editable();
    $("dTargetTime").textContent=(s.us/1e6).toFixed(2)+" 秒";
    $("dPart").value=hasTarget?s.selected:"__unselected";$("dAxis").value=s.axis;
    $("dChoosePrompt").hidden=hasTarget;$("dClearSelection").hidden=!hasTarget;
    $("dNoteTools").hidden=!hasTarget;$("dThisDraft").hidden=!s.doc.items.length;
    $("dInfo").textContent=s.frame.reason||(p?
      (p.editable?(p.rotatable?"移動・回転":"移動"):"観察・メモ")+
      (p.pinnable?" ／ "+({"-1":"接触不明","0":"空中","1":"接地中"}[p.contact]):"")+
      (p.limited?" ／ 希望位置に届きません":""):hasTarget?"全身の指示":"");
    $("dPoseAction").hidden=!moving;$("dPathAction").hidden=!moving;
    $("dTimeAction").hidden=!editable()||!!s.frame.reason;
    $("dObjectActions").hidden=!editable()||(!moving&&!!s.frame.reason);
    $("dFinishTool").hidden=s.mode==="view";
    $("dPoseTools").hidden=!pose||!moving;$("dRotate").disabled=!p?.rotatable;
    $("dLock").hidden=!moving;$("dPin").hidden=!p?.pinnable;
    $("dPathTools").hidden=s.mode!=="path";
    $("dNewNote").hidden=!editable()||!noteAnchor;
    $("dRecall").hidden=!e?.view;
    $("dSavedView").textContent=e?.view?"記録視点： "+e.view.yaw+"° ／ 俯角 "+e.view.pitch+"° ／ "+e.view.zoom+"×":"";
    $("dIntent").hidden=!editable();
    $("dInstant").disabled=$("dRange").disabled=!editable();
    $("dUndo").disabled=!editable()||!undo.length;$("dRedo").disabled=!editable()||!redo.length;
    $("dMute").disabled=$("dDelete").disabled=!editable()||!owned();$("dMute").textContent=e?.enabled===false?"有効にする":"一時停止";
    $("dWatch").textContent=watch?"元の表示へ":"等速で見る";
    const key=[s.start,s.end,s.active,s.selected].join();
    if(bounds!==key){
      bounds=key;
      const lock=e&&["pin","hold"].includes(e.type);
      $("dFrom").value=seconds(lock?e.us:s.start);$("dTo").value=seconds(lock?e.end:s.end);
    }
    if(listed!==s.doc||listedActive!==s.active){
      listed=s.doc;listedActive=s.active;
      const wishes=s.doc.items.filter(a=>a.wish).length;
      $("dCount").textContent="指導 "+s.doc.items.length+"件"+(wishes?" ／ 希望のみ "+wishes+"件":"");
      $("dList").replaceChildren(...[...s.doc.items].sort((a,b)=>a.us-b.us).map(a=>{
        const b=document.createElement("button");b.textContent=(a.enabled?"":"休止 ｜ ")+seconds(a.us)+"秒　"+a.label+"・"+(a.kind||types[a.type])+
          (a.wish?"（希望のみ）":"")+(a.text?"　"+a.text:"");
        b.setAttribute("aria-pressed",String(e===a));b.onclick=()=>select(a.part,a.id);return b;
      }));
    }
    const mark=e?.mark;
    $("dScreenMark").hidden=!mark;
    if(screenMarks)screenMarks.show(mark??null,mark?{part:s.selected,label:p?.label,from:e.us,to:e.end,frame:s.frame,view:s.view,
      restoreView:shot=>update({view:{...s.view,...shot},us:e.us,playing:false}),visible:!s.playing&&s.us>=e.us&&s.us<=e.end}:null);
    timeline?.render();overlay?.render();presentation?.render();
  }
  function act(id,fn){$("d"+id).onclick=fn}
  function view(patch){update({view:{...s.view,...patch}})}
  function tool(mode){
    if(mode!=="view"&&!editable())return;
    armPending=false;overlay.cancel();update({mode,guides:true,playing:false});
  }
  act("FullTarget",()=>select(""));
  act("ClearSelection",clearTarget);
  act("PoseAction",()=>tool("pose"));
  act("PathAction",()=>{
    tool("path");
    if(!overlay.armPath?.()){
      armPending=true;sampleKey="";sample();message("選択区間の軌道を取得しています。");
    }
  });
  act("TimeAction",()=>{tool("time");message(s.selected?"下の部位行の印を選んで時刻を変えます。":"下の時間配分で全身の間を調整できます。");});
  act("FinishTool",()=>tool("view"));
  for(const [id,compare] of Object.entries({Original:"original",Proposal:"proposal",Ghost:"ghost"}))act(id,()=>update({compare}));
  for(const [id,k] of Object.entries({Guides:"guides",Trail:"trail",Ghosts:"ghosts",Body:"body",Ink:"inkSpeed"}))act(id,()=>update({[k]:!s[k]}));
  for(const [id,yaw,pitch] of [["Side",0,0],["Front",-90,0],["Above",0,89.99],["Free",-22,12]])act(id,()=>view({yaw,pitch}));
  act("Reset",()=>view({yaw:-22,pitch:12,zoom:1.35,panX:0,panY:0}));
  act("Follow",()=>view({follow:!s.view.follow}));
  act("Watch",()=>{
    if(watch)return stopWatch();
    const {us,start,end,speed,loop,guides,view}=s;
    watch={us,start,end,speed,loop,guides,view};
    const from=Math.max(0,start-200000);
    update({us:from,start:from,end:Math.min(duration,end+200000),guides:false,speed:1,loop:false,playing:true});
  });
  act("Undo",()=>historyStep(undo,redo));act("Redo",()=>historyStep(redo,undo));
  act("More",()=>choose(name,{
    "重ねる":()=>$("dGhost").click(),"等速で見る":()=>$("dWatch").click(),
    "取り消す":()=>$("dUndo").click(),"やり直す":()=>$("dRedo").click(),
    "指示一覧":()=>{openDetails();detail.scrollTop+=shared.getBoundingClientRect().top-detail.getBoundingClientRect().top;},
    "元の動きのURL":copyOriginalUrl,"閉じる":null
  }));
  act("Camera",()=>$("dViews").classList.toggle("compactOpen"));
  act("Toggle",()=>detail.classList.toggle("open"));act("Close",()=>detail.classList.remove("open"));
  act("Name",()=>{
    const parent=p=>p?.recipe ? p.recipe+"（seed "+p.seed+"）" : "保存済みの親";
    const fields=[name,parent(input.a)];
    if(input.cross)fields.push(parent(input.b),"交配seed "+input.crossSeed,"候補 "+(input.candidate+1));
    fields.push("体格 "+input.size,"成熟 "+input.maturity);
    choose(fields.join("　／　"),{"閉じる":null});
  });
  $("dPart").onchange=()=>{s.rotate=false;select($("dPart").value)};
  $("dAxis").onchange=()=>update({axis:$("dAxis").value});
  act("Rotate",()=>update({rotate:true}));act("Move",()=>update({rotate:false}));
  act("Key",()=>key({}));act("Pin",()=>lock("pin"));act("Hold",()=>lock("hold"));
  for(const [id,x,y] of [["Left",-1,0],["Right",1,0],["Up",0,1],["Down",0,-1]])act(id,()=>{
    const {right:r,up:u}=s.frame,delta={};
    if(s.rotate){
      const axis=x?u:r,n=Math.hypot(axis.x,axis.y,axis.z);
      for(const k of "xyz")delta["q"+k]=axis[k]/n*Math.sin(.025)*(x||-y);
      delta.qw=Math.cos(.025);
    }else for(const k of "xyz")delta[k]=s.axis==="all"||s.axis===k?(x*r[k]+y*u[k])*.003:0;
    key(delta);
  });
  // Each input reaches storage before focus changes, including IME preedit. Never rewrite
  // the active textarea while typing: that would move the caret or cancel composition.
  function writeNote(){
    if(!editable())return;
    const text=$("dText").value,kind=$("dKind").value,scope=$("dScope").value;
    const old=s.doc.items.find(e=>e.id===noteAnchor?.id);
    if(!text.trim()&&(!old||composing))return;
    const anchor=noteAnchor||item("note",rangeNote?s.start:s.us,rangeNote?s.end:s.us);
    const sameRange=rangeNote===(anchor.us!==anchor.end);
    const us=sameRange?anchor.us:rangeNote?s.start:s.us,end=sameRange?anchor.end:rangeNote?s.end:s.us;
    if(old&&old.text===text&&old.kind===kind&&old.scope===scope&&old.us===us&&old.end===end)return;
    if(!typing){undo.push(s.doc);if(undo.length>100)undo.shift();redo=[];typing=true}

    // New instructions carry the view at authoring time. A substantive text
    // or range edit uses the view at that edit; optional labels never recapture.
    // The fixed view of a legacy screen-space drawing stays with that drawing.
    const changed=old?.text!==text||old?.us!==us||old?.end!==end;
    const view=changed&&!anchor.mark?clone(s.view):anchor.view;
    const note={...anchor,text,kind,scope,us,end,view};
    const keep=!!(text.trim()||note.viewExplicit||note.mark);
    const items=keep?(old?s.doc.items.map(e=>e===old?note:e):[...s.doc.items,note]):s.doc.items.filter(e=>e!==old);
    noteAnchor=keep?note:null;s.active=keep?note.id:"";availableEntry=null;
    change({...s.doc,items},true);
  }
  const field=$("dText");
  field.oncompositionstart=()=>{composing=true};
  field.oncompositionend=()=>{composing=false;writeNote()};
  field.oninput=()=>writeNote();
  field.onblur=()=>{typing=false};
  // Some input methods update the field before dispatching their final input event.
  const flushComposition=()=>{if(composing&&field.value.trim())writeNote()};
  window.addEventListener("pagehide",flushComposition,{signal});
  document.addEventListener("visibilitychange",()=>{if(document.hidden)flushComposition()},{signal});
  $("dKind").onchange=$("dScope").onchange=()=>{typing=false;writeNote();typing=false};
  function noteRange(range){
    if(rangeNote===range)return;
    rangeNote=range;typing=false;writeNote();typing=false;render();
  }
  act("Range",()=>noteRange(true));act("Instant",()=>noteRange(false));
  act("Recall",()=>{const e=current();if(e?.view)update({view:{...s.view,...e.view},us:e.us,playing:false});});
  act("NewNote",()=>{s.active="";showNote(null);render();field.focus()});
  act("Mute",()=>{const d=clone(s.doc),e=d.items.find(a=>a.id===s.active);e.enabled=!e.enabled;commit(d)});
  act("Delete",()=>commit({...s.doc,items:s.doc.items.filter(a=>a.id!==s.active)}));
  act("ClearPart",()=>{if(confirm((joint()?.label||"全身")+"の指導を削除しますか？"))commit({...s.doc,items:s.doc.items.filter(a=>a.part!==s.selected)})});
  act("Clear",()=>{if(confirm(name+" の指導 "+s.doc.items.length+" 件をすべて削除しますか？"))commit({start:0,end:duration,cycle:false,items:[]})});
  act("Previous",()=>store?.previous());
  async function copyOriginalUrl(){
    const {yaw,pitch,zoom,follow}=s.view;
    const url=new URL(location.href);
    url.hash=new URLSearchParams({lf:JSON.stringify({...source,version:catalog.version,view:[yaw,pitch,zoom],follow,time:seconds(source.baseUs+s.us)})});
    try{await navigator.clipboard.writeText(url.href);message("元の動きのURLをコピーしました")}
    catch{prompt("元の動きのURL",url.href)}
  }
  function exit(){
    flushComposition();
    if(store&&!store.destroy())return false;
    closed=true;cancelAnimationFrame(raf);clearTimeout(toastId);controller.abort();
    observer.disconnect();presentation?.destroy();timeline.destroy();overlay.destroy();
    screenMarks?.cancel();screenMarks?.destroy?.();sharedHome.append(shared);
    nodes.forEach(n=>n.remove());
    delete window.onLFDirection;delete window.onLFSamples;delete window.onLFPick;
    stage.classList.remove("directing");stage.style.removeProperty("--side");stage.style.removeProperty("--foot");
    for(const k of ["yaw","pitch","zoom"])$(k).value=s.view[k];
    $("follow").checked=s.view.follow;
    send("DirectPose","");selection="";refreshParts();setView();
    onClose?.();return true;
  }
  act("Exit",()=>{if(exit())onBrowse?.();});
  for(const axis of ["X","Y"]){
    const grip=panel("dGrip"+axis);
    grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId);
    grip.onpointermove=e=>{
      if(!grip.hasPointerCapture(e.pointerId))return;
      if(axis==="X")stage.style.setProperty("--side",Math.max(260,Math.min(480,innerWidth-e.clientX))+"px");
      else stage.style.setProperty("--foot",Math.max(150,Math.min(innerHeight*.5,innerHeight-e.clientY))+"px");
    };
  }
  window.addEventListener("blur",()=>update({playing:false}),{signal});
  const observer=new ResizeObserver(request);observer.observe(surface);
  window.onLFPick=event=>overlay.pick(event);
  send("InspectParts","highlight|");
  overlay=window.directionStage(surface,api);timeline=window.directionTime(bottom,api);
  const screenMarks=window.directionMarks?.attach({panel:$("dScreenMark"),stage:surface,canvas:surface,onChange(){}});
  $("dScreenMark").classList.add("stored-screen-mark");
  presentation=window.directionPresentation?.mount({api,stage,surface,detail,source,
    initialCycle:!entry&&initial.time==null&&!requested,showEntry,copyOriginalUrl});
  render();request();raf=requestAnimationFrame(tick);
  return {exit,showEntry,refreshView:request,notify:message,selectTarget:select,escape(){
    if(s.mode!=="view"||overlay.pending){tool("view");return true;}
    return false;
  },readOnly(value){readOnly=value;render();}};
};
