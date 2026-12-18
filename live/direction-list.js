// In-place index for the same motion viewer. A row resumes its stored source and instant.
(() => {
  const root=document.getElementById("dAllList");
  if(!root)return;
  const status=document.getElementById("dListStatus");
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  };
  const tools=node("div","direction-list-tools");
  const filter=node("input","direction-list-filter");
  filter.type="search";filter.placeholder="個体・動作・部位・本文で絞り込み";
  filter.setAttribute("aria-label","指示を絞り込み");filter.autocomplete="off";
  tools.append(filter);
  const results=node("div","direction-list-results");
  root.replaceChildren(...(status&&root.contains(status)?[status]:[]),tools,results);
  const labels={key:"姿勢の記録",hold:"動きを保つ",pin:"接地",path:"軌道",warp:"タイミング"};
  const marks={path:"軌道",hold:"動きを保つ",contact:"接地",start:"ここで動き始める",stop:"ここで止める"};
  const clips={Walk:"歩行",Run:"走行",Swim:"遊泳",Idle:"待機",Turn:"旋回",Recoil:"ひるみ",
    Attack:"攻撃",Jump:"跳躍",Land:"着地",Roar:"咆哮"};
  const canonical=value=>JSON.stringify(value,(_,obj)=>obj&&typeof obj==="object"&&!Array.isArray(obj)
    ?Object.fromEntries(Object.keys(obj).sort().map(key=>[key,obj[key]])):obj);
  const keyOf=source=>source&&canonical({...source,baseUs:0});
  const normalize=text=>String(text??"").normalize("NFKC").toLocaleLowerCase("ja");
  const sec=us=>Number.isFinite(us)?Math.round(us/1000)/1000:null;
  const scalar=value=>Number(value.toFixed(3));
  let current=null, drafts=[], cloud=null, openHandler, inFlight, requested=false, localRevision=0;
  const overlays=new Map();

  function parentName(p){
    const option=[...(document.getElementById("parentA")?.options||[])].find(o=>o.value===p?.recipe);
    return p?.recipe ? [option?.textContent||p.recipe,p.seed!=null?"#"+p.seed:""].filter(Boolean).join(" ") : "保存済みの親";
  }
  function description(source){
    const input=source.input||{};
    const label=input.cross?[parentName(input.a),parentName(input.b)].join(" × "):parentName(input.a);
    const motion=clips[source.clip]||source.clip||"動作";
    const extra=[input.cross&&input.crossSeed!=null?"交配seed "+input.crossSeed:"",
      input.cross&&Number.isInteger(input.candidate)?"候補 "+(input.candidate+1):"",
      Number.isFinite(input.size)?"体格 "+scalar(input.size):"",Number.isFinite(input.maturity)?"成熟 "+scalar(input.maturity):""].filter(Boolean);
    return {label,motion,extra};
  }
  function entries(file){
    const doc=file.state.doc;
    const items=doc.items.filter(item=>item&&typeof item==="object");
    if(doc.warp?.length && !items.some(item=>item.type==="warp")){
      const anchor=doc.warp[0].anchor;
      items.push({id:"direction-warp-summary",type:"warp",us:anchor?.us??0,end:anchor?.us??file.state.duration??doc.end??0,
        baseUs:anchor?.baseUs,view:anchor?.view,part:"",label:"全身",enabled:true,samples:doc.warp});
    }
    return items.sort((a,b)=>(a.us??0)-(b.us??0));
  }
  function details(item){
    const start=sec(item.us),end=sec(item.end??item.us);
    const time=start==null?"":(end==null||item.us===(item.end??item.us)?start:start+"–"+end)+" 秒";
    const part=item.label||item.part||"全身";
    const mark=marks[item.mark?.kind]||labels[item.type]||item.kind||"";
    const properties=[mark,item.view?"視点あり":"",item.enabled===false?"無効":""].filter(Boolean);
    return {title:[time,part].filter(Boolean).join("　"),properties,text:typeof item.text==="string"?item.text.trim():""};
  }
  function render(){
    const selected=keyOf(current);
    const sources=drafts.filter(f=>f?.source?.input&&Array.isArray(f?.state?.doc?.items))
      .map(file=>({file,key:keyOf(file.source)}))
      .sort((a,b)=>Number(b.key===selected)-Number(a.key===selected));
    const terms=normalize(filter.value).trim().split(/\s+/).filter(Boolean);
    const fragment=document.createDocumentFragment();
    let shown=0;
    for(const {file,key} of sources){
      const {source}=file,{label,motion,extra}=description(source);
      const context=normalize([label,motion,source.clip,source.input.a?.recipe,source.input.b?.recipe,...extra].filter(Boolean).join(" "));
      const rows=node("ul","direction-list-rows");
      for(const item of entries(file)){
        const renderable=details(item);
        const keys=normalize([context,renderable.title,renderable.text,item.part,...renderable.properties].join(" "));
        if(!terms.every(term=>keys.includes(term)))continue;
        const row=node("li");
        const button=node("button","direction-list-item");button.type="button";
        button.append(node("strong","direction-list-item-title",renderable.title));
        if(renderable.properties.length)button.append(node("span","direction-list-item-meta",renderable.properties.join(" ・ ")));
        if(renderable.text)button.append(node("span","direction-list-item-text",renderable.text));
        button.addEventListener("click",()=>openHandler?.(structuredClone(source),structuredClone(item)));
        row.append(button);rows.append(row);shown++;
      }
      if(rows.childElementCount){
        const group=node("section","direction-list-group");
        const title=node("h3","direction-list-group-title",label+" ／ "+motion);
        if(key===selected)title.append(node("span","direction-list-current","表示中"));
        group.append(title);
        if(extra.length)group.append(node("small","direction-list-group-meta",extra.join(" ・ ")));
        group.append(rows);fragment.append(group);
      }
    }
    if(!shown)fragment.append(node("p","direction-list-empty",terms.length?"一致する指示はありません。":"指示はまだありません。"));
    results.replaceChildren(fragment);
  }
  function readLocal(){
    try {return window.readMotionDirections?.()?.drafts??[];}
    catch {return [];}
  }
  function display(next,text="",busy=false){
    drafts=next;
    if(status)status.textContent=text;
    root.setAttribute("aria-busy",String(busy));
    render();
  }
  function withOverlays(shared){
    const effective=new Map(shared.map(file=>[keyOf(file.source),file]));
    for(const [key,{file}] of overlays){
      if(file)effective.set(key,file);
      else effective.delete(key);
    }
    return [...effective.values()];
  }
  async function refresh({localOnly=false}={}){
    const local=readLocal();
    if(localOnly){
      const key=keyOf(current);
      if(key)overlays.set(key,{file:local.find(draft=>keyOf(draft.source)===key),revision:++localRevision});
      display(cloud?withOverlays(cloud):local,status?.textContent||"",!!inFlight);
      return;
    }
    requested=true;
    if(inFlight)return inFlight;
    if(!window.directionSync){
      display(local,"未共有の指示");return;
    }
    display(local,"指示を読み込み中…",true);
    const startingRevision=localRevision;
    inFlight=(async()=>{
      try {
        await window.directionSync.flush();
        // Fetch all pages; the filter is global rather than limited to the most recent page.
        const shared=new Map();
        for(let page=0;;page++){
          const data=await window.directionSync.list(page);
          if(!Array.isArray(data.drafts))throw Error("Invalid list");
          for(const entry of data.drafts){
            const key=keyOf(entry.value?.source);
            if(key&&!shared.has(key))shared.set(key,entry.value);
          }
          if(!data.more)break;
        }
        cloud=[...shared.values()];
        for(const [key,{revision}] of overlays)if(revision<=startingRevision)overlays.delete(key);
        display(withOverlays(cloud));
      }catch(error){
        cloud=null;
        display(readLocal(),error?.status===401||error?.status===403?
          "共有指示を見るにはアクセスリンクで接続してください。":"共有指示を読み込めませんでした。");
      }finally{inFlight=null;}
    })();
    return inFlight;
  }

  filter.addEventListener("input",render);
  window.motionDirectionList={
    refresh,
    findItem(source,id){
      const key=keyOf(source),file=drafts.find(f=>keyOf(f.source)===key);
      return file&&entries(file).find(e=>e.id===id);
    },
    setCurrent(source){current=source;render();},
    setOpenHandler(handler){openHandler=typeof handler==="function"?handler:undefined;}
  };
  window.addEventListener("online",()=>{if(requested&&!root.closest("[hidden]"))refresh();});
  window.addEventListener("storage",event=>{
    if(requested&&!root.closest("[hidden]")&&(!event.key||event.key.startsWith("life-foundry.motion-direction/")))refresh();
  });
})();
