'use strict';
// A dedicated canvas: this view never initializes the directions store or game save.
const canvas=document.querySelector('canvas'), message=document.querySelector('output');
const wantsBatch=new URLSearchParams(location.search).get('batch')==='1';
let instance,catalog,specimen,state,batch,batchFrame,closed=false,failure='';
window.LFPreviewGallery=s=>{const data=JSON.parse(s);if(data.version)catalog=data;else if(data.input)specimen=data};
window.LFPreviewReport=s=>{state=JSON.parse(s)};
window.LFPreviewBatch=raw=>{batch=typeof raw==='string'?JSON.parse(raw):raw};
window.LFPreviewBatchFrame=raw=>{batchFrame=typeof raw==='string'?JSON.parse(raw):raw};
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
async function until(probe,limit=80000){const deadline=performance.now()+limit;while(!closed&&performance.now()<deadline){if(failure)throw Error(failure);const result=probe();if(result)return result;await sleep(50)}throw Error(closed?'表示を閉じました':'Unityの応答を確認できません') }
function call(method,v){if(!instance)throw Error('Unity未起動');instance.SendMessage('MotionPreview',method,String(v))}
const api=window.galleryFrame={
 async boot(info){
  if(instance)throw Error('起動済み');
  const url=p=>{const u=new URL(p,location.href);if(u.origin!==location.origin)throw Error('外部のビルドは読み込めません');return u.href};
  for(const f of ['loader','data','framework','code'])url(info[f]);
  const loader=document.createElement('script');loader.src=url(info.loader);
  await new Promise((ok,no)=>{loader.onload=ok;loader.onerror=()=>no(Error('Unityビルド未記録'));document.head.append(loader)});
  instance=await createUnityInstance(canvas,{dataUrl:url(info.data),frameworkUrl:url(info.framework),codeUrl:url(info.code),streamingAssetsUrl:url('../StreamingAssets/'),companyName:'monsters',productName:'monsters Motion Preview',productVersion:info.version,arguments:[],devicePixelRatio:Math.min(devicePixelRatio,1.25),showBanner:(s,level)=>{if(level==='error')failure=String(s)}},p=>{message.textContent='Unity '+Math.round(p*100)+'%'});
  await until(()=>catalog&&(wantsBatch?batch&&!batch.busy:specimen&&state&&!state.busy));if(catalog.version!==info.version)throw Error('公開された生成器版が記録と違います');
  if(!wantsBatch)call('SetPlaying',0);message.textContent='';return catalog;
 },
 async generate(input,expected={}){
  specimen=null;failure='';call('Generate',JSON.stringify(input));
  await until(()=>{if(state?.error&&!state.busy)throw Error(state.error);return specimen&&state&&!state.busy});
  for(const k of ['dna','parentADna','parentBDna'])if(expected[k]&&expected[k]!==specimen[k])throw Error('再現DNAが違います：'+k);
  call('SetPlaying',0);return {data:specimen,clips:state.clips,gaits:state.gaits,duration:state.duration};
 },
 pose(clip,t,view,treatment,supportsStudy){if(!specimen)return;
  if(!state.clips.includes(clip))throw Error('この部位構成で動作できません：'+clip);
  if(state.clip!==clip)call('SelectClip',clip);
  if(treatment!==api.treatment&&supportsStudy){call('SetStudyView',treatment);api.treatment=treatment}
  const key=view.join(',');if(api.lastView!==key){call('SetView',key);api.lastView=key}
  call('SetFollow',1);call('SetTime',t);
 },
 async openBatch(options){
   batch=null;failure='';call('OpenGalleryBatch',JSON.stringify(options));
   return until(()=>{if(batch?.error&&!batch.busy)throw Error(batch.error);return batch?.items?.length&&!batch.busy&&batch},150000);
 },
 batchView(options){call('SetBatchView',JSON.stringify(options))},
 batchTime(options){call('SetBatchTime',JSON.stringify(options))},
 batchInspect(options){call('InspectBatch',JSON.stringify(options))},
 get batch(){return batch},get lastBatchFrame(){return batchFrame},
 inspect(mode,ids){call('InspectParts',[mode,...ids].join('|'))},
 get state(){return state},get specimen(){return specimen},get catalog(){return catalog},
 async dispose(){closed=true;if(instance){if(!wantsBatch)call('SetPlaying',0);await instance.Quit();instance=null}}
};
