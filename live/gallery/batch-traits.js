import {$,el} from './shared.js?front=12dcac9bccf8';

const dimensions=new Set(['length','width','height','bulk','neck','tail','tailBend','headSize','jaw','wings','legs','lift','span','fin','grasp']);
const types=new Set(['body','head','membrane']);
const organs=new Set(['crown','crest','ear','membranes','organs']);
const motif={Hound:'四足獣型',Plume:'鳥型',Coil:'蛇型',Tide:'水棲型',Chitin:'昆虫型',Bastion:'甲殻型',Veil:'軟体型',Sentinel:'二足型',Bloom:'植物型',Wyrm:'竜型'};
const known={wing:'翼',horn:'角',jaw:'顎',tail:'尾',head:'頭部',body:'胴',belly:'腹側',neck:'首'};
function partLabel(kind,id,kinds){
 if(!kind.startsWith('organ:'))return kinds.get(kind)||id||kind;
 if(/^leg\d+[LR]$/.test(id))return '脚 '+id;
 if(id?.startsWith('eye'))return '目 '+id;
 return known[id]||id;
}
export function showTraits(scene,part='',full=true){
 const x=scene.item;if(!x||!scene.usingBatch)return;
 const parts=x.parts||[],found=parts.filter(k=>k.kind===part&&k.id),selector=$('partChoice');
 if(full){
   const parents=scene.mode==='brood'?[scene.items[0],scene.items[1]]:scene.mode==='family'&&scene.items.length===3?[scene.items[0],scene.items[2]]:[];
   const subjects=parents.length?[parents[0],x,parents[1]]:scene.mode==='prototype'?scene.items:[x];
   const names=parents.length?['親A',scene.label(scene.selected),'親B']:
    scene.mode==='prototype'?scene.items.map((_,j)=>scene.label(j)):[scene.label(scene.selected)];
   const maps=subjects.map(d=>new Map((d?.metrics||[]).map(m=>[m.key,m])));
   const keys=[...new Set(maps.flatMap(m=>[...m.keys()]))];
   const result=$('actualParts');result.replaceChildren();
   const section=(title,keys,open)=>{
     if(!keys.length)return;
     const detail=el('details');detail.open=open;detail.append(el('summary',{},title));
     const table=el('table'),head=el('thead'),header=el('tr'),body=el('tbody');
     for(const name of ['形質',...names])header.append(el('th',{scope:'col'},name));
     head.append(header);
     for(const key of keys){
       const row=el('tr',{ 'data-metric':key});
       row.append(el('th',{scope:'row'},maps.find(m=>m.has(key)).get(key).label));
       for(const [j,m] of maps.entries()){
         const value=m.get(key)?.value??'—';row.append(el('td',j===1?{class:'offspring'}:{},motif[value]||value));
       }
       body.append(row);
     }
     table.append(head,body);detail.append(table);result.append(detail);
   };
   section('体型・寸法・輪郭',keys.filter(k=>types.has(k)||dimensions.has(k)),true);
   section('角・耳・その他の器官',keys.filter(k=>organs.has(k)),false);
   section('皮膚・毛・膜・装甲',keys.filter(k=>!dimensions.has(k)&&!types.has(k)&&!organs.has(k)),false);
   const byName=new Map(),kinds=new Map((scene.catalog?.kinds||[]).map(k=>[k.id,k.name]));
   for(const d of subjects)for(const p of d.parts||[]){
     if(!p.kind)continue;
     if(p.kind.startsWith('organ:')&&!p.id)continue;
     byName.set(p.kind,partLabel(p.kind,p.id,kinds));
   }
   selector.replaceChildren(new Option('全身',''),...[...byName].sort((a,b)=>Number(a[0].startsWith('organ:'))-Number(b[0].startsWith('organ:'))||a[1].localeCompare(b[1],'ja')).map(([k,name])=>new Option(name,k)));
   selector.value=byName.has(part)?part:'';
 }
 $('partNote').textContent=!part?'':!found.length?'選んだ個体には未発生':
  found.some(p=>p.surfaces?.length)?found.length+'箇所。表示できる面を強調。':found.length+'箇所で発生。個別表示は未対応。';
 scene.highlight(selector.value);
}
