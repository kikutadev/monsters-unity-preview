// Project Unity's evaluated joints into a CSS-pixel overlay. Only world-space
// changes leave this file. Dragging, including a path, freezes the camera basis.
window.directionStage = function directionStage(root, api) {
  const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
  const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
  const pos = (x,y,z=0) => ({x,y,z});
  const plus = (a,b) => pos(a.x+b.x,a.y+b.y,a.z+b.z);
  const sub = (a,b) => pos(a.x-b.x,a.y-b.y,a.z-b.z);
  const scale = (a,s) => pos(a.x*s,a.y*s,a.z*s);
  const dot = (a,b) => a.x*b.x+a.y*b.y+a.z*b.z;
  const len = a => Math.hypot(a.x,a.y,a.z);
  const orig = p => pos(p.ox,p.oy,p.oz);
  const joint = (f,id) => f?.points.find(p=>p.id===id);
  const actual = p => pos(p.u*w,p.v*h);
  const unit = a => scale(a,1/(len(a)||1));
  const lerp = (a,b,t) => plus(scale(a,1-t),scale(b,t));
  const axes = {x:pos(1,0),y:pos(0,1),z:pos(0,0,1)};
  const mint='#79e6cb', amber='#ffc36f', white='#f6fbff', slate='#101c24';
  const canvas=document.createElement('canvas'), g=canvas.getContext('2d');
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;transform:none;touch-action:none;pointer-events:auto;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;cursor:grab';
  canvas.setAttribute('aria-label','部位を選択。空白をドラッグして回転、二本指で移動・拡大');
  const bar=document.createElement('div');
  bar.style.cssText='position:absolute;bottom:6px;left:50%;transform:translateX(-50%);display:flex;gap:4px;max-width:96%;overflow:auto;overscroll-behavior:contain';
  root.append(canvas,bar);
  const abort=new AbortController();
  const on=(el,type,fn)=>el.addEventListener(type,fn,{passive:false,signal:abort.signal});
  for(const name of ['touchstart','touchmove','contextmenu','dragstart','selectstart'])
    on(canvas,name,e=>{if(e.cancelable)e.preventDefault()});

  let w=0,h=0,gesture=null,pending=null,armed=false,picking=null,candidates=[],crossings=[],lastBar='',ghostSide=0;
  const pointers=new Map();
  const base = f => f.points[0];
  function project(p,f=api.s.frame) {
    const a=base(f), d=sub(p,a);
    return pos(w*(a.u+dot(d,f.right)/dot(f.right,f.right)), h*(a.v-dot(d,f.up)/dot(f.up,f.up)));
  }
  function screenDelta(d,f,axis) {
    if(!axes[axis]) return plus(scale(f.right,d.x/w),scale(f.up,-d.y/h));
    const a=axes[axis], q=sub(project(plus(a,base(f)),f),actual(base(f)));
    return scale(a,dot(d,q)/Math.max(16,dot(q,q)));
  }
  function rotation(d,f,axis) {
    const v=axes[axis]?scale(axes[axis],d.x-d.y):plus(scale(unit(f.up),d.x),scale(unit(f.right),d.y));
    const half=len(v)*Math.PI/Math.max(320,w);
    const q=scale(unit(v),Math.sin(half));
    return {qx:q.x,qy:q.y,qz:q.z,qw:Math.cos(half)};
  }
  // Align observations by the *original* trunk, including yaw. Changes to
  // the trunk itself must remain visible in body coordinates.
  function space(frame,ref,body) {
    if(!body) return p=>p;
    const from=joint(frame,frame.chest), to=joint(ref,ref.chest);
    if(!from||!to) return p=>p;
    const yaw=f=>f.forward?Math.atan2(f.forward.z,f.forward.x):0;
    const a=yaw(ref)-yaw(frame), c=Math.cos(a), s=Math.sin(a);
    return p=>{
      const d=sub(p,orig(from));
      return plus(orig(to),pos(c*d.x-s*d.z,d.y,s*d.x+c*d.z));
    };
  }
  function track(s) {
    const id=s.selected||(s.frame.chest||"root");
    const samples=api.samples().filter(f=>f.us>=s.start&&f.us<=s.end&&joint(f,id));
    const frames=Array.from(new Map(samples.map(f=>[f.us,f])).values()).sort((a,b)=>a.us-b.us);
    return frames.map(f=>{
      const p=joint(f,id), show=space(f,s.frame,s.body);
      const a=show(orig(p)), b=show(p);
      return {f,us:f.us,a,b,original:project(a),point:project(b)};
    });
  }
  function line(points,color,width=1,dash=[]) {
    if(points.length<2)return;
    g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);g.beginPath();
    for(const p of points)g.lineTo(p.x,p.y);
    g.stroke();g.setLineDash([]);
  }
  function circle(p,r,color,fill=true) {
    g.beginPath();g.arc(p.x,p.y,r,0,2*Math.PI);
    if(fill){g.fillStyle=color;g.fill()}
    else {g.strokeStyle=color;g.lineWidth=1.8;g.stroke()}
  }
  function arrow(a,b,color) {
    if(dist(a,b)<5)return;
    const d=scale(sub(b,a),6/dist(a,b)), n=pos(-d.y*.55,d.x*.55);
    line([plus(sub(b,d),n),b,sub(sub(b,d),n)],color,2);
  }
  function label(p,text,color,offset=-41) {
    g.font='600 12px system-ui,sans-serif';
    const width=Math.min(w-10,g.measureText(text).width+18);
    const x=clamp(p.x-width/2,5,w-width-5),y=clamp(p.y+offset,4,h-27);
    g.fillStyle='#0b161eed';g.beginPath();g.roundRect(x,y,width,22,6);g.fill();
    g.fillStyle=color;g.fillText(text,x+9,y+15,Math.max(1,width-18));
    return pos(x+width/2,y+11);
  }
  function skeleton(f,show,color) {
    const byId=new Map(f.points.map(p=>[p.id,show(p)]));
    for(const p of f.points) {
      const q=byId.get(p.parent);
      if(q)line([q,byId.get(p.id)],color,1.4);
    }
    for(const p of f.points)circle(byId.get(p.id),p.editable?3:2,color,p.editable);
  }
  function trace(s,t) {
    if(t.length<2)return;
    const source="#89e7ff",differs=t.some(i=>dist(i.original,i.point)>.7);
    const base=t.map(i=>i.original);line(base,"#112230",4);
    line(base,source,1.9,[4,4]);
    if(differs)line(t.map(i=>i.point),mint,2);
    const first=base[0],last=base.at(-1),close=dist(first,last)<23;
    circle(first,4,source,false);circle(last,4,source);
    if(!s.quietAnnotations||s.mode==="path"){
      label(first,"始",source,close?-19:-12);label(last,"終",source,close?17:-12);
    }
    // Dots use equal intervals even if playback was sampled irregularly.
    const start=t[0].us, end=t.at(-1).us, interval=Math.max(40000,(end-start)/40);
    let j=1,prev=t[0].point;
    for(let us=start;us<=end;us+=interval) {
      while(j<t.length-1&&t[j].us<us)j++;
      const a=t[j-1],b=t[j],p=lerp(a.point,b.point,(us-a.us)/(b.us-a.us));
      const ink=differs?mint:source;
      circle(p,2.3,ink);
      if(dist(prev,p)>35){arrow(prev,p,ink);prev=p}
    }
    if(s.ghosts) {
      for(const k of [-2,2,-1,1]) {
        if((ghostSide===1&&k>0)||(ghostSide===2&&k<0))continue;
        const us=s.frame.us+k*80000;
        const i=t.reduce((a,b)=>Math.abs(a.us-us)<Math.abs(b.us-us)?a:b);
        if(Math.abs(i.us-us)>39999)continue;
        const show=space(i.f,s.frame,s.body);
        const color=k<0?'#a6c6ff':mint;
        g.globalAlpha=Math.abs(k)===1 ? .66 : .36;
        skeleton(i.f,p=>project(show(p)),color);
        label(i.point,((i.us-s.frame.us)>0?'+':'')+((i.us-s.frame.us)/1e6).toFixed(2),color,k*24-10);
      }
      g.globalAlpha=1;
    }
  }
  function guides(s) {
    const f=s.frame, p=joint(f,s.selected);
    if(s.mode==='path'||s.trail||s.ghosts)trace(s,track(s));
    if(s.mode==='pose'){
      skeleton(f,actual,'#bef9fa77');
      const chest=joint(f,f.chest), pelvis=joint(f,f.pelvis);
      if(chest&&pelvis&&f.forward){
        line([actual(chest),actual(pelvis)],white,1.4);
        const a=actual(chest),b=project(plus(chest,scale(f.forward,len(f.right)*42/w)));
        line([a,b],mint,1.5);arrow(a,b,mint);
      }
    }
    for(const q of f.points)if(q.contact===1&&q.pinnable){
      g.fillStyle='#79e6cb88';g.beginPath();g.ellipse(q.u*w,q.v*h,12,3,0,0,Math.PI*2);g.fill();
    }
    let note=0;
    for(const item of s.doc.items) {
      if(!item.enabled||f.us<item.us||f.us>(item.end??item.us))continue;
      const q=joint(f,item.part);
      if(item.type==='pin'&&q) {
        const a=project(item),b=actual(q);
        line([a,b],amber,2);circle(a,7,amber,false);
        label(a,'🔒',amber,10);
      }
      if(!s.quietAnnotations&&item.type==='note'&&(q||!item.part)) {
        const a=q?actual(q):pos(w/2,0),color=item.kind==='残す'?mint:amber;
        const b=label(a,item.kind+'　'+item.text,color,20+note++*24);
        if(q){line([b,a],color);arrow(b,a,color)}
      }
    }
    if(!p)return;
    const a=actual(p),o=project(orig(p));
    if(dist(a,o)>2) {line([o,a],white,1.5,[3,3]);circle(o,5,white,false)}
    if(p.limited&&Number.isFinite(p.tx)) {
      const b=project(pos(p.tx,p.ty,p.tz));
      line([a,b],amber,2,[3,3]);circle(b,8,amber,false);
    }
    const edit=canEdit(s,p)&&s.mode==='pose';
    circle(a,6,slate);circle(a,4,mint,p.editable);
    if(edit) {
      circle(a,16,mint,false);
      if(s.rotate) arrow(plus(a,pos(7,-16)),plus(a,pos(14,-8)),mint);
      else for(const d of [pos(1,0),pos(-1,0),pos(0,1),pos(0,-1)])
        line([plus(a,scale(d,10)),plus(a,scale(d,21))],mint,2);
    }
    if(!s.quietAnnotations)label(a,p.label+(p.limited?'　可動限界':''),p.limited?amber:mint,edit?-49:-36);
  }

  function canEdit(s,p) {
    return !!p?.editable&&!s.frame.reason&&(!s.rotate||s.mode!=='pose'||p.rotatable);
  }
  // Preserve time spent resting. Each sample keeps its original depth,
  // even when a stroke passes over itself several times.
  function cumulative(points,distance) {
    let sum=0;
    const values=points.map((p,i)=>i?(sum+=distance(p,points[i-1])):0);
    return values.map(v=>sum>1e-6?v/sum:0);
  }
  function curve(d) {
    const {rows,frame,stroke,center,delta,body,inkSpeed}=d;
    const first=rows[0].us,last=rows.at(-1).us;
    const along=cumulative(rows,(a,b)=>len(sub(a.a,b.a)));
    const marks=cumulative(stroke,inkSpeed?(a,b)=>Math.max(0,a.ms-b.ms):dist);
    let j=1;
    return rows.map((row,i)=>{
      let p;
      if(center!=null) {
        const r=Math.min(1,Math.abs(row.us-center)/((last-first)*.25));
        p=plus(row.point,scale(delta,(1+Math.cos(Math.PI*r))/2));
      } else {
        const progress=inkSpeed||!along.at(-1)?(row.us-first)/(last-first):along[i];
        while(j<stroke.length-1&&marks[j]<progress)j++;
        const fraction=(progress-marks[j-1])/(marks[j]-marks[j-1]||1);
        p=lerp(stroke[j-1],stroke[j],clamp(fraction,0,1));
      }
      const desired=plus(row.a,screenDelta(sub(p,row.original),frame,'all'));
      const undo=space(frame,row.f,body);
      return {p,value:{us:row.us,...sub(undo(desired),undo(row.a))}};
    });
  }
  function passes(rows,a) {
    // A continuous run of nearby segments is one pass. Keep the nearest
    // projected point for each run rather than guessing at a crossing.
    const hits=[];
    let nearest=null;
    for(let i=1;i<rows.length;i++){
      const u=rows[i-1],v=rows[i],d=sub(v.point,u.point);
      const r=clamp(dot(sub(a,u.point),d)/(dot(d,d)||1),0,1);
      const distance=dist(lerp(u.point,v.point,r),a);
      if(distance<=14) {
        if(!nearest||distance<nearest.distance)
          nearest={distance,us:Math.round(u.us+r*(v.us-u.us))};
      } else if(nearest){hits.push(nearest);nearest=null}
    }
    if(nearest)hits.push(nearest);
    return hits;
  }
  function actions(s) {
    const buttons=[];
    const add=(text,fn)=>buttons.push({text,fn});
    if(pending) {
      add('軌道を確定',()=>{
        const values=pending.points.map(i=>i.value);
        pending=null;api.previewPath(null);api.path(values);render();
      });
      add('戻る',cancel);
    } else if(gesture?.kind==='pose'||gesture?.kind==='curve'||armed) add('取消',cancel);
    else if(crossings.length){
      for(const c of crossings)add((c.us/1e6).toFixed(3)+'秒',()=>{
        crossings=[];api.seek(c.us);render();
      });
      add('戻る',cancel);
    } else {
      if(s.ghosts&&s.guides)add(['残像 前後','残像 過去','残像 未来'][ghostSide],()=>{
        ghostSide=(ghostSide+1)%3;render();
      });
      if(candidates.length>1&&candidates.includes(s.selected))
        add('奥の部位 › '+candidates.length,()=>{
          api.select(candidates[(candidates.indexOf(api.s.selected)+1)%candidates.length]);
        });
      if(s.mode==='path'&&canEdit(s,joint(s.frame,s.selected)))
        add('描き直す',armPath);
    }
    const key=JSON.stringify(buttons.map(b=>b.text));
    if(key===lastBar)return;
    lastBar=key;
    bar.replaceChildren(...buttons.map(({text,fn})=>{
      const b=document.createElement('button');
      b.textContent=text;b.type='button';b.onclick=fn;
      b.style.cssText='width:auto;flex:none;min-width:44px;height:44px;touch-action:manipulation;background:#101c24ed;color:#baf9e9;font-size:13px';
      return b;
    }));
  }
  function ready(rows) {
    const s=api.s;
    if(rows.length>=2&&rows[0].us-s.start<=40000&&s.end-rows.at(-1).us<=40000)return true;
    api.message('軌道を取得中です。区間全体の線が出てから描いてください。');
    return false;
  }
  // The side panel may arm drawing only after selecting a target and entering
  // its path action. A tap in observation mode remains selection only.
  function armPath() {
    const s=api.s;
    if(s.mode!=='path'||!canEdit(s,joint(s.frame,s.selected))||gesture||pending||!ready(track(s)))return false;
    api.update({playing:false,guides:true});armed=true;render();return true;
  }
  function render() {
    const s=api.s;
    if(!w||!h)return;
    g.clearRect(0,0,w,h);
    const valid=d=>s.mode==='path'&&s.selected===d.part&&d.start===s.start&&d.end===s.end&&d.body===s.body;
    if(pending&&!valid(pending)){pending=null;api.previewPath(null)}
    if(s.mode!=='path'){armed=false;crossings=[]}
    actions(s);
    if(!s.frame?.points.length)return;
    if(s.guides)guides(s);
    if(gesture?.kind==='curve') {
      line(gesture.center==null?gesture.stroke:curve(gesture).map(i=>i.p),amber,2.3);
    } else if(pending){
      const rowByUs=new Map(pending.rows.map(i=>[i.us,i]));
      const points=pending.points.map(({value})=>{
        const f=rowByUs.get(value.us).f;
        const p=orig(joint(f,pending.part));
        return project(space(f,s.frame,pending.body)(plus(p,value)));
      });
      line(points,amber,2.3,[6,3]);
      label(pos(w/2,h),'白：元　橙：希望　緑：案',white,-78);
    } else if(armed)label(pos(w/2,h),'始点から終点まで一筆で描く',mint,-78);
    canvas.style.cursor=armed?'crosshair':gesture?'grabbing':'grab';
  }
  function resize() {
    const r=canvas.getBoundingClientRect(),scale=Math.min(3,devicePixelRatio||1);
    if(w===r.width&&h===r.height&&canvas.width===Math.round(w*scale))return;
    w=r.width;h=r.height;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    g.setTransform(scale,0,0,scale,0,0);g.lineCap='round';g.lineJoin='round';
    cancel();
  }
  const observer=new ResizeObserver(resize);
  function release() {
    const ids=[...pointers.keys()];
    pointers.clear();
    for(const id of ids)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  }
  function cancel() {
    const path=!!pending;
    const preview=gesture?.kind==='pose'&&gesture.delta;
    gesture=null;pending=null;armed=false;crossings=[];picking=null;
    release();
    if(preview)api.preview(null);
    if(path)api.previewPath(null);
    render();
  }
  function location(e) {
    const r=canvas.getBoundingClientRect();
    return {...pos(e.clientX-r.left,e.clientY-r.top),ms:e.timeStamp};
  }
  function pick({seq,ids}) {
    if(!picking||picking.seq!==seq||!api.s.frame?.points.length)return;
    const {near}=picking;
    picking=null;
    candidates=[...new Set([...ids,...near])].filter(id=>joint(api.s.frame,id));
    if(candidates.length)api.select(candidates[0]);
    render();
  }
  function camera(v,patch) {
    candidates=[];picking=null;
    const view={...v,...patch};
    view.zoom=clamp(view.zoom,.5,4);
    view.pitch=clamp(view.pitch,-30,89.99);
    view.yaw=((view.yaw+540)%360+360)%360-180;
    api.update({view});
  }
  function pinch() {
    if(gesture?.kind==='pose'&&gesture.delta)api.preview(null);
    armed=false;picking=null;
    const [a,b]=pointers.values();
    gesture={kind:'pinch',view:api.s.view,origin:lerp(a,b,.5),span:Math.max(1,dist(a,b)),frame:api.s.frame};
    render();
  }
  on(canvas,'pointerdown',e=>{
    if(e.button>2||!api.s.frame?.points.length||pending)return;
    e.preventDefault();
    const s=api.s,f=s.frame,a=location(e),p=joint(f,s.selected);
    pointers.set(e.pointerId,a);
    try{canvas.setPointerCapture(e.pointerId)}catch{cancel();return}
    if(pointers.size>=2){pinch();return}
    picking=null;
    gesture={kind:e.button===1?'pan':e.button===2?'orbit':'tap',origin:a,frame:f,view:s.view,
      axis:s.axis,rotate:s.rotate,part:s.selected,start:s.start,end:s.end,body:s.body,inkSpeed:s.inkSpeed};
    if(e.button!==0)return;
    if(s.mode==='pose'&&s.guides&&canEdit(s,p)&&dist(a,actual(p))<=23)gesture.kind='pose';
    if(s.mode==='path'&&s.guides&&canEdit(s,p)) {
      const rows=track(s),hits=armed?[]:passes(rows,a);
      const current=hits.find(c=>Math.abs(c.us-f.us)<20000);
      if(hits.length>1&&!current) {
        crossings=hits;gesture=null;release();api.update({playing:false});
        api.message('どの時刻の軌道を動かしますか？');render();return;
      }
      if(armed||hits.length) {
        if(!ready(rows)){cancel();return}
        Object.assign(gesture,{kind:'curve',rows,stroke:[a],center:(current||hits[0])?.us,delta:pos(0,0)});
        armed=false;
      }
    }
    crossings=[];
    if(s.playing)api.update({playing:false});
    render();
  });
  function move(e) {
    if(!pointers.has(e.pointerId)||!gesture)return;
    const a=location(e),d=gesture,v=d.view,f=d.frame;
    pointers.set(e.pointerId,a);
    if(d.kind==='pinch'&&pointers.size<2)return;
    const [one,two]=pointers.values();
    const diff=sub(two?lerp(one,two,.5):a,d.origin);
    if(d.kind==='pan'||d.kind==='pinch') {
      const zoom=two?v.zoom*dist(one,two)/d.span:v.zoom;
      camera(v,{zoom,panX:v.panX-len(f.right)*diff.x/w,panY:v.panY+len(f.up)*diff.y/h});
      return;
    }
    if(d.kind==='tap'&&len(diff)>5)d.kind='orbit';
    if(d.kind==='orbit'){camera(v,{yaw:v.yaw+diff.x*.55,pitch:v.pitch+diff.y*.35});return}
    if(d.kind==='pose'||d.kind==='curve'){
      if(a.x<0||a.y<0||a.x>w||a.y>h||d.part!==api.s.selected||api.s.mode!==(d.kind==='pose'?'pose':'path')){
        cancel();return;
      }
      if(!d.moved&&len(diff)<3)return;
      d.moved=true;
      if(d.kind==='pose') {
        d.delta=d.rotate?rotation(diff,f,d.axis):screenDelta(diff,f,d.axis);
        api.preview(d.delta);
      } else {
        d.delta=diff;d.stroke.push(a);render();
      }
    }
  }
  on(canvas,'pointermove',move);
  on(canvas,'pointerup',e=>{
    if(!pointers.has(e.pointerId))return;
    if(gesture&&dist(pointers.get(e.pointerId),location(e))>.01)move(e);
    pointers.delete(e.pointerId);
    if(pointers.size||!gesture)return;
    const d=gesture;
    gesture=null;
    if(d.kind==='tap') {
      const near=d.frame.points.filter(p=>dist(d.origin,actual(p))<=23)
        .sort((a,b)=>a.depth-b.depth).map(p=>p.id);
      picking={seq:d.frame.seq,near};
      api.pick(d.frame.seq,d.origin.x/w,d.origin.y/h);
    }
    if(d.kind==='pose'&&d.moved){
      if(!(Math.hypot(d.delta.x??d.delta.qx,d.delta.y??d.delta.qy,d.delta.z??d.delta.qz)>1e-8)){
        api.preview(null);api.message('軸が見える向きにカメラを回してください。');
      } else api.key(d.delta);
    }
    if(d.kind==='curve'&&d.moved){
      if(d.inkSpeed&&e.timeStamp>d.stroke.at(-1).ms)d.stroke.push(location(e));
      pending={...d,points:curve(d)};
      api.previewPath(pending.points.map(i=>i.value));
    }
    render();
  });
  for(const type of ['lostpointercapture','pointercancel'])
    on(canvas,type,e=>{if(pointers.has(e.pointerId))cancel()});
  on(canvas,'wheel',e=>{
    e.preventDefault();
    const v=api.s.view;
    if(!gesture&&!pending&&!armed)camera(v,{zoom:v.zoom*Math.exp(-e.deltaY*.001)});
  });
  on(window,'blur',cancel);
  on(document,'visibilitychange',()=>{if(document.hidden)cancel()});
  on(window,'keydown',e=>{if(e.key==='Escape')cancel()});
  observer.observe(canvas);resize();
  return {render,cancel,pick,armPath,setCandidates(ids){candidates=[...new Set(ids)].filter(id=>joint(api.s.frame,id));render();},get pending(){return !!(pending||armed||gesture?.kind==='pose'||gesture?.kind==='curve')},
    destroy(){abort.abort();observer.disconnect();cancel();canvas.remove();bar.remove()}};
};
