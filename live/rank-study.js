(() => {
 const host=window.LFRankHost, panel=document.querySelector("#generatePanel");
 if(!host||!panel)return;
 const names="FEDCBAS", factors=[0,12,30,60,100,160,240];
 const descriptions=["丸い額・短い吻","丸い頬・育つ角","前に出る顎と長い首","低くなる額・長い前脚","長い顎・厚い胸","湾曲した角・伸びる首","長い吻・広い翼"];
 const section=document.createElement("details");section.id="rankStudy";section.open=new URLSearchParams(location.search).has("rank");
 section.innerHTML=`<summary>巌肩竜のランク比較（F〜S）</summary>
 <div class="rank-options" aria-label="FからSの7ランク"></div>
 <div role="status" class="rank-result"></div>
 <img class="rank-still" alt="" width="960" height="640">
 <div class="rank-options"><button type="button" class="rank-front" aria-pressed="false">正面</button>
 <button type="button" class="rank-live">3Dで回す</button><button type="button" class="rank-fixed" aria-pressed="false" hidden>同じ縮尺</button></div>`;
 const style=document.createElement("style");style.textContent=`
 #rankStudy{margin-top:7px}#rankStudy summary{cursor:pointer; padding:5px 0}
 #rankStudy .rank-options{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}
 #rankStudy button{min-height:44px;min-width:34px;padding:0 6px;touch-action:manipulation}
 #rankStudy [aria-pressed=true]{outline:2px solid #b3e7c6;background:#284437}
 #rankStudy .rank-still{width:100%;height:auto;max-height:130px;object-fit:contain;display:block}
 #rankStudy .rank-still[hidden],#rankStudy button[hidden]{display:none}
 #rankStudy .rank-result{font-size:12px}
 `;document.head.append(style);
 (panel.querySelector(".trayItems")||panel).prepend(section);
 if(section.open&&document.getElementById("specSettings"))document.getElementById("specSettings").open=true;
 const $=s=>section.querySelector(s), status=$(".rank-result"), image=$(".rank-still"), buttons=[];
 let current=0, front=false, fixed=false, want=false, sent=-1, stopAfter=-1;
 function render(){
   const grade=names[current];
   if(section.open)image.src=`StreamingAssets/rank/${front?"front-":"dragon-"}${grade}.webp`;
   image.alt=grade+"ランクの巌肩竜 "+(front?"正面":"斜め");
   image.hidden=want&&host.displayed()?.input?.rankStage===current&&host.displayed()?.input?.rankStudy;
   status.textContent=`${grade} · 竜威 ${factors[current]} · ${descriptions[current]}`;
   buttons.forEach((b,i)=>b.setAttribute("aria-pressed",String(i===current)));
 }
 for(let i=0;i<names.length;i++){
   const b=document.createElement("button");b.type="button";b.textContent=names[i];b.dataset.rank=names[i];
   b.addEventListener("click",()=>{current=i;render();sync();});
   $(".rank-options").append(b);buttons.push(b);
 }
 function sync(){
   const ready=host.ready(), live=$(".rank-live");
   live.disabled=!ready;
   if(!want||!ready)return;
   const sample=host.displayed();
   if(sample?.input?.rankStudy&&sample.input.rankStage===current&&sample.rankLabel===names[current]){
     if(stopAfter!==current){stopAfter=current;host.send("SetPlaying","0");host.send("SelectClip","Idle");}
     status.textContent=names[current]+" · 3D生成済み";
     image.hidden=true;live.textContent="3D表示中";return;
   }
   if(sent===current)return;
   sent=current;image.hidden=false;
   status.textContent=names[current]+" · 3D生成中";
   host.submit({a:{recipe:"ridge-drake",seed:817717},cross:false,candidate:0,size:.9,maturity:.48,generationVersion:1,rankStudy:true,rankStage:current});
 }
 $(".rank-front").onclick=()=>{front=!front;$(".rank-front").setAttribute("aria-pressed",String(front));host.orient(front?-90:-42,front?6:9);render();};
 $(".rank-fixed").onclick=()=>{fixed=!fixed;$(".rank-fixed").setAttribute("aria-pressed",String(fixed));host.send("SetRankScale",fixed?"1":"0");};
 $(".rank-live").onclick=()=>{want=true;sent=-1;stopAfter=-1;$(".rank-fixed").hidden=false;host.send("SetFollow","0");host.orient(front?-90:-42,front?6:9);sync();};
 section.addEventListener("toggle",()=>{if(section.open)render();else{want=false;host.send("SetRankScale","0");fixed=false;$(".rank-fixed").setAttribute("aria-pressed","false");$(".rank-fixed").hidden=true;$(".rank-live").textContent="3Dで回す";}});
 const initial=(new URLSearchParams(location.search).get("rank")||"F").toUpperCase();
 current=Math.max(0,names.indexOf(initial));render();
 window.LFRankStudy={sync};
})();
