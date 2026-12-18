// Bind the shared gallery canvas and saved instructions to the workbench.
(() => {
  const list=window.motionDirectionList, us=t=>Math.round(Number(t)*1e6), sec=t=>t/1e6;
  const camera=()=>({yaw:+$("yaw").value,pitch:+$("pitch").value,zoom:+$("zoom").value,
    panX:0,panY:0,follow:$("follow").checked,inspect:$("inspect").value,kind:$("kind").value});
  const identity=source=>JSON.stringify({...source,baseUs:0},(_,value)=>
    value&&typeof value==="object"&&!Array.isArray(value)
      ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
  let workbench=null,picking=null,token=0,readOnly=false,loadingSource=false,resuming=false,entryOpened=false,entryFrame=0;
  const canOpen=()=>!!instance&&!!catalog&&!!displayed&&!state?.busy&&!state?.error&&!!state?.duration;
  function sourceFor(){
    const {input,dna,parentADna,parentBDna}=displayed;
    return {input,dna,parentADna,parentBDna,clip:state.clip,build:catalog.version,direction:$("direction").value,
      cue:$("cue").value,coast:$("coast").checked,gait:$("gait").value,repeatTurn:$("repeatTurn").checked,
      baseUs:Math.max(0,Math.round((state.elapsed-state.time)/state.duration)*us(state.duration))};
  }
  function notice(text){
    if(workbench&&text){workbench.notify(text);return;}
    if(text)$("reviewPanel").open=true;
    $("reviewNotice").textContent=text;$("reviewNotice").hidden=!text;
  }
  function finishPick(release){
    if(!picking)return;
    clearTimeout(picking.timeout);picking=null;
    delete window.onLFDirection;delete window.onLFPick;
    if(release)send("DirectPose","");
  }
  function close(){
    finishPick(true);
    return workbench?workbench.exit():true;
  }
  function open(options={}){
    if(!canOpen())return;
    if(!window.openDirectionWorkbench||!window.directionCurves||!window.directionStage||!window.directionTime){
      finishPick(true);loadScreen.fail("指導作業台を開けませんでした。");return;
    }
    if(workbench&&!workbench.exit())return;
    finishPick(false);notice("");
    workbench=window.openDirectionWorkbench({...options,readOnly,
      onClose:()=>{workbench=null;},
      onReady:()=>loadScreen.ready(),
      onBrowse:()=>{$("specSettings").open=true;$("playbackSettings").open=true;},
      onSave:()=>list?.refresh({localOnly:true}),
    });
    if(workbench)entryOpened=true;
    return workbench;
  }
  function pick(x,y){
    if(workbench||!canOpen())return;
    finishPick(true);
    const bounds=canvas.getBoundingClientRect();
    const u=(x-bounds.left)/bounds.width,v=(y-bounds.top)/bounds.height;
    if(!(u>=0&&u<=1&&v>=0&&v<=1))return;
    const play=state.playing;send("SetPlaying","0");
    const time=us(state.time),baseUs=sourceFor().baseUs,seq=++token;
    const timeout=setTimeout(()=>{
      if(picking?.seq!==seq)return;
      finishPick(true);if(play)send("SetPlaying","1");
    },1600);
    picking={seq,timeout};
    window.onLFDirection=frame=>{
      if(frame.seq!==seq||picking?.seq!==seq)return;
      send("PickDirection",JSON.stringify({seq,u,v}));
    };
    window.onLFPick=event=>{
      if(event.seq!==seq||picking?.seq!==seq)return;
      if(!event.ids?.length){finishPick(true);if(play)send("SetPlaying","1");return;}
      // Resolve the initial hit (rendered anatomy) before changing the canvas layout.
      open({target:event.ids[0],candidates:event.ids,time,baseUs});
    };
    send("DirectPose",JSON.stringify({seq,us:time,baseUs,panX:0,panY:0,ghost:false,edits:[]}));
  }
  $("atTime").onclick=()=>open({target:""});
  if(directionEntry){
    const back=document.createElement("button");
    back.id="directionBack";back.type="button";back.textContent="指導作業台へ";
    back.onclick=()=>{open();};
    $("generatePanel").querySelector("header").append(back);
  }
  function queueEntry(){
    const pending=()=>!entryOpened&&!picking&&!loadingSource&&!resuming&&!restore&&canOpen();
    if(!directionEntry||entryFrame||!pending())return;
    entryFrame=requestAnimationFrame(()=>{
      entryFrame=0;
      if(!pending())return;
      open();
      if($("status").classList.contains("error"))notice($("status").textContent);
    });
  }
  function openFromList(source,entry){
    if(loadingSource)return;
    if(!catalog||!state||!displayed||state.busy){notice("個体の読み込みが終わってから指示を選んでください。");return;}
    const savedView=entry.view??camera();
    const beginItem=()=>{if(workbench)workbench.showEntry(entry);else open({entry});};
    if(identity(source)===identity(sourceFor())){beginItem();return;}
    const nextSource={...source,
      version:source.build,view:[savedView.yaw,savedView.pitch,savedView.zoom],follow:savedView.follow,
      time:sec((entry.baseUs??source.baseUs??0)+entry.us),
      done(ok){
        loadingSource=false;
        if(ok){beginItem();return;}
        if(directionEntry&&canOpen())open();
        else if(loadScreen.blocking())loadScreen.fail("この指示の個体・動作は再現できませんでした。");
        notice("この指示の個体・動作はこのプレビューでは再現できません。");
      }
    };
    if(!hasEngine(source.build)){
      notice("別の版で作成された指示です。本文と対象は一覧から確認できます。");return;
    }
    if(source.build!==catalog.version){
      if(!close())return;
      // The same viewer, list and session remain on the same origin. Do not put note text in a URL.
      const url=new URL(location.href);
      url.hash=new URLSearchParams({lf:JSON.stringify({...nextSource,instructionId:entry.id})});
      history.replaceState(null,"",url);location.reload();return;
    }
    if(!validRestore(nextSource)){notice("この指示の個体・動作は再現できません。");return;}
    if(source.dna===displayed.dna&&identity({input:source.input})===identity({input:displayed.input})){
      if(close())nextSource.done(applyRestore(nextSource));return;
    }
    loadingSource=true;restore=nextSource;
    if(!submit(source.input)){restore=null;loadingSource=false;return;}
    if(directionEntry)loadScreen.begin("記録の個体を読み込み中…");
    else notice("指示の個体と動作を読み込み中…");
    loadInputs(source.input);
  }
  list?.setOpenHandler(openFromList);
  function refreshList(){return list?.refresh();}
  async function connectAndRefresh(){
    if(new URLSearchParams(location.hash.slice(1)).has("access")){
      try{if(await window.directionSync?.claim())notice("共有指示に接続しました。");}
      catch{notice("このアクセスリンクは使用済みか期限切れです。");}
    }
    readOnly=(await window.directionSync?.session().catch(()=>null))==="reader";
    workbench?.readOnly(readOnly);
    await refreshList();
  }
  $("dRefresh").onclick=refreshList;
  $("jumpDirections").onclick=()=>{
    const heading=$("directionsHeading"),scroll=$("reviewScroll");
    scroll.scrollTop+=heading.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
    heading.focus({preventScroll:true});
  };
  window.addEventListener("focus",refreshList);
  window.addEventListener("hashchange",()=>{if(new URLSearchParams(location.hash.slice(1)).has("access"))void connectAndRefresh()});
  const connected=connectAndRefresh();
  async function resumeItem(id){
    resuming=true;
    try{await connected;}catch(error){console.warn("指示一覧を開けませんでした。",error);}
    finally{resuming=false;}
    if(!canOpen())return;
    const entry=list?.findItem(sourceFor(),id);
    if(entry)open({entry});
    else{if(directionEntry&&!workbench)open();notice("この指示は現在の一覧にありません。");}
  }
  let lastSource="";
  function syncList(){
    if(!catalog||!displayed||!state||state.busy||!state.clip||loadingSource)return;
    const source=sourceFor(), key=identity(source);
    if(key!==lastSource){lastSource=key;list?.setCurrent(source);}
  }
  document.addEventListener("keydown",e=>{
    if(loadScreen.blocking()||e.isComposing||e.defaultPrevented||document.querySelector("dialog[open]"))return;
    if(workbench){
      if(e.key==="Escape"&&workbench.escape?.()){e.preventDefault();return;}
      return; // the workbench owns its timeline keys
    }
    if(e.key==="Escape"){
      finishPick(true);$("playbackSettings").open=false;$("specSettings").open=false;return;
    }
    if(e.target.closest("input,textarea,select,button,summary,a,[contenteditable=true]"))return;
    if(e.code==="Space"&&!$("play").disabled){e.preventDefault();$("play").click()}
    else if(["ArrowLeft","ArrowRight"].includes(e.key)&&state?.duration){e.preventDefault();stepFrame(e.key==="ArrowLeft"?-1:1);}
  });
  document.addEventListener("pointerdown",e=>{
    if(!$("playbackSettings").contains(e.target)&&!$("playbackOptions").contains(e.target))$("playbackSettings").open=false;
    if(!$("generatePanel").contains(e.target))$("specSettings").open=false;
  },true);
  const viewport=window.visualViewport;
  function fitKeyboard(){
    const height=viewport?.height,editor=$("dText");
    if(height&&height<innerHeight-120&&editor===document.activeElement)stage.style.setProperty("--review-height",height+"px");
    else stage.style.removeProperty("--review-height");
  }
  viewport?.addEventListener("resize",fitKeyboard);
  document.addEventListener("focusout",fitKeyboard);
  window.motionNotes={pick,close,suspend:()=>finishPick(true),viewChanged:()=>workbench?.refreshView(),sync(){syncList();queueEntry();},resumeItem};
})();
