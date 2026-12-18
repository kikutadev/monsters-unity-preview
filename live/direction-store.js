// Current drafts only. This read path must not restore, migrate, upload or modify storage.
const directionFormat = "life-foundry.motion-direction", directionVersion = 1;
window.readMotionDirections = function () {
  const prefix = directionFormat + "/" + directionVersion + "/";
  const drafts = [];
  let unreadable = 0;
  for (let n = 0; n < localStorage.length; n++) {
    const key = localStorage.key(n);
    if (!key?.startsWith(prefix) || key.endsWith("/previous")) continue;
    try {
      const file = JSON.parse(localStorage.getItem(key));
      if (file.format !== directionFormat || file.version !== directionVersion ||
          !file.source?.input || !Array.isArray(file.state?.doc?.items) ||
          !file.state.doc.items.every(item => item && typeof item === "object")) throw Error();
      if (file.state.doc.items.length || file.state.doc.warp?.length) drafts.push(file);
    } catch { unreadable++; }
  }
  return { drafts, unreadable };
};
window.directionStore = function (api, source) {
  const version = directionVersion, format = directionFormat;
  const fields = ["us","duration","start","end","speed","selected","active","loop","rotate",
    "axis","guides","inkSpeed","body","trail","ghosts","view","doc"];
  const stable = value => JSON.stringify(value, (_, obj) =>
    obj && typeof obj === "object" && !Array.isArray(obj)
      ? Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]])) : obj);
  // The start cycle belongs to a draft. Reopening it resumes that cycle.
  const identity = input => stable({...input, baseUs:0});
  const key = format + "/" + version + "/" + identity(source);
  const prior = key + "/previous";
  let dirty = false, closed = false, modal, revision = 0, lastRaw = null;
  const synced = window.directionSync?.attach(key,{
    status:text=>{if(!closed&&!dirty)api.status(text);},
    apply:raw=>{
      if(closed||raw===lastRaw)return;
      if(open(raw,false)) {
        try {localStorage.setItem(key,raw);}catch{}
      }
    }
  });
  const bool = value => typeof value === "boolean";
  const str = value => typeof value === "string";
  const obj = value => value && typeof value === "object" && !Array.isArray(value);
  const number = value => Number.isFinite(value) && Math.abs(value) <= 1e6;
  const time = value => Number.isInteger(value) && value >= 0 && value <= 2147483647;
  function check(ok, field) {
    if (!ok) throw new Error("形式を確認してください（" + field + "）");
  }
  function view(v, path) {
    check(obj(v), path);
    for (const k of ["panX","panY","yaw","pitch","zoom"]) check(number(v[k]), path+"."+k);
    check(v.pitch >= -30 && v.pitch <= 90, path+".pitch");
    check(v.zoom >= .5 && v.zoom <= 4, path+".zoom");
    check(bool(v.follow), path+".follow");
  }
  function vector(v, path, prefix="") {
    check(obj(v), path);
    for (const k of "xyz") check(number(v[prefix+k]), path+"."+prefix+k);
  }
  // Validation returns a reason for read-only inspection or throws on malformed data.
  function validate(file) {
    check(obj(file) && file.format === format && Number.isInteger(file.version), "format / version");
    if (file.version !== version) return "ファイルの形式版が違います";
    check(obj(file.source) && time(file.source.baseUs), "source.baseUs");
    const s = file.state;
    check(obj(s) && time(s.duration) && s.duration > 0, "duration");
    const valid = us => time(us) && us <= s.duration;
    check(valid(s.us), "us");
    check(valid(s.start) && valid(s.end) && s.start < s.end, "start / end");
    check(number(s.speed) && s.speed !== 0 && Math.abs(s.speed) <= 8, "speed");
    check(str(s.selected) && str(s.active), "selected / active");
    for (const k of ["loop","rotate","guides","inkSpeed","body","trail","ghosts"]) check(bool(s[k]), k);
    check(["all","x","y","z"].includes(s.axis), "axis");
    view(s.view, "view");
    const d = s.doc;
    check(obj(d) && bool(d.cycle) && Array.isArray(d.items), "doc");
    check(valid(d.start) && valid(d.end) && d.start < d.end, "doc.start / end");
    if (d.cycle) check(d.start === 0 && d.end === s.duration, "doc.cycle");
    if (d.warp != null && !(Array.isArray(d.warp) && d.warp.length === 0)) {
      const w = d.warp;
      check(Array.isArray(w) && w.length >= 2, "doc.warp");
      for (const [i,p] of w.entries()) {
        check(obj(p) && valid(p.us) && valid(p.source) &&
          (!i ? p.us === 0 && p.source === 0 : p.us > w[i-1].us && p.source > w[i-1].source),
          "doc.warp["+i+"]");
      }
      check(w.at(-1).us === s.duration && w.at(-1).source === s.duration, "doc.warp 終点");
    }
    const points = new Map(api.s.frame.points.map(p => [p.id,p]));
    const ids = new Set(), keys = new Set();
    let mismatch = "";
    if (s.selected && !points.has(s.selected)) mismatch = "選択された部位がありません";
    for (const [index,e] of d.items.entries()) {
      const path = "doc.items["+index+"]";
      check(obj(e) && str(e.id) && e.id && !ids.has(e.id), path+".id");
      ids.add(e.id);
      check(["note","key","path","hold","pin"].includes(e.type), path+".type");
      check(bool(e.enabled) && str(e.label) && str(e.part) && (e.part || e.type === "note"), path+".part / enabled");
      check(valid(e.us) && valid(e.end) && e.us <= e.end, path+".us / end");
      if (e.view != null) view(e.view, path+".view");
      if (e.type !== "path") check(e.samples == null, path+".samples");
      if (e.actual != null) vector(e.actual, path+".actual");
      if (["ox","oy","oz"].some(k=>k in e)) vector(e, path, "o");
      if (["x","y","z"].some(k=>k in e)) vector(e, path);
      for (const k of ["wish","body"]) if (k in e) check(bool(e[k]), path+"."+k);
      const p = points.get(e.part);
      if (e.part && !p) mismatch = "部位が見つかりません（"+e.label+"）";
      if (e.type === "note") {
        check(str(e.text) && ["","直す","残す","判断保留"].includes(e.kind), path+".text / kind");
        check(["この個体","同じ体型にも","この動作全般にも"].includes(e.scope), path+".scope");
        if(e.viewExplicit!=null)check(bool(e.viewExplicit),path+".viewExplicit");
        if(e.mark!=null){
          const m=e.mark;
          check(obj(m)&&m.v===1&&["path","hold","contact","start","stop"].includes(m.kind),path+".mark");
          if(m.kind==="path"){
            check(number(m.aspect)&&m.aspect>0&&m.aspect<=80,path+".mark.aspect");
            check(Array.isArray(m.points)&&m.points.length>=2&&m.points.length<=96&&
              m.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>number(n)&&n>=0&&n<=1)),path+".mark.points");
            view(m.view,path+".mark.view");
          }
        }
        continue;
      }
      if (api.s.frame.reason || (e.type === "pin" ? !p?.pinnable : !p?.editable))
        mismatch = "現在の動作では編集できません（"+e.label+"）";
      if (e.type === "key") {
        const instant = e.part+"/"+e.us;
        check(e.end === e.us && !keys.has(instant), path+".us");
        keys.add(instant);
      } else check(e.end > e.us, path+".end");
      if (["qx","qy","qz","qw"].some(k=>k in e)) {
        const q = [e.qx,e.qy,e.qz,e.qw];
        check(q.every(number) && Math.abs(Math.hypot(...q)-1) < .001, path+".rotation");
        if (p?.rotatable === false && Math.hypot(e.qx,e.qy,e.qz) > 1e-7)
          mismatch = "回転に対応していません（"+e.label+"）";
      }
      if (e.type === "path") {
        check(Array.isArray(e.samples) && e.samples.length >= 2, path+".samples");
        for (const [i,sample] of e.samples.entries()) {
          const at = path+".samples["+i+"]";
          vector(sample, at);
          check(valid(sample.us) && sample.us >= e.us && sample.us <= e.end &&
            (!i || sample.us > e.samples[i-1].us), at+".us");
        }
      } else vector(e, path);
    }
    if (file.source.build !== source.build) return "ビルドが違います";
    if (identity(file.source) !== identity(source) || s.duration !== api.s.duration)
      return "個体または動作の条件が違います";
    if (d.cycle && !api.s.cycle) return "この動作は周期編集に対応していません";
    return mismatch;
  }
  function inspect(file, reason) {
    modal?.close();
    const dialog = modal = document.createElement("dialog");
    dialog.style.cssText = "width:min(540px,92vw);max-height:80dvh;overflow:auto;background:#101c24;color:#eff;border:1px solid #526675;border-radius:12px;overscroll-behavior:contain";
    const title = document.createElement("strong");
    title.textContent = "読み取り専用";
    const caption = document.createElement("p");
    caption.textContent = reason + "。作業中の案は変更していません。";
    const close = document.createElement("button");
    close.textContent = "作業に戻る";
    close.style.cssText = "min-height:44px;position:sticky;top:0";
    close.onclick = () => dialog.close();
    dialog.append(title, caption, close);
    const list = file.state?.doc?.items;
    const names = {key:"姿勢",pin:"接地固定",hold:"保持",path:"軌道",note:"メモ"};
    const xyz = p => [p.x,p.y,p.z].map(n=>Number(n.toFixed(5))).join(", ");
    const items = Array.isArray(list) ? list : [file];
    for (const item of items) {
      const line = document.createElement("pre");
      line.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;border-top:1px solid #526675;padding-top:12px";
      if (file.version !== version || !Array.isArray(list)) {
        line.textContent = JSON.stringify(item,null,2);
        dialog.append(line);
        continue;
      }
      const at = item.us === item.end ? item.us/1e6 : item.us/1e6+"〜"+item.end/1e6;
      line.textContent = [item.label || "全身", at+"秒", names[item.type], item.enabled ? "" : "無効"].filter(Boolean).join(" · ");
      if (item.type === "note") {
        line.textContent += "\n"+item.kind+" · "+item.scope+"\n"+item.text;
      } else {
        if (item.wish) line.textContent += "\n希望のみ";
        if (item.samples) line.textContent += "\n軌道 "+item.samples.length+"点";
        else line.textContent += "\n希望（X, Y, Z） "+xyz(item);
        if (item.actual) line.textContent += "\n実現（X, Y, Z） "+xyz(item.actual);
      }
      dialog.append(line);
      if (item.type !== "note") {
        const detail = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "記録した値";
        const raw = document.createElement("pre");
        raw.style.whiteSpace = "pre-wrap";
        raw.textContent = JSON.stringify(item,null,2);
        detail.append(summary, raw);
        dialog.append(detail);
      }
    }
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = e => e.stopPropagation();
    document.body.append(dialog);
    dialog.showModal();
  }

  function snapshot() {
    const state = Object.fromEntries(fields.map(k => [k,api.s[k]]));
    if (!state.doc.items.some(e => e.id === state.active)) state.active = "";
    return JSON.stringify({format,version,source,state});
  }
  function guard(event) {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  }
  window.addEventListener("beforeunload",guard);
  function safeToLeave() {
    return !dirty || window.confirm("このブラウザに保存できませんでした。バックアップを取らずに現在の案を閉じますか？");
  }
  function save() {
    if (closed) return;
    revision++;
    const raw=snapshot(), base=lastRaw;
    lastRaw=raw;
    try {
      localStorage.setItem(key, raw);
      dirty = false;
      if(raw!==base)synced?.save(base,raw);
      api.status("");
      return true;
    } catch {
      const warning = "ブラウザに保存できません。「その他」でJSONをバックアップしてください";
      if (!dirty) api.message(warning);
      dirty = true;
      if(raw!==base)synced?.save(base,raw);
      api.status(warning);
      return false;
    }
  }
  function open(raw, switching) {
    let file;
    try { file = JSON.parse(raw); }
    catch (e) { throw new Error("JSONの形式を確認してください（"+e.message+"）"); }
    const reason = validate(file);
    if (reason) {
      inspect(file, reason);
      return false;
    }
    if (switching) {
      if (!safeToLeave()) return false;
      try {
        const current = snapshot();
        if (api.s.doc.items.length || api.s.doc.warp?.length || hasPrevious())
          localStorage.setItem(prior, current);
      } catch {
        if (!confirm("現在の案を端末に退避できません。切り替えますか？")) return false;
      }
    }
    const state = Object.fromEntries(fields.map(k => [k,file.state[k]]));
    if (!state.doc.items.some(e => e.id === state.active)) state.active = "";
    source.baseUs = file.source.baseUs;
    api.restore(state,source.baseUs);
    if (switching) save();
    else {lastRaw=raw;api.status("");}
    return true;
  }
  function load(previous = false) {
    try {
      const raw = localStorage.getItem(previous ? prior : key);
      if (raw) return open(raw, previous);
      if (previous) api.message("前の案はありません");
    } catch (e) { api.message("下書きを開けません。"+e.message); }
    finally {if(!previous)synced?.load();}
    return false;
  }
  async function importFile(file) {
    if (!file || closed) return false;
    const current = ++revision;
    try {
      if (file.size > 8*1024*1024) throw new Error("8 MiBを超えています");
      const raw = await file.text();
      if (closed) return false;
      if (revision !== current) throw new Error("読み込み中に案が変わりました");
      return open(raw,true);
    } catch (e) {
      if (!closed) api.message("指導を読み込めません。"+e.message);
      return false;
    }
  }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([snapshot()], {type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "monsters-direction-"+Date.now()+".json";
    document.body.append(link);
    try {
      link.click();
      api.status(dirty ? "書き出し済み・端末未保存" : "ファイルに書き出し済み");
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url),60000);
    }
  }
  function destroy() {
    if (!safeToLeave()) return false;
    closed = true;
    synced?.close();
    modal?.close();
    window.removeEventListener("beforeunload",guard);
    return true;
  }
  function hasPrevious() {
    try { return !!localStorage.getItem(prior); }
    catch { return false; }
  }
  return {save,load,exportFile,importFile,destroy,previous:()=>load(true),hasPrevious};
};
