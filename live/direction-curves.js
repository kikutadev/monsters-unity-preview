// All times are integer microseconds. No integration state: scrubbing and
// reverse playback evaluate the same pose as forward playback.
(() => {
  "use strict";
  const zero = {x:0,y:0,z:0};
  const identity = {qx:0,qy:0,qz:0,qw:1};
  const ease = t => t*t*(3-2*t);
  function unit(x,y,z,w) {
    const n = Math.hypot(x,y,z,w);
    return n ? {qx:x/n,qy:y/n,qz:z/n,qw:w/n} : identity;
  }
  const quat = a => unit(a?.qx,a?.qy,a?.qz,a?.qw);

  // World-space composition: apply b first, then a.
  function rotation(a,b) {
    const {qx:x,qy:y,qz:z,qw:w} = quat(a);
    const {qx:i,qy:j,qz:k,qw:r} = quat(b);
    return unit(w*i+x*r+y*k-z*j, w*j+y*r+z*i-x*k,
                w*k+z*r+x*j-y*i, w*r-x*i-y*j-z*k);
  }
  function slerp(a,b,t) {
    const p=quat(a), q=quat(b);
    const dot=p.qx*q.qx+p.qy*q.qy+p.qz*q.qz+p.qw*q.qw;
    const angle=Math.acos(Math.min(1,Math.abs(dot)));
    const scale=v=>angle<1e-5?v:Math.sin(v*angle)/Math.sin(angle);
    const l=scale(1-t), r=scale(t)*(dot<0?-1:1);
    return unit(l*p.qx+r*q.qx,l*p.qy+r*q.qy,l*p.qz+r*q.qz,l*p.qw+r*q.qw);
  }
  function upper(points,us) {
    let lo=0,hi=points.length;
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      if(points[mid].us<=us) lo=mid+1;
      else hi=mid;
    }
    return lo;
  }
  function sourceTime({warp},us) {
    if(!warp?.length) return us;
    const i=upper(warp,us);
    if(!i||i===warp.length) return us;
    const a=warp[i-1], b=warp[i];
    return a.source+Math.round((b.source-a.source)*(us-a.us)/(b.us-a.us));
  }

  // Hermite slopes use adjacent velocities, with zero slope at turns and
  // plateaus. Dense samples retain their timing without stopping at each one.
  function slope(a,b,c,k) {
    if(!a||!c) return 0;
    const l=(b[k]-a[k])/(b.us-a.us), r=(c[k]-b[k])/(c.us-b.us);
    return l*r>0 ? 2*l*r/(l+r) : 0;
  }
  function track({start,end,cycle},values,keepEdges=false) {
    const byTime=new Map();
    for(const v of values) {
      if(v.us<start||v.us>end) continue;
      if(cycle&&v.us===end) {
        if(!byTime.has(start)) byTime.set(start,{...v,us:start});
      } else byTime.set(v.us,v);
    }
    if(!cycle&&!keepEdges) {
      byTime.set(start,{...zero,us:start});
      byTime.set(end,{...zero,us:end});
    }
    const points=Array.from(byTime.values()).sort((a,b)=>a.us-b.us);
    const n=points.length;
    if(!n) return ()=>({...zero,...identity});
    function at(i) {
      if(!cycle||i>=0&&i<n) return points[i];
      const p=points[(i%n+n)%n];
      return {...p,us:p.us+Math.floor(i/n)*(end-start)};
    }
    return us=>{
      const i=upper(points,us);
      const a=at(i-2),b=at(i-1),c=at(i),d=at(i+1);
      if(!b||!c) return keepEdges ? {...(b||c),...identity} : {...zero,...identity};
      const dt=c.us-b.us, t=(us-b.us)/dt, s=ease(t);
      const point=slerp(b,c,s);
      for(const k of ['x','y','z']) {
        point[k]=b[k]*(1-s)+c[k]*s+dt*t*(1-t)*
          ((1-t)*slope(a,b,c,k)-t*slope(b,c,d,k));
      }
      return point;
    };
  }

  function pose(doc,items,us) {
    const keys=items.filter(i=>i.type==='key').map(k=>({...zero,...k}));
    const authored=track(doc,keys);
    const base=authored(us);
    const stroke=items.findLast(i=>i.type==='path'&&i.us<=us&&us<=i.end);
    if(!stroke) return base;

    // A local stroke takes over only inside its own interval. Fade it into
    // the preexisting animation at both ends, unless it spans a closed loop.
    const start=Math.max(doc.start,stroke.us), end=Math.min(doc.end,stroke.end);
    const cycle=doc.cycle&&start===doc.start&&end===doc.end;
    if(end<=start||(!cycle&&(us===start||us===end))) return base;
    const interval={start,end,cycle};
    const path=track(interval,stroke.samples,true);
    const p=path(us);

    // Interpolate residuals instead of inserting a one-sample spike where
    // the author requested that the stroke pass through an existing key.
    const offsets=keys.filter(k=>k.us>=start&&k.us<=end).map(k=>{
      const v=path(k.us);
      return {us:k.us,x:k.x-v.x,y:k.y-v.y,z:k.z-v.z};
    });
    const d=track(interval,offsets)(us);
    const fade=Math.min(80000,(end-start)/4);
    const w=cycle?1:ease(Math.min(1,(us-start)/fade,(end-us)/fade));
    for(const k of ['x','y','z']) base[k]+=w*(p[k]+d[k]-base[k]);
    return base;
  }

  function constraint(doc,items,us) {
    // Give neighbouring locks separate release and approach windows.
    // Switching targets abruptly when two fades cross would jerk the limb.
    let last=null,next=null,active=null;
    const period=doc.end-doc.start;
    for(const item of items) {
      if(item.type!=='pin'&&item.type!=='hold') continue;
      if(item.us<=us&&us<=item.end) {
        if(!active||item.type==='pin') active=item;
        continue;
      }
      const past=us-item.end, future=item.us-us;
      const left=past<0&&doc.cycle?past+period:past;
      const right=future<0&&doc.cycle?future+period:future;
      if(left>0&&(!last||left<last.distance)) last={item,distance:left};
      if(right>0&&(!next||right<next.distance)) next={item,distance:right};
    }
    if(active) return {item:active,w:1};
    if(!last&&!next) return null;
    const closest=last&&(!next||last.distance<next.distance)?last:next;
    let fade=80000;
    if(last&&next) fade=Math.min(fade,(last.distance+next.distance)/2);
    if(!doc.cycle) fade=Math.min(fade,closest===last?
      doc.end-last.item.end:next.item.us-doc.start);
    if(closest.distance>=fade) return null;
    return {item:closest.item,w:1-closest.distance/fade};
  }

  function evaluate(doc,us) {
    if(us<doc.start||us>doc.end||doc.end<=doc.start) return [];
    if(doc.cycle&&us===doc.end) us=doc.start;
    const groups=new Map();
    for(const item of doc.items) {
      if(item.enabled===false||item.wish||item.type==='note'||item.end<doc.start||item.us>doc.end) continue;
      if(!groups.has(item.part)) groups.set(item.part,[]);
      groups.get(item.part).push(item);
    }
    const edits=[];
    for(const [id,items] of groups) {
      const value=pose(doc,items,us);
      const lock=constraint(doc,items,us);
      if(lock&&lock.w>0) {
        const {item,w}=lock, weight=ease(w);
        edits.push({id,pin:true,weight,body:!!item.body,x:item.x,y:item.y,z:item.z,
          dx:value.x,dy:value.y,dz:value.z,...slerp(value,item,weight)});
      } else if((doc.cycle||us>doc.start&&us<doc.end)&&
                items.some(i=>i.type==='key'||(i.type==='path'&&us>=i.us&&us<=i.end))) {
        // An authored zero offset holds the original world-space target
        // while a supporting joint (e.g. the chest) moves underneath it.
        edits.push({id,pin:false,...value});
      }
    }
    return edits;
  }
  window.directionCurves={evaluate,sourceTime,rotation};
})();
