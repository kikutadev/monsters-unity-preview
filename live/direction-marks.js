// These are instructions over the observed pose, not edits to Unity's motion.
// Path points are in the captured orthographic viewport, not device pixels.
(() => {
  const ns="http://www.w3.org/2000/svg", limit=96;
  const labels={path:"軌道を描く",hold:"姿勢を保つ",contact:"接地を保つ",start:"ここで動き始める",stop:"ここで動きを止める"};
  const cameraKeys=["yaw","pitch","zoom","panX","panY"];
  const snap=v=>v&&{...Object.fromEntries(cameraKeys.map(k=>[k,Number(v[k]??0)])),
    follow:!!v.follow,...(v.inspect?{inspect:v.inspect,kind:v.kind}:{} )};
  const wrap=a=>((a%360)+540)%360-180;
  const sameView=(a,b)=>a&&b&&a.follow===b.follow&&
    (a.inspect!=="isolate"&&b.inspect!=="isolate"||a.inspect===b.inspect&&a.kind===b.kind)&&cameraKeys.every(k=>
    Math.abs(k==="yaw"?wrap(a[k]-b[k]):(a[k]??0)-(b[k]??0))<(k==="pitch"||k==="yaw"?.51:.026));
  const unit=n=>Math.round(Math.max(0,Math.min(1,n))*10000)/10000;
  // Match both UpdateView's orthographic aspect and the preview's portrait
  // zoom reduction. Keep a path anchored when replayed in a different layout.
  const verticalSpan=(aspect,zoom=1)=>Math.max(1,1/Math.max(.1,aspect))/
    Math.max(.5,zoom*Math.min(1,Math.max(1,aspect)/1.4));

  function attach({panel,stage,canvas,onChange}){
    const lifetime=new AbortController(),{signal}=lifetime;
    const text=(el,content)=>{if(el.textContent!==content)el.textContent=content};
    const create=(tag,parent,className)=>{
      const e=document.createElement(tag);
      if(className)e.className=className;
      parent.append(e);return e;
    };
    const controls=create("div",panel,"markActions"), state=create("div",panel,"markState"),
      status=create("p",panel,"markStatus");
    controls.setAttribute("role","group");controls.setAttribute("aria-label","動き方の指示");
    status.setAttribute("role","status");status.setAttribute("aria-live","polite");
    const button=(parent,text,click)=>{
      const b=create("button",parent);b.type="button";b.textContent=text;b.addEventListener("click",click);return b;
    };
    const draw=button(controls,labels.path,arm);
    button(controls,labels.hold,()=>saveKind("hold"));
    button(controls,labels.contact,()=>saveKind("contact"));
    const timing=create("details",controls,"markTiming");
    create("summary",timing).textContent="タイミング";
    const timingActions=create("div",timing,"markTimingActions");
    button(timingActions,labels.start,()=>saveKind("start"));
    button(timingActions,labels.stop,()=>saveKind("stop"));
    const name=create("span",state,"markLabel");
    const restore=button(state,"描いた視点へ",()=>context?.restoreView?.(value.view));
    const erase=button(state,"動きの指示を削除",()=>{cancel();save(null);draw.focus({preventScroll:true})});
    const overlay=document.createElementNS(ns,"svg");
    overlay.id="dMarkOverlay";
    overlay.setAttribute("role","group");
    overlay.setAttribute("aria-label","動かしたい軌道を描く。矢印キーとEnterでも指定できます。");
    overlay.setAttribute("tabindex","-1");
    overlay.style.cssText="position:absolute;z-index:1;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;-webkit-user-drag:none;";
    const shadow=document.createElementNS(ns,"path"), line=document.createElementNS(ns,"path"), tail=document.createElementNS(ns,"circle");
    for(const [el,stroke,width] of [[shadow,"#081015",6],[line,"#ffda79",3]]){
      el.setAttribute("fill","none");el.setAttribute("stroke",stroke);el.setAttribute("stroke-width",width);
      el.setAttribute("stroke-linejoin","round");el.setAttribute("stroke-linecap","round");
    }
    tail.setAttribute("r","3");tail.setAttribute("fill","#ffda79");tail.setAttribute("stroke","#081015");
    overlay.append(shadow,line,tail);stage.append(overlay);
    for(const type of ["contextmenu","selectstart","dragstart","wheel","touchstart","touchmove","touchend"])
      overlay.addEventListener(type,e=>{if(armed&&e.cancelable)e.preventDefault()},{passive:false});

    let context=null,value=null,armed=false,gesture=null,keyboard=null;
    const box=()=>canvas.getBoundingClientRect();
    function render(){
      const r=box(), s=stage.getBoundingClientRect(), w=Math.max(1,r.width),h=Math.max(1,r.height),a=w/h;
      const matching=value?.kind==="path"&&sameView(value.view,context?.view);
      const showing=!!context&&context.visible!==false&&matching;
      overlay.style.display=armed||showing?"block":"none";
      overlay.style.pointerEvents=armed?"auto":"none";overlay.style.cursor=armed?"crosshair":"";
      overlay.setAttribute("aria-hidden",String(!armed));
      overlay.style.left=(r.left-s.left+stage.scrollLeft)+"px";
      overlay.style.top=(r.top-s.top+stage.scrollTop)+"px";
      overlay.style.width=w+"px";overlay.style.height=h+"px";
      overlay.setAttribute("viewBox","0 0 "+Math.max(1,w)+" "+Math.max(1,h));
      let points=gesture?.points||keyboard||null, fa=a;
      if(!points&&!armed&&showing){points=value.points;fa=value.aspect}
      let d="";
      if(points?.length){
        const zoom=context?.view?.zoom;
        const factor=verticalSpan(fa,zoom)/verticalSpan(a,zoom), horizontal=fa/a*factor;
        const coords=points.map(([x,y])=>[(.5+(x-.5)*horizontal)*w,(.5+(y-.5)*factor)*h]);
        d="M "+coords.map(p=>p.join(" ")).join(" L ");
        if(coords.length>1){
          const [endX,endY]=coords.at(-1);
          const prev=coords.findLast(p=>Math.hypot(endX-p[0],endY-p[1])>=2)||coords[0];
          const angle=Math.atan2(endY-prev[1],endX-prev[0]), size=11;
          d+=" M "+[endX-size*Math.cos(angle-.47),endY-size*Math.sin(angle-.47)].join(" ")+" L "+[endX,endY].join(" ")+" L "+
            [endX-size*Math.cos(angle+.47),endY-size*Math.sin(angle+.47)].join(" ");
        }
        tail.setAttribute("cx",coords[0][0]);tail.setAttribute("cy",coords[0][1]);
      }
      tail.style.display=points?.length?"":"none";
      shadow.setAttribute("d",d);line.setAttribute("d",d);
      text(draw,armed?"描画をやめる":value?.kind==="path"?"軌道を描き直す":labels.path);
      draw.setAttribute("aria-pressed",String(armed));draw.disabled=context?.visible===false;
      state.hidden=!value||armed;
      text(name,value?.kind==="path"?"軌道を記録":labels[value?.kind]||"");
      restore.hidden=!(value?.kind==="path"&&!matching&&context?.restoreView);
      text(status,armed?"画面をなぞって、動かしたい向きと軌道を描きます。":
        value?.kind==="path"&&!matching?"軌道は描いた視点で表示します。":"");
    }
    function save(next){value=next;render();onChange(next)}
    function saveKind(kind){if(!context)return;cancel();save({v:1,kind});timing.open=false}
    function arm(){
      if(armed){cancel();draw.focus({preventScroll:true});return}
      if(!context?.view||context.visible===false||box().width<1||box().height<1)return;
      armed=true;keyboard=null;render();overlay.focus({preventScroll:true});
    }
    function cancel(){
      const id=gesture?.id;gesture=null;keyboard=null;armed=false;
      if(id!=null&&overlay.hasPointerCapture(id))overlay.releasePointerCapture(id);
      render();
    }
    function show(next,nextContext){
      const targetChanged=context?.part!==nextContext?.part||(context?.anchor??context?.from)!==(nextContext?.anchor??nextContext?.from);
      const viewChanged=context?.view&&nextContext?.view&&!sameView(context.view,nextContext.view);
      context=nextContext||null;
      if(armed&&(!context||context.visible===false||targetChanged||viewChanged))cancel();
      value=next||null;
      panel.hidden=!context;
      render();
    }
    function sample(event,r){
      return [unit((event.clientX-r.left)/r.width),unit((event.clientY-r.top)/r.height)];
    }
    function append(points,p,w,h,minDistance=2){
      const [x,y]=points.at(-1)||p;
      if(points.length===0||Math.hypot((p[0]-x)*w,(p[1]-y)*h)>=minDistance)points.push(p);
      if(points.length>limit*2)points.splice(0,points.length,...points.filter((_,i)=>i%2===0||i===points.length-1));
    }
    function finish(points,a,savedView){
      const kept=points.length<=limit?points:Array.from({length:limit},(_,i)=>points[Math.round(i*(points.length-1)/(limit-1))]);
      cancel();save({v:1,kind:"path",points:kept,aspect:Math.round(a*100000)/100000,view:savedView});
      draw.focus({preventScroll:true});
    }
    overlay.addEventListener("pointerdown",event=>{
      if(!armed)return;
      event.preventDefault();
      if(gesture||event.isPrimary===false){cancel();return}
      if(event.button!==0)return;
      const r=box();keyboard=null;
      gesture={id:event.pointerId,r,view:snap(context.view),points:[sample(event,r)]};
      try{overlay.setPointerCapture(event.pointerId)}catch{cancel();return}
      render();
    });
    overlay.addEventListener("pointermove",event=>{
      if(gesture?.id!==event.pointerId)return;
      event.preventDefault();
      const {r,points}=gesture;
      const events=event.getCoalescedEvents?.();
      for(const e of events?.length?events:[event])append(points,sample(e,r),r.width,r.height);
      render();
    });
    overlay.addEventListener("pointerup",event=>{
      if(gesture?.id!==event.pointerId)return;
      event.preventDefault();
      const {r,points,view}=gesture;
      append(points,sample(event,r),r.width,r.height,0.5);
      if(points.length<2||!points.some(p=>Math.hypot((p[0]-points[0][0])*r.width,(p[1]-points[0][1])*r.height)>=6)){
        gesture=null;render();return;
      }
      finish(points,r.width/r.height,view);
    });
    for(const type of ["pointercancel","lostpointercapture"])overlay.addEventListener(type,e=>{
      if(gesture?.id===e.pointerId){cancel();draw.focus({preventScroll:true})}
    });
    overlay.addEventListener("keydown",e=>{
      if(!armed||gesture)return;
      const deltas={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
      const [dx,dy]=deltas[e.key]||[];
      if(dx!=null){
        e.preventDefault();e.stopPropagation();
        const target=context.frame?.points?.find(p=>p.id===context.part);
        if(!keyboard){
          const start=[unit(target?.u??.5),unit(target?.v??.5)];
          keyboard=[start,start];
        }
        const [x,y]=keyboard[1], d=e.shiftKey?.10:.035;
        keyboard[1]=[unit(x+dx*d),unit(y+dy*d)];
        render();
      }else if(e.key==="Enter"&&keyboard){
        e.preventDefault();
        if(keyboard[0].some((v,i)=>v!==keyboard[1][i]))finish(keyboard,box().width/box().height,snap(context.view));
      }
    });
    window.addEventListener("keydown",e=>{
      if(armed&&e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();cancel();draw.focus({preventScroll:true})}
    },{capture:true,signal});
    window.addEventListener("blur",()=>{if(armed)cancel()},{signal});
    document.addEventListener("visibilitychange",()=>{if(document.hidden&&armed)cancel()},{signal});
    const observer=new ResizeObserver(()=>{
      if(gesture){
        const r=box(),old=gesture.r;
        if(Math.hypot(r.width-old.width,r.height-old.height,r.left-old.left,r.top-old.top)>1){cancel();return}
      }
      render();
    });
    observer.observe(canvas);
    show(null,null);
    return {show,cancel,destroy(){cancel();observer.disconnect();lifetime.abort();overlay.remove();}};
  }
  window.directionMarks={attach};
})();
