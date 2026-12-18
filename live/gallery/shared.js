export const $=id=>document.getElementById(id);
export const el=(tag,attrs={},text='')=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')n.className=v;else n.setAttribute(k,v)}n.textContent=text;return n};
export const pretty=id=>({Idle:'待機',Walk:'移動',Turn:'旋回',Recoil:'反応',Flight:'飛行',Flexion:'器官屈伸',Flare:'威嚇',Circuit:'離着陸',Swim:'遊泳'}[id]||id);
export async function assets(){const r=await fetch('builds.json',{cache:'no-cache'});if(!r.ok)throw Error('検証ビルドが見つかりません');return r.json()}
export function input(a,b=null,extra={}){return {generationVersion:2,a,b,cross:!!b,crossSeed:b?20309:0,candidate:0,size:.9,maturity:.48,trialMorphology:false,prototypeTailTips:false,...extra}}
export async function frame(where,build,title,showTitle=true,options={}){
 const box=el('figure'),caption=el('figcaption',{},title),f=el('iframe',{title});
 if(showTitle)box.append(caption);box.append(f);where.append(box);
 const loaded=new Promise((ok,no)=>{f.onload=ok;f.onerror=()=>no(Error('表示を準備できません'))});f.src='frame.html?front=7ab313865a55'+(options.batch?'&batch=1':'');await loaded;
 const api=f.contentWindow.galleryFrame;if(!api)throw Error('表示の初期化に失敗');try{await api.boot(build)}catch(e){await api.dispose();f.remove();box.textContent='生成器未記録：'+e.message;throw e}
 return {api,box,build,caption,async close(){await api.dispose();box.remove()}};
}
export function download(name,data){const a=document.createElement('a');const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000)}
export function saveLocal(key,val){try{localStorage.setItem(key,JSON.stringify(val));return true}catch{return false}}
export function readLocal(key){try{return JSON.parse(localStorage.getItem(key))}catch{return null}}
export function inputKey(i){return JSON.stringify([i.generationVersion,i.a,i.b,i.cross,i.crossSeed,i.candidate,i.size,i.maturity,i.trialMorphology,i.prototypeTailTips,i.factors,i.rankStudy,i.rankStage])}
export function diffs(prev,cur){const rows=[];for(const group of ['founders','kinds']){const a=new Map((prev[group]||[]).map(v=>[v.id,v])),b=new Map((cur[group]||[]).map(v=>[v.id,v]));for(const k of new Set([...a.keys(),...b.keys()])){const x=a.get(k),y=b.get(k);const fields=[...new Set([...Object.keys(x||{}),...Object.keys(y||{})])].filter(n=>JSON.stringify((x||{})[n]??null)!==JSON.stringify((y||{})[n]??null));if(!x||!y||fields.length)rows.push({group,old:x,current:y,change:!x?'追加':!y?'削除':'変更',fields})}}return rows}
