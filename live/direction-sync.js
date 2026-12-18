// Keep a durable device outbox; D1 is the shared record after a successful delivery.
(() => {
  if(location.origin!=="https://monsters-direction.game-preview-4op.pages.dev")return;
  const api="/api/motion-directions", prefix="monsters.motion-direction/outbox/1/";
  const migrated="monsters.motion-direction/migrated/1/";
  const filePrefix="life-foundry.motion-direction/1/";
  const client=crypto.randomUUID();
  const memory=new Map(), listeners=new Set();
  const canonical=value=>JSON.stringify(value,(_,obj)=>obj&&typeof obj==="object"&&!Array.isArray(obj)
    ? Object.fromEntries(Object.keys(obj).sort().map(k=>[k,obj[k]])) : obj);
  const keyOf=file=>filePrefix+canonical({...file.source,baseUs:0});
  const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
    new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
  const notify=text=>listeners.forEach(fn=>fn(text));
  let role, lane=Promise.resolve(), timer, waiting=700, shortage=false;
  function serialize(action){
    const result=lane.then(action);
    lane=result.catch(()=>{});
    return result;
  }
  async function call(route="",payload=null,keepalive=false){
    const options={cache:"no-store",credentials:"same-origin",mode:"same-origin",redirect:"error",
      signal:AbortSignal.timeout(10_000)};
    if(payload!==null){
      options.method="POST";
      options.headers={"Content-Type":"application/json"};
      options.body=JSON.stringify(payload);
      // Shared per-browser quota for pending keepalive request bodies.
      options.keepalive=keepalive && new TextEncoder().encode(options.body).length<56_000;
    }
    const response=await fetch(api+route,options);
    if(!response.ok)throw Object.assign(Error("D1 unavailable"),{status:response.status});
    return response.json();
  }
  function get(key){
    try {return memory.get(key) || localStorage.getItem(key);}
    catch {return memory.get(key);}
  }
  function put(key,value){
    try {localStorage.setItem(key,value);memory.delete(key);}
    catch {memory.set(key,value);shortage=true;}
  }
  function remove(key){
    memory.delete(key);
    try{localStorage.removeItem(key);}catch{}
  }
  function entries(){
    const keys=new Set(memory.keys());
    try { for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(prefix))keys.add(key);} }
    catch {}
    return [...keys].filter(key=>key.startsWith(prefix)).map(key=>[key,get(key)]).filter(([,raw])=>raw);
  }
  function unpack(raw){
    try {const v=JSON.parse(raw);if(v?.value&&v?.key===keyOf(v.value))return v;}catch{}
    return null;
  }
  function schedule(ms=700){
    clearTimeout(timer);
    timer=setTimeout(()=>flush().catch(()=>{}),ms);
  }
  function pendingStatus(error) {
    if(shortage) return "共有できるまで、画面を開いたまま接続を確認してください。";
    if(error?.status===401||error?.status===403) return "未共有の指示があります。アクセスリンクで接続してください。";
    if(error?.status===413) return "指示が大きすぎて共有できませんでした。";
    if(error?.status===422) return "この指示は共有できませんでした。";
    return "未共有の指示は、接続が戻ると自動で共有します。";
  }
  async function session(){
    if(role)return role;
    role=(await call("/session")).role;
    return role;
  }
  async function importLegacy(){
    let legacy;
    try {legacy=(window.readMotionDirections?.())?.drafts||[];}
    catch {return;}
    for(const value of legacy){
      const key=keyOf(value), marker=migrated+await sha(key);
      if(get(marker))continue;
      try {
        await call("",{value});
        put(marker,"1");
      }catch(error){
        // A single overlarge or malformed legacy file must not stall other work.
        // It remains available on this device and is never marked as transferred.
        if(error.status!==413&&error.status!==422)throw error;
        notify(pendingStatus(error));
      }
    }
  }
  async function drain(keepalive=false,legacy=true){
    const queue=entries(), currentRole=await session();
    if(currentRole!=="owner"){
      if(queue.length)notify(pendingStatus({status:403}));
      return;
    }
    for(const [key,raw] of queue){
      const record=unpack(raw);
      if(!record)continue;
      const marker=migrated+await sha(record.key);
      try {
        await call("",{value:record.value,base:record.base},keepalive);
        put(marker,"1");
        // Keystrokes after the request started belong to the next request.
        const latest=get(key);
        if(latest===raw)remove(key);
        else if(latest){
          const pending=unpack(latest);
          if(pending){pending.base=record.value;put(key,JSON.stringify(pending));}
        }
      }catch(error){
        if(error.status!==413&&error.status!==422)throw error;
        notify(pendingStatus(error));
      }
    }
    if(legacy)await importLegacy();
    if(!entries().length){shortage=false;notify("");}
    waiting=700;
  }
  function flush(keepalive=false,legacy=true){
    return serialize(async()=>{
      try {await drain(keepalive,legacy);}
      catch(error){
        if(error.status===401)role=null;
        if(entries().length){
          notify(pendingStatus(error));
          if(!keepalive&&navigator.onLine&&error.status!==401&&error.status!==403){
            waiting=Math.min(Math.max(waiting*2,2000),30000);
            schedule(waiting);
          }
        }
        throw error;
      }
    });
  }
  function attach(key,{apply,status}){
    const bucket=prefix+client+"/"+key;
    let stopped=false, editCount=0;
    listeners.add(status);
    return {
      save(baseRaw,raw){
        editCount++;
        const value=JSON.parse(raw), prior=unpack(get(bucket));
        const base=prior?.base===undefined?(baseRaw?JSON.parse(baseRaw):null):prior.base;
        put(bucket,JSON.stringify({base,value,key}));
        if(shortage)notify(pendingStatus());
        schedule();
      },
      async load(){
        const start=editCount;
        try {
          await flush();
          if(stopped||editCount!==start)return;
          const {draft}=await call("/"+await sha(key));
          if(draft&&!stopped&&editCount===start&&!entries().some(([,raw])=>unpack(raw)?.key===key))
            apply(JSON.stringify(draft.value));
        }catch{} // Readability of the motion preview must not depend on D1 or signing in.
      },
      close(){stopped=true;listeners.delete(status);}
    };
  }
  async function claim(){
    const fragment=new URLSearchParams(location.hash.slice(1));
    if(!fragment.has("access"))return false;
    const ticket=fragment.get("access");
    history.replaceState(null,"",location.pathname+location.search);
    if(!/^[0-9a-f]{64}$/.test(ticket))throw Object.assign(Error("Invalid link"),{status:401});
    role=(await call("/access",{ticket})).role;
    return true;
  }
  function retry(){if(entries().length)schedule(0);}
  addEventListener("online",retry);
  addEventListener("pageshow",retry);
  addEventListener("pagehide",()=>{if(entries().length)flush(true,false).catch(()=>{});});
  window.directionSync={attach,claim,flush,list:(page=0)=>call("?page="+page),session};
})();
