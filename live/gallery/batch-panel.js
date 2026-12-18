import {el,frame} from './shared.js?front=0db7aad4467c';

// Keep exactly one Unity player alive, even if the operator chooses another
// generation build. A batch is multiple subjects inside that player's scene.
export class ScenePanel {
 constructor(host,onBusy,onSelect){
   this.host=host;this.onBusy=onBusy;this.onSelect=onSelect;this.catalogues=new Map();
   this.items=[];this.mode='family';this.columns=1;this.selected=0;this.usingBatch=false;
   this.view={yaw:-22,pitch:12,zoom:1,sharedScale:true,treatment:'full'};
   this.resize=new ResizeObserver(()=>{
     if(this.usingBatch&&this.items.length&&this.columns!==this.measureColumns())this.reframe();
   });this.resize.observe(host);
   let pointer=null;
   host.onpointerdown=e=>{
     if(e.pointerType==='touch'||e.button!==0||e.target.closest('button'))return;
     pointer=e.pointerId;host.setPointerCapture(pointer);
   };
   host.onpointermove=e=>{
     if(pointer!==e.pointerId||!this.player||!this.items.length)return;
     const v=this.view;
     v.yaw=((v.yaw+e.movementX*.45+540)%360)-180;v.pitch=Math.max(-25,Math.min(80,v.pitch+e.movementY*.28));
     this.onDrag?.([v.yaw,v.pitch,v.zoom]);this.reframe();
   };
   host.onlostpointercapture=host.onpointerup=host.onpointercancel=()=>{pointer=null};
 }
 get build(){return this.player?.build}
 get catalog(){return this.player?.api.catalog}
 get report(){return this.usingBatch?this.player?.api.lastBatchFrame:this.player?.api.state}
 get item(){return this.items[this.selected]}
 async engine(target){
   if(this.build?.version===target.version)return;
   this.items=[];this.onBusy('生成器を準備中…');
   if(this.player)await this.player.close();
   this.player=null;this.host.replaceChildren();
   this.host.style.aspectRatio='2';
   this.player=await frame(this.host,target,'同じUnityシーンの個体比較',false,{batch:!!target.batch});
   this.player.box.classList.add('batchFrame');this.player.box.querySelector('iframe').classList.add('batchCanvas');
   this.drag=el('div',{class:'batchDrag','aria-hidden':'true'});this.host.append(this.drag);
   this.catalogues.set(target.version,this.catalog);
 }
 measureColumns(n=this.items.length){
   if(!this.usingBatch)return 1;
   const w=this.host.clientWidth;
   return this.mode==='brood'?(w>=1050?6:w>=630?4:3):Math.min(3,n||1);
 }
 geometry(n=this.items.length){
   const cols=this.measureColumns(n),rows=Math.ceil((n||1)/cols);this.columns=cols;
   this.host.style.setProperty('--batch-cols',cols);this.host.style.setProperty('--batch-rows',rows);
   this.host.style.aspectRatio=String((this.usingBatch?1.35:1.75)*cols/rows);
 }
 label(j){
   const x=this.items[j];
   if(this.mode==='brood')return j<2?['親A','親B'][j]:'候補 '+(x.input.candidate+1);
   if(this.mode==='family'&&this.items.length===3)return ['親A','子 · 候補 '+(this.items[1].input.candidate+1),'親B'][j];
   return x.label||'個体';
 }
 captions(){
   this.host.querySelector('.batchCaptions')?.remove();this.buttons=[];
   if(!this.usingBatch||!this.items.length)return;
   const captions=el('div',{class:'batchCaptions','aria-label':'生成された個体'});
   for(const [j,item] of this.items.entries()){
     const b=el('button',{type:'button','data-slot':j,'aria-pressed':String(j===this.selected),title:item.dna},this.label(j));
     b.onclick=()=>this.onSelect(j);
     const cell=el('div',{class:'batchCell'});cell.append(b);captions.append(cell);this.buttons.push(b);
   }
   this.host.append(captions);
 }
 async generate(build,mode,input,proposal,expected){
   await this.engine(build);this.mode=mode;this.host.dataset.mode=mode;this.usingBatch=!!build.batch;this.items=[];this.selected=0;
   this.host.querySelector('.batchCaptions')?.remove();
   const n=mode==='brood'?38:mode==='prototype'||mode==='family'&&input.cross?3:1;
   this.geometry(n);
   this.onBusy(mode==='brood'?'同じシーンに両親と候補36体を生成中…':'同じ条件で個体を生成中…');
   let available;
   if(this.usingBatch){
     const active=this.player.api;
     const progress=setInterval(()=>{const report=active.batch;if(report?.busy&&report.total>0)this.onBusy('同じシーンに生成中 · '+report.completed+' / '+report.total);},350);
     let result;try{result=await active.openBatch({input,mode:mode==='version'?'single':mode,prototype:proposal,columns:this.columns});}
     finally{clearInterval(progress);}
     if(!result||result.version!==build.version)throw Error('比較シーンの生成器版が違います');
     this.items=result.items;available=result.clips;
     if(mode==='brood'){
       if(this.items.length!==38||new Set(this.items.slice(2).map(x=>x.input.candidate)).size!==36)
         throw Error('親2体と異なる候補番号36体を確認できません');
       for(const x of this.items.slice(2))if(x.parentADna!==this.items[0].dna||x.parentBDna!==this.items[1].dna||x.input.crossSeed!==input.crossSeed)
         throw Error('候補の親または交配seedが一致しません');
       this.selected=Math.max(2,this.items.findIndex(x=>x.input.cross&&x.input.candidate===input.candidate));
     }else if(mode==='family'&&input.cross){
       this.selected=1;
       if(this.items.length!==3||this.items[0].dna!==this.item.parentADna||this.items[2].dna!==this.item.parentBDna)
         throw Error('親のDNAと子の出自が不一致');
     }else this.selected=mode==='prototype'?this.items.length-1:0;
     if(mode!=='prototype')this.verifyDNA(expected);
   }else{
     // Older renderers remain exact single-subject replays, never substituted.
     const result=await this.player.api.generate(input,expected);
     this.items=[{...result.data,clips:result.clips,label:'記録版の個体'}];available=result.clips;
   }
   this.geometry();this.captions();this.reframe();
   return available;
 }
 verifyDNA(record){
   for(const k of ['dna','parentADna','parentBDna'])if(record?.[k]&&record[k]!==this.item?.[k])throw Error('再現DNAが記録と異なります：'+k);
 }
 choose(j){
   if(!this.items[j])return;
   this.selected=j;
   for(const [slot,b] of (this.buttons||[]).entries())b.setAttribute('aria-pressed',String(slot===j));
 }
 reframe(v=this.view){
   this.view=v;
   if(!this.usingBatch||!this.items.length)return;
   this.geometry();
   this.player.api.batchView({...this.view,columns:this.columns});
 }
 pose(clip,time){
   if(!this.items.length)return;
   if(this.usingBatch)this.player.api.batchTime({clip,time,slot:this.mode==='brood'?this.selected:-1});
   else this.player.api.pose(clip,time,[this.view.yaw,this.view.pitch,this.view.zoom],'full',this.build.study);
 }
 highlight(kind){if(this.usingBatch)this.player.api.batchInspect({kind,mode:'highlight'})}
}
