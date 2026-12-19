// Playback bounds belong to the viewer. Only committed edits affect the document.
window.directionTime = (() => {
  const sec = us => +(us / 1e6).toFixed(6);
  const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
  const signed = us => (us > 0 ? "+" : "") + sec(us) + "秒";

  // Compose a new time bend with earlier bends. Preserve the two ends of the
  // viewing interval, including when either end lies between existing knots.
  function bend(doc, {duration, start, end}, from, to) {
    if (!(start < from && from < end && start < to && to < end))
      throw Error("再生範囲の内側の印を動かしてください");
    const prev = doc.warp?.length ? doc.warp : [{us:0,source:0},{us:duration,source:duration}];
    const source = t => window.directionCurves.sourceTime(doc,t);
    const move = t => t <= start || t >= end ? t :
      t <= from ? start + Math.round((to-start)*(t-start)/(from-start)) :
      end - Math.round((end-to)*(end-t)/(end-from));
    const times = new Set([...prev.map(p => p.us),start,from,end]);
    doc.warp = [...times].sort((a,b) => a-b).map(t => ({us:move(t),source:source(t)}));
    if (doc.warp.some((p,i,w) => i && (p.us <= w[i-1].us || p.source <= w[i-1].source)))
      throw Error("時間をこれ以上縮められません");
    doc.start = move(doc.start);
    doc.end = move(doc.end);
    if (doc.start >= doc.end) throw Error("編集範囲をこれ以上縮められません");
    return move;
  }

  function conflict(item,message) {
    const err=Error(item.label+" "+message);
    err.part=item.part;
    throw err;
  }

  function retime(s, anchor, delta, group, whole) {
    if (whole && s.frame?.reason) throw Error(s.frame.reason);
    const doc = structuredClone(s.doc);
    const move = whole ? bend(doc,s,anchor.us,anchor.us+delta) : t => t+delta;
    const view=structuredClone(s.view);
    // Keep the warp and its review anchor in the same shared record field.
    // Older records have plain knots; their original replay remains readable.
    if(whole)doc.warp[0].anchor={us:anchor.us+delta,baseUs:anchor.baseUs,view};
    const keys = new Map();
    for (const item of doc.items) {
      const before = item.us, interval = item.us !== item.end;
      if (whole || group.has(item.id)) {
        item.us = move(item.us);
        item.end = move(item.end);
        if(!whole&&item.id===anchor.id&&!item.mark)item.view=view;
        for (const p of item.samples || []) p.us = move(p.us);
        const {start,end} = item.type === "note" ? {start:0,end:s.duration} : doc;
        if (item.type==="key" && !doc.cycle && (item.us===start || item.end===end))
          conflict(item,"の印を置くには編集範囲を広げてください");
        if (item.us < start || item.end > end ||
            (interval && item.end <= item.us) ||
            item.samples?.some((p,i,v) => i && p.us <= v[i-1].us))
          conflict(item,"の範囲を確認してください");
      }
      if (item.type === "key") {
        if (!keys.has(item.part)) keys.set(item.part,[]);
        keys.get(item.part).push({before,item});
      }
    }
    for (const marks of keys.values()) {
      marks.sort((a,b) => a.before-b.before);
      if (marks.some(({item},i) => i && item.us <= marks[i-1].item.us) ||
          (doc.cycle && marks[0].item.us===0 && marks.at(-1).item.us===s.duration))
        conflict(marks[0].item,"の姿勢の印を追い越せません");
    }
    // A moved mark must not silently become ineffective under an existing
    // lock. Whole-body retiming preserves the ordering of all endpoints.
    if (!whole) {
      const lock = i=>i.type==="pin" || i.type==="hold";
      const active = doc.items.filter(i=>i.enabled && !i.wish && i.type!=="note");
      for (const item of active) if (group.has(item.id)) {
        for (const other of active) {
          if (other.part!==item.part || group.has(other.id) || !(lock(item)||lock(other))) continue;
          if (other.us<=item.end && item.us<=other.end)
            conflict(item,"の固定区間と重なります");
        }
      }
    }
    return doc;
  }

  return function directionTime(root,api) {
    root.classList.add("lf-clock");
    root.innerHTML = `
    <style>
    .lf-clock{display:flex;flex-direction:column;min-width:0;background:#101c24;color:#eff;font:12px/1.3 system-ui,sans-serif;font-variant-numeric:tabular-nums;--mint:#79e6cb;--side:128px;--pad:24px}
    .lf-clock [hidden]{display:none!important}
    .lf-clock,.lf-clock *{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;box-sizing:border-box}
    .lf-clock .lf-bar,.lf-clock .lf-line{display:flex;align-items:center;min-height:44px;flex:none}
    .lf-clock .lf-bar{gap:3px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:2px 4px}
    .lf-clock .lf-bar>*{flex:none;white-space:nowrap}
    .lf-clock :is(button,select,input[type=number]){margin:0;width:auto;min-width:44px;height:44px;font:inherit;color:#eff;background:#1c2c37;border:1px solid #364753;border-radius:6px;padding:0 7px;touch-action:manipulation}
    .lf-clock input[type=number]{width:80px;user-select:text;-webkit-user-select:text;-webkit-touch-callout:default;appearance:textfield;-moz-appearance:textfield}
    .lf-clock input[type=number]::-webkit-inner-spin-button{appearance:none}
    .lf-clock button[aria-pressed=true],.lf-clock [data-act=play]{background:var(--mint);color:#0c2022}
    .lf-clock .lf-grid{display:flex;flex:1;flex-direction:column;overflow:auto;min-height:0;overscroll-behavior:contain}
    .lf-clock .lf-rows{overflow:auto;min-height:44px;overscroll-behavior:contain}
    .lf-clock .lf-line{border-top:1px solid #314452;position:relative}
    .lf-clock .lf-line.lf-conflict{background:#742e36}
    .lf-clock .lf-side{display:flex;align-items:center;width:var(--side);flex:none}
    .lf-clock .lf-side button{border-radius:0;background:transparent;border:none;color:#bdd1dc}
    .lf-clock .lf-side button:first-child{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .lf-clock .lf-side button[aria-current=true]{background:#193c40;color:var(--mint)}
    .lf-clock .lf-side button:last-child{padding:0;width:44px;font-size:11px}
    .lf-clock .lf-strip{position:relative;flex:1;height:44px;touch-action:none;cursor:crosshair}
    .lf-clock .lf-lane{position:absolute;inset:0 var(--pad);pointer-events:none;background:linear-gradient(90deg,#334650 1px,transparent 1px) 0 0 / var(--ticks) 100%}
    .lf-clock .lf-lane:after{content:"";position:absolute;top:0;bottom:0;left:var(--now);width:2px;background:#ffcd78}
    .lf-clock .lf-lane>*{position:absolute}
    .lf-clock .lf-scale{top:3px;transform:translateX(-50%);font-size:11px;color:#bdd1dc}
    .lf-clock .lf-span{bottom:6px;height:15px;background:#ffffff14;border-inline:2px solid var(--mint);color:var(--mint)}
    .lf-clock .lf-span:before,.lf-clock .lf-span:after{content:"";position:absolute;top:0;background:currentColor;width:8px;height:15px}
    .lf-clock .lf-span:before{left:-8px;border-radius:4px 0 0 4px}
    .lf-clock .lf-span:after{right:-8px;border-radius:0 4px 4px 0}
    .lf-clock .lf-mark{top:17px;height:10px;min-width:1px;background:currentColor;color:var(--mint)}
    .lf-clock .lf-mark:before{content:"◆";position:absolute;top:50%;transform:translate(-50%,-50%);font-size:16px}
    .lf-clock .lf-mark[data-kind=note]{color:#ffce88}
    .lf-clock .lf-mark[data-kind=note]:before{content:"";width:13px;height:11px;border-radius:4px 4px 4px 0;background:currentColor}
    .lf-clock .lf-mark[data-kind=pin]{color:#9cbbff}
    .lf-clock .lf-mark[data-kind=pin]:before{content:"▌"}
    .lf-clock .lf-mark[data-kind=hold]{color:#d8afff}
    .lf-clock .lf-mark:focus-visible{outline:2px solid #fff;outline-offset:3px}
    .lf-clock .lf-mark[data-on=true]{z-index:1;color:white;filter:drop-shadow(0 0 4px var(--mint))}
    .lf-clock .lf-mark[data-muted=true]{opacity:.38}
    .lf-clock .lf-tip{z-index:5;max-width:95vw;overflow:hidden;text-overflow:ellipsis;position:absolute;bottom:100%;left:50%;transform:translateX(-50%);background:#101c24ee;color:#eff;white-space:nowrap;padding:5px;border-radius:4px;pointer-events:none}
    @media(max-width:700px){.lf-clock{--side:92px}.lf-clock .lf-side button:first-child{white-space:normal;padding:0;font-size:11px}.lf-clock .lf-bar{scrollbar-width:none}.lf-clock input[type=number]{font-size:16px}}
    @media(max-height:560px) and (min-width:540px){
      .lf-clock{flex-direction:row;--side:92px}
      .lf-clock .lf-bar{display:grid;grid-template-rows:44px 44px;grid-auto-flow:column;align-content:center;flex:0 0 min(355px,48vw);scrollbar-width:none}
      .lf-clock .lf-bar button{padding:0 3px}
      .lf-clock .lf-bar>:nth-child(-n+5){grid-row:1}
      .lf-clock .lf-bar>:nth-child(n+6):nth-child(-n+10){grid-row:2}
      .lf-clock .lf-bar>:is(:nth-child(1),:nth-child(6)){grid-column:1}
      .lf-clock .lf-bar>:is(:nth-child(2),:nth-child(7)){grid-column:2}
      .lf-clock .lf-bar>:is(:nth-child(3),:nth-child(8)){grid-column:3}
      .lf-clock .lf-bar>:is(:nth-child(4),:nth-child(9)){grid-column:4}
      .lf-clock .lf-bar>:is(:nth-child(5),:nth-child(10)){grid-column:5}
      .lf-clock .lf-side button:first-child{white-space:normal;padding:0;font-size:11px}
    }
    </style>
    <div class="lf-bar">
      <button data-act="back" aria-label="1/60秒戻る" title="←">▏◂</button>
      <button data-act="play" title="Space">再生</button>
      <button data-act="next" aria-label="1/60秒進む" title="→">▸▕</button>
      <input data-act="us" type="number" step="any" min="0" inputmode="decimal" aria-label="現在秒">
      <select data-act="speed" aria-label="再生速度"></select>
      <button data-act="loop">ループ</button>
      <button data-act="start" title="I">開始</button>
      <input data-act="from" type="number" step="any" min="0" inputmode="decimal" aria-label="開始秒">
      <button data-act="end" title="O">終了</button>
      <input data-act="to" type="number" step="any" min="0" inputmode="decimal" aria-label="終了秒">
      <button data-act="full">全区間</button>
      <button data-act="cycle">一周を編集</button>
      <select data-act="mode" aria-label="選んだ印を移動する範囲" hidden>
        <option value="part">部位だけ</option>
        <option value="group">複数選択</option>
        <option value="whole">全身を伸縮</option>
      </select>
      <button data-act="earlier">印を −1</button>
      <button data-act="later">印を +1</button>
      <span data-act="diff"></span>
    </div>
    <div class="lf-grid">
      <div class="lf-line">
        <div class="lf-side">
          <button data-act="bounds" title="再生範囲と編集範囲を切替">再生範囲</button>
          <button data-act="reset" title="目盛りの拡大・全体表示">拡大</button>
        </div>
        <div class="lf-strip"><div class="lf-lane"><div class="lf-span"></div></div></div>
      </div>
      <div class="lf-rows"></div>
    </div>
    <span class="lf-tip" hidden></span>`;
    const controls = new Map([...root.querySelectorAll("[data-act]")].map(node=>[node.dataset.act,node]));
    const el = key => controls.get(key);
    const rows = root.querySelector(".lf-rows"), ruler = root.querySelector(".lf-lane");
    const span = ruler.firstElementChild, tip = root.querySelector(".lf-tip");
    const group = new Set(), controller = new AbortController();
    let editing = false, zoom = false, drag = null, lastDoc, lastPart, lastGrid, reference, lastActive, lastTarget, lastWritable;
    // A whole-body target is valid even though the saved part id is empty.
    const hasTarget = () => api.hasTarget?.() ?? !!(api.s.selected || api.s.active);
    const canEdit = () => api.canEdit?.() ?? true;
    const bounds = () => editing ? api.s.doc : api.s;
    const limits = () => zoom ? [api.s.start,api.s.end] : [0,api.s.duration];
    const resetToOneCycle = () => {
      const {start,end,repeat,duration}=api.s;
      return !editing&&!!repeat&&(repeat.start>0||repeat.end<duration)&&(start!==repeat.start||end!==repeat.end);
    };
    const percent = t => {
      const [a,b] = limits();
      return 100 * (t-a)/(b-a || 1);
    };
    const itemById = id => api.s.doc.items.find(i=>i.id===id);
    function listen(target,name,fn,options) {
      target.addEventListener(name,fn,{signal:controller.signal,...options});
    }
    function seek(t) { api.seek(clamp(Math.round(t),0,api.s.duration)); }
    function changeBounds(start,end) {
      const {doc,duration} = api.s;
      if (!(0 <= start && start < end && end <= duration)) return api.message("開始と終了を動作の範囲内で指定してください");
      if (!editing) return api.update({start,end});
      if (!hasTarget() || !canEdit()) return;
      const outside = doc.items.find(i=>i.type!=="note" && (i.us < start || i.end > end ||
        (i.type==="key" && (i.us===start || i.end===end) && !(doc.cycle && start===0 && end===duration))));
      if (outside) return api.message(outside.label+" の印を含むように編集範囲を広げてください");
      api.commit({...structuredClone(doc),start,end,cycle:doc.cycle && start===0 && end===duration});
    }
    function setEdge(side,value) {
      changeBounds(side==="start"?value:bounds().start, side==="end"?value:bounds().end);
    }
    for (const v of [0.1,0.25,0.5,1,1.5,2,-0.1,-0.25,-0.5,-1,-1.5,-2])
      el("speed").add(new Option((v<0?"逆 ":"")+Math.abs(v)+"×",v));
    // Keep the fractional remainder so 60 observations span exactly a second.
    let lastStep, remainder=0;
    function step(sign) {
      const {us,duration}=api.s;
      if (us!==lastStep) remainder=0;
      const offset = sign*1e6 + remainder;
      const dt=Math.round(offset/60);
      lastStep=clamp(us+dt,0,duration);
      remainder=lastStep===0||lastStep===duration ? 0 : offset-dt*60;
      seek(lastStep);
    }
    const action = {
      play:()=>{
        const {us,start,end,playing,speed}=api.s;
        const restart = speed>0 ? us<start||us>=end : us<=start||us>end;
        api.update(restart && !playing ? {us:speed>0?start:end,playing:true} : {playing:!playing});
      },
      back:()=>step(-1),
      next:()=>step(1),
      loop:()=>api.update({loop:!api.s.loop}),
      start:()=>setEdge("start",api.s.us),
      end:()=>setEdge("end",api.s.us),
      full:()=>{
        zoom=false;
        if(resetToOneCycle())changeBounds(api.s.repeat.start,api.s.repeat.end);
        else changeBounds(0,api.s.duration);
      },
      cycle:()=>{
        if (!hasTarget() || !canEdit() || api.s.frame?.reason) return;
        const {doc,duration}=api.s;
        if(doc.cycle && doc.items.some(i=>i.type==="key" && (i.us===0 || i.us===duration)))
          return api.message("両端の姿勢の印を内側に動かしてください");
        api.commit({...structuredClone(doc),cycle:!doc.cycle,start:0,end:duration});
      },
      bounds:()=>{if(!hasTarget() || !canEdit())return; editing=!editing; zoom=false; render();},
      reset:()=>{zoom=!zoom; render();},
      earlier:()=>nudge(-16667),
      later:()=>nudge(16667)
    };
    for (const [key,fn] of Object.entries(action)) el(key).onclick=fn;
    el("speed").onchange=e=>api.update({speed:Number(e.target.value)});
    el("mode").onchange=()=>{
      group.clear();
      if (el("mode").value==="group" && api.s.active) group.add(api.s.active);
      render();
    };
    for (const key of ["us","from","to"]) {
      const input = el(key);
      input.onkeydown=e=>{if(e.key==="Enter") input.blur();};
      // Reformatting on focus clears the browser's selection during replace/paste.
      input.onfocus=()=>{if(api.s.playing) api.update({playing:false});};
      input.onchange=()=>{
        const us = Math.round(input.valueAsNumber*1e6);
        if (Number.isFinite(us)) {
          if (key==="us") seek(us);
          else setEdge(key==="from"?"start":"end",us);
        }
      };
      input.onblur=()=>render();
    }
    listen(window,"keydown",e=>{
      if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.defaultPrevented ||
          e.target.closest?.("input,select,textarea,[contenteditable],dialog") || document.querySelector("dialog[open]")) return;
      if (e.key==="Escape") {cancel();return;}
      if (e.target.closest?.(".lf-mark") || e.key===" " && e.target.closest?.("button")) return;
      const name = {" ":"play",arrowleft:"back",arrowright:"next",i:"start",o:"end"}[e.key.toLowerCase()];
      if (!name || drag) return;
      e.preventDefault();
      if (!e.repeat || name==="back" || name==="next") action[name]();
    });
    function rebuildRows() {
      const {doc,selected,frame} = api.s;
      const parts = new Map();
      if (hasTarget()) parts.set(selected||"",[]);
      for (const i of doc.items) {
        if (!parts.has(i.part)) parts.set(i.part,[]);
        parts.get(i.part).push(i);
      }
      if (api.s.trackParts) {
        const points=frame?.points??[];
        for(const test of [/^頭$/, /胸/, /翼/, /足|脚/]){
          const p=points.find(q=>test.test(q.label));
          if(p&&!parts.has(p.id))parts.set(p.id,[]);
        }
      }
      const scroll = rows.scrollTop;
      rows.replaceChildren();
      for (const [part,items] of parts) {
        const row = document.createElement("div");
        row.className="lf-line";
        row.partId=part;
        row.innerHTML='<div class="lf-side"><button></button><button></button></div><div class="lf-strip"><div class="lf-lane"></div></div>';
        const [label,toggle] = row.querySelectorAll("button");
        const lane = row.querySelector(".lf-lane");
        label.title = label.textContent = frame?.points?.find(p=>p.id===part)?.label || items[0]?.label || "全身";
        label.setAttribute("aria-current",hasTarget() && part===selected);
        label.onclick=()=>api.select(part);
        const on = items.some(i=>i.enabled!==false);
        toggle.disabled=!items.length || !canEdit() || !hasTarget() || part!==selected;
        toggle.textContent=on?"有効":"−";
        toggle.title=label.title+(on?" を一時停止":" を有効にする");
        toggle.onclick=()=>{
          if (!canEdit() || !hasTarget() || api.s.selected!==part) return;
          const d=structuredClone(api.s.doc);
          for (const i of d.items) if (i.part===part) i.enabled=!on;
          api.commit(d);
        };
        for (const item of items) {
          const mark=document.createElement("i");
          mark.className="lf-mark";
          mark.dataset.kind=item.type;
          mark.dataset.muted=item.enabled===false;
          mark.item=item;
          mark.tabIndex=0;
          mark.setAttribute("role","button");
          mark.setAttribute("aria-label",label.title+" "+sec(item.us)+"秒の印");
          mark.onkeydown=e=>{
            if(e.key!=="Enter" && e.key!==" ")return;
            e.preventDefault();
            if(!e.repeat)selectMark(item,false);
          };
          lane.append(mark);
        }
        rows.append(row);
      }
      rows.scrollTop = lastPart===selected ? scroll : 0;
      lastPart=selected;
      lastDoc=doc;lastTarget=hasTarget();lastWritable=canEdit();
    }
    function showRange(node,start,end) {
      const a = percent(start), b = percent(end);
      node.hidden = b<0 || a>100;
      node.style.left = clamp(a,0,100)+"%";
      node.style.width = Math.max(0,Math.min(b,100)-Math.max(0,a))+"%";
    }
    function showItems(doc) {
      const byId = new Map(doc.items.map(i=>[i.id,i]));
      for (const mark of rows.querySelectorAll(".lf-mark")) {
        const item = byId.get(mark.item.id);
        if (!item) continue;
        showRange(mark,item.us,item.end);
        const on=group.has(item.id) || api.s.active===item.id;
        mark.dataset.on = on;
        mark.setAttribute("aria-pressed",on);
      }
    }
    let previousTracks="";
    function render() {
      const s = api.s;
      if (drag && s.doc!==drag.doc) cancel();
      const target=hasTarget(), writable=canEdit();
      if (editing && (!target || !writable)) editing=false;
      const [a,b] = limits();
      const grid = [a,b,ruler.clientWidth].join();
      const redraw = lastGrid!==grid || s.active!==lastActive || !s.playing;
      lastActive=s.active;
      const changed = s.doc!==lastDoc || s.selected!==lastPart || target!==lastTarget || writable!==lastWritable;
      const visibleTracks=s.trackParts?String(s.frame.points?.length??0):"";
      if (changed||visibleTracks!==previousTracks) rebuildRows();
      previousTracks=visibleTracks;
      if (lastGrid!==grid) {
        ruler.dataset.startUs=a;ruler.dataset.endUs=b;
        const interval = (b-a)/Math.max(1,Math.min(20,Math.floor(ruler.clientWidth/68)));
        const unit = 10**Math.floor(Math.log10(interval));
        const step = [1,2,5,10].find(n=>n*unit >= interval)*unit;
        root.style.setProperty("--ticks",100*step/(b-a)+"%");
        ruler.replaceChildren(span);
        const ticks=[a];
        for(let k=a+step;k<b-interval*.8;k+=step) ticks.push(k);
        ticks.push(b);
        for (const t of ticks) {
          const tick = document.createElement("span");
          tick.className="lf-scale";
          tick.style.left = percent(t)+"%";
          tick.textContent = +(t/1e6).toFixed(interval<10000?6:3)+"s";
          ruler.append(tick);
        }
        lastGrid=grid;
      }
      const pos=percent(s.us);
      root.style.setProperty("--now",pos<0||pos>100?"-100vw":pos+"%");
      const setNumber = (key,us) => {
        const input=el(key);
        if (document.activeElement!==input) input.value=s.quietAnnotations?sec(us):+(us/1e6).toFixed(4);
        input.max=sec(s.duration);
      };
      setNumber("us",s.us);
      setNumber("from",bounds().start);
      setNumber("to",bounds().end);
      el("play").textContent = s.playing?"停止":"再生";
      el("speed").value = s.speed;
      el("loop").setAttribute("aria-pressed",!!s.loop);
      el("full").textContent = resetToOneCycle()?"1周期":"全区間";
      el("bounds").textContent = editing?"編集範囲":"再生範囲";
      el("bounds").setAttribute("aria-current",editing);
      const active=itemById(s.active);
      el("bounds").disabled = !target || !writable;
      el("cycle").hidden = !target || !writable || !s.cycle || !!s.frame?.reason;
      el("mode").hidden = el("earlier").hidden = el("later").hidden = !target || !active || !writable;
      if (!target || !active || !writable) {group.clear();el("mode").value="part";}
      el("mode").querySelector('[value="whole"]').disabled=!!s.frame?.reason;
      if (s.frame?.reason && el("mode").value==="whole") el("mode").value="part";
      el("cycle").setAttribute("aria-pressed",!!s.doc.cycle);
      el("reset").textContent = zoom?"全体":"拡大";
      if (!drag) {
        showRange(span,bounds().start,bounds().end);
        if (redraw || changed) showItems(s.doc);
        const active = itemById(s.active), other = itemById(reference);
        el("diff").textContent=active&&other&&active!==other ? other.label+" から "+signed(active.us-other.us) : "";
      }
    }
    function selectedIds(item) {
      return group.has(item.id) ? group : new Set([item.id]);
    }
    function selectMark(item,moved) {
      if (api.s.active!==item.id) reference=api.s.active;
      if (el("mode").value!=="group") group.clear();
      else if (!moved && group.has(item.id)) group.delete(item.id);
      else group.add(item.id);
      api.select(item.part,item.id);
    }
    function nudge(delta) {
      const item=itemById(api.s.active);
      if (!item || !canEdit() || !hasTarget()) return;
      try {
        api.commit(retime(api.s,item,delta,selectedIds(item),el("mode").value==="whole"));
        seek(item.us+delta);
      } catch (err) {api.message(err.message);}
    }
    function begin(e) {
      if (drag) {cancel();return;}
      const strip=e.target.closest(".lf-strip");
      if (!strip || e.button!==0 || !e.isPrimary) return;
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      const lane=strip.firstElementChild;
      const box=lane.getBoundingClientRect(), x=e.clientX-box.left;
      const [a,b]=limits();
      const px=us=>percent(us)*box.width/100;
      const usPerPx=(b-a)/box.width;
      let edge, item;
      if (lane===ruler) {
        const {start,end}=bounds();
        if (x>=px(start)-24 && x<px(start)+20 && x<px((start+end)/2)) edge="start";
        if (x<=px(end)+24 && x>px(end)-20 && x>=px((start+end)/2)) edge="end";
      } else {
        const hits=[...lane.children].filter(m=>!m.hidden).map(m=>m.item)
          .filter(i=>x>=px(i.us)-22 && x<=px(i.end)+22)
          .sort((u,v)=>Math.abs(x-px(u.us))-Math.abs(x-px(v.us)));
        item=hits[0];
      }
      const startUs=api.s.us;
      if (item||edge) {
        if(api.s.playing) api.update({playing:false});
      } else seek(a+x*usPerPx);
      const selectOnly=item && (!canEdit() || !hasTarget() ||
        (item.id!==api.s.active && !group.has(item.id)));
      drag={strip,id:e.pointerId,x:e.clientX,usPerPx,at:a+x*usPerPx,edge,item,selectOnly,startUs,doc:api.s.doc};
      strip.setPointerCapture(e.pointerId);
    }
    function move(e) {
      if (!drag || e.pointerId!==drag.id) return;
      const d=drag, dx=e.clientX-d.x;
      if (Math.abs(dx)<3 && !d.moved) return;
      d.moved=true;
      if (d.selectOnly) return;
      const delta=Math.round(dx*d.usPerPx);
      rows.querySelector(".lf-conflict")?.classList.remove("lf-conflict");
      if (d.edge) {
        const {start,end}=bounds();
        d.us=d.edge==="start"?clamp(start+delta,0,end-1):clamp(end+delta,start+1,api.s.duration);
        showRange(span,d.edge==="start"?d.us:start,d.edge==="end"?d.us:end);
        tip.textContent=sec(d.us)+"秒";
      } else if (d.item) {
        try {
          d.next=retime(api.s,d.item,delta,selectedIds(d.item),el("mode").value==="whole");
          d.us=d.item.us+delta;
          showItems(d.next);
          const other=itemById(api.s.active===d.item.id?reference:api.s.active);
          tip.textContent=d.item.label+" "+sec(d.us)+"秒  "+(other ? other.label+" から "+signed(d.us-other.us) : signed(delta));
        } catch (err) {
          d.next=null;
          for (const row of rows.children) if (row.partId===err.part) row.classList.add("lf-conflict");
          showItems(d.doc);
          tip.textContent=err.message;
        }
      } else {seek(d.at+delta);return;}
      tip.hidden=false;
    }
    function release() {
      const d=drag;
      drag=null;
      rows.querySelector(".lf-conflict")?.classList.remove("lf-conflict");
      tip.hidden=true;
      if(d.strip.hasPointerCapture(d.id)) d.strip.releasePointerCapture(d.id);
      return d;
    }
    function finish(e) {
      if (!drag || e.pointerId!==drag.id) return;
      if (e.clientX<0 || e.clientY<0 || e.clientX>=innerWidth || e.clientY>=innerHeight) return cancel();
      const d=release();
      if (d.edge) {
        if (d.moved) setEdge(d.edge,d.us);
        else seek(d.at);
      }
      if (d.item) {
        const i=d.item;
        if (d.moved && !d.selectOnly && !d.next) api.message(tip.textContent);
        else {
          if (d.next && d.us!==i.us && canEdit()) api.commit(d.next);
          selectMark(i,d.moved && !d.selectOnly);
        }
      }
      render();
    }
    function cancel() {
      if (!drag) return;
      const d=release();
      if (!d.item && !d.edge) seek(d.startUs);
      render();
    }
    for (const event of ["touchstart","touchmove"])
      listen(root,event,e=>{if(e.target.closest(".lf-strip") && e.cancelable)e.preventDefault();},{passive:false});
    for (const event of ["selectstart","contextmenu","dragstart"])
      listen(root,event,e=>{if(!e.target.closest("input")) e.preventDefault();});
    listen(window,"pointerdown",e=>{if(drag && e.pointerId!==drag.id) cancel();},{capture:true});
    listen(root,"pointerdown",begin);
    listen(root,"pointermove",move);
    listen(root,"pointerup",finish);
    for (const event of ["pointercancel","lostpointercapture"])
      listen(root,event,e=>{if(drag?.id===e.pointerId)cancel();});
    listen(window,"blur",cancel);
    listen(document,"visibilitychange",cancel);
    const observer = new ResizeObserver(()=>{cancel();render();});
    observer.observe(ruler);
    render();
    return {render,destroy(){
      controller.abort();
      observer.disconnect();
      if (drag) release();
      root.replaceChildren();
      root.classList.remove("lf-clock");
    }};
  };
})();
