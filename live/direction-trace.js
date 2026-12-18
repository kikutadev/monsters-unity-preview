// Samples are Unity camera projections of the actual, unedited movement.
(() => {
  const ink="#8ce7ff", edge="#081923";
  const finite=Number.isFinite;
  const orthographicScale=a=>Math.max(1,1/Math.max(.1,a));
  const length3=v=>v?Math.hypot(v.x,v.y,v.z):0;
  const pointAt=(frame,part)=>frame.points?.find(p=>p.id===(part||frame.chest||"root"))||
    (!part?frame.points?.find(p=>p.id==="root"):null);
  const viewKey=v=>v?JSON.stringify([v.yaw,v.pitch,v.zoom,v.panX,v.panY,v.follow]):"";
  const distance=(a,b)=>Math.hypot(b.x-a.x,b.y-a.y);
  const lerp=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,us:a.us+(b.us-a.us)*t});
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));

  function attach({stage,canvas}){
    const layer=document.createElement("canvas");
    layer.id="dTraceOverlay";layer.setAttribute("aria-hidden","true");
    layer.style.cssText="position:absolute;z-index:1;pointer-events:none;display:none";
    stage.insertBefore(layer,stage.querySelector(":scope > #dMarkOverlay"));
    const ctx=layer.getContext("2d"), picture=document.createElement("canvas"), inkCtx=picture.getContext("2d");
    let settings=null,lastFrames=null,lastAlignment="",projection=null,projectPart="",raf=0,painted=null;
    const queue=()=>{if(!raf)raf=requestAnimationFrame(draw)};
    function hide(){
      settings=null;layer.style.display="none";
      if(raf){cancelAnimationFrame(raf);raf=0}
    }
    function show(next){
      const frames=Array.isArray(next?.samples)?next.samples:next?.samples?.frames;
      if(!next?.visible||next.edited||!frames?.length){hide();return}
      const alignment=viewKey(next.view);
      if(lastFrames!==frames){
        lastFrames=frames;lastAlignment=alignment;projection=null;painted=null;
      }else if(lastAlignment&&alignment&&alignment!==lastAlignment){
        hide();return;
      }
      settings={...next,frames};queue();
    }
    new ResizeObserver(queue).observe(canvas);
    new ResizeObserver(queue).observe(stage);

    function draw(){
      raf=0;
      if(!settings||!ctx)return;
      const {frames,part,from,to,now,offset}=settings;
      if(!projection||projectPart!==part){
        projectPart=part;painted=null;
        projection=Array.from(new Map(frames.filter(f=>finite(f.us)).map(f=>[f.us,f])).values())
          .sort((a,b)=>a.us-b.us).map(f=>{
            const p=pointAt(f,part), a=length3(f.right)/length3(f.up);
            return p&&finite(p.u)&&finite(p.v)&&p.depth>0?{us:f.us,u:p.u,v:p.v,aspect:finite(a)&&a>0?a:0}:{us:f.us};
          });
      }
      const r=canvas.getBoundingClientRect(), parent=stage.getBoundingClientRect(), w=r.width,h=r.height;
      if(w<2||h<2){layer.style.display="none";return}
      const scale=Math.min(3,window.devicePixelRatio||1), width=Math.round(w*scale),height=Math.round(h*scale);
      if(layer.width!==width)layer.width=width;
      if(layer.height!==height)layer.height=height;
      layer.style.left=(r.left-parent.left-stage.clientLeft+stage.scrollLeft)+"px";
      layer.style.top=(r.top-parent.top-stage.clientTop+stage.scrollTop)+"px";
      layer.style.width=w+"px";layer.style.height=h+"px";
      const ox=finite(offset?.u)?offset.u:0, oy=finite(offset?.v)?offset.v:0;
      const geometry=[w,h,scale,from,to,ox,oy].join("/");
      if(painted?.geometry!==geometry){
        const aspect=w/h, rangeFrom=finite(from)?from:-Infinity, rangeTo=finite(to)?to:Infinity;
        const points=projection.map(p=>{
          if(!finite(p.u))return null;
          const a=p.aspect||aspect;
          const k=orthographicScale(a)/orthographicScale(aspect);
          return {x:(.5+(p.u-.5)*a/aspect*k+ox)*w,y:(.5+(p.v-.5)*k+oy)*h,us:p.us};
        });
        const sections=[];let section=[];
        function cut(){
          if(section.length)sections.push(section);
          section=[];
        }
        for(let i=0;i<points.length;i++){
          const p=points[i],q=points[i+1];
          if(!p){cut();continue}
          if(p.us>=rangeFrom&&p.us<=rangeTo)section.push(p);
          if(q&&q.us>p.us){
            if(p.us<rangeFrom&&q.us>rangeFrom)section.push(lerp(p,q,(rangeFrom-p.us)/(q.us-p.us)));
            if(p.us<rangeTo&&q.us>rangeTo&&rangeTo>=rangeFrom){
              section.push(lerp(p,q,(rangeTo-p.us)/(q.us-p.us)));cut();
            }
          }
        }
        cut();
        if(picture.width!==width)picture.width=width;
        if(picture.height!==height)picture.height=height;
        inkCtx.setTransform(scale,0,0,scale,0,0);inkCtx.clearRect(0,0,w,h);
        if(sections.length)paint(inkCtx,sections,w,h);
        painted={geometry,sections};
      }
      const {sections}=painted;
      if(!sections.length){layer.style.display="none";return}
      layer.style.display="block";
      ctx.resetTransform();ctx.clearRect(0,0,width,height);ctx.drawImage(picture,0,0);
      ctx.setTransform(scale,0,0,scale,0,0);ctx.lineJoin="round";
      const ticks=sections.find(s=>s[0].us<=now&&now<=s.at(-1).us);
      if(ticks){
        const i=ticks.findIndex(p=>p.us>=now);
        const p=i<=0||ticks[i].us===now?ticks[Math.max(0,i)]:
          lerp(ticks[i-1],ticks[i],(now-ticks[i-1].us)/(ticks[i].us-ticks[i-1].us));
        marker(ctx,p,"now","#f5fdff",ink,w,h);
      }
    }
    function onscreen(p,w,h){return p.x>=0&&p.x<=w&&p.y>=0&&p.y<=h}
    function marker(ctx,p,type,fill,outline,w,h){
      if(!onscreen(p,w,h))return;
      ctx.beginPath();
      if(type==="end")ctx.rect(p.x-3.8,p.y-3.8,7.6,7.6);
      else ctx.arc(p.x,p.y,type==="now"?4.6:4.3,0,2*Math.PI);
      ctx.strokeStyle=edge;ctx.lineWidth=4.4;ctx.stroke();
      ctx.fillStyle=fill;ctx.fill();
      ctx.strokeStyle=outline;ctx.lineWidth=1.6;ctx.stroke();
    }
    function paint(ctx,sections,w,h){
      ctx.lineJoin="round";ctx.lineCap="round";
      const all=sections.flat(),first=all[0],last=all.at(-1);
      const drawLine=(trace,color,px)=>{
        ctx.beginPath();ctx.moveTo(trace[0].x,trace[0].y);
        for(const p of trace.slice(1))ctx.lineTo(p.x,p.y);
        ctx.strokeStyle=color;ctx.lineWidth=px;ctx.stroke();
      };
      const arrow=(p,dx,dy,size=5)=>{
        const v=Math.hypot(dx,dy);
        if(v<=.01)return;
        const u=dx/v,t=dy/v;
        const tip={x:p.x+u*size*.75,y:p.y+t*size*.75};
        const back={x:tip.x-u*size,y:tip.y-t*size};
        const mark=[{x:back.x-t*size*.59,y:back.y+u*size*.59},tip,{x:back.x+t*size*.59,y:back.y-u*size*.59}];
        drawLine(mark,edge,4.1);drawLine(mark,ink,1.8);
      };
      let traveled=0,longest=0,direct=null;
      for(const segment of sections){
        if(segment.length<2)continue;
        const lengths=segment.slice(1).map((p,i)=>distance(segment[i],p)),sum=lengths.reduce((s,n)=>s+n,0);
        drawLine(segment,edge,4.6);
        ctx.setLineDash(sum>=18?[5,3]:[]);drawLine(segment,ink,2.1);ctx.setLineDash([]);
        traveled+=sum;
        const spacing=sum<90?sum/2:48, step=sum<90?sum:Math.max(64,Math.min(100,sum/3));
        let position=spacing,total=0;
        for(let i=0;i<lengths.length;i++){
          const a=segment[i],b=segment[i+1],d=lengths[i];
          if(d>longest){longest=d;direct=[a,b]}
          if(sum>=20&&d>0){
            while(position<=total+d&&position<sum-4){
              const m=lerp(a,b,(position-total)/d);
              arrow(m,b.x-a.x,b.y-a.y);position+=step;
            }
          }
          total+=d;
        }
      }
      const print=(s,x,y,color=ink)=>{
        ctx.font="bold 11px system-ui,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
        ctx.lineWidth=3.1;ctx.strokeStyle=edge;ctx.strokeText(s,x,y);
        ctx.fillStyle=color;ctx.fillText(s,x,y);
      };
      function label(p,s,dx,dy){
        if(!onscreen(p,w,h))return;
        const pos={x:clamp(p.x+dx,10,w-10),y:clamp(p.y+dy,8,h-8)};
        const d=distance(p,pos);
        if(d>14){
          const lead=[lerp(p,pos,7/d),lerp(p,pos,1-7/d)];
          drawLine(lead,edge,3);drawLine(lead,ink,1);
        }
        print(s,pos.x,pos.y);
      }
      // A projection can almost coincide even if the limb moves in 3D.
      // Separate the labels, not the data points; a detached chevron gives direction.
      const coincident=distance(first,last)<24;
      const rise=first.y<38?16:-16;
      marker(ctx,first,"start",edge,ink,w,h);marker(ctx,last,"end",ink,edge,w,h);
      label(first,"始",coincident?-17:0,rise);label(last,"終",coincident?17:0,last.y<38?16:-16);
      if(traveled<20&&direct&&longest>.20){
        const [a,b]=direct,m=lerp(a,b,.5),dy=m.y<h-37?19:-19;
        const annotation={x:clamp(m.x,13,w-13),y:clamp(m.y+dy,10,h-10)};
        if(onscreen(m,w,h))arrow(annotation,b.x-a.x,b.y-a.y,7);
      }else if(traveled<1&&onscreen(first,w,h)){
        print("軌道が重なる",clamp(first.x,38,w-38),clamp(first.y-rise-4,9,h-9));
      }
    }
    return {show,hide};
  }
  window.directionTrace={attach};
})();
