(()=>{
 const host=document.querySelector('#generatePanel .trayItems')||document.querySelector('#generatePanel')||document.querySelector('#partsDetails')?.parentNode;
 if(!host)return;
 const nav=document.createElement('nav');nav.setAttribute('aria-label','ギャラリー');nav.className='row';
 const compare=document.createElement('a'),review=document.createElement('a');
 compare.href='gallery/';compare.textContent='親子・版の比較';review.href='gallery/review.html';review.textContent='無記名評価';
 compare.addEventListener('click',()=>{const d=window.LFGallerySpecimen,st=window.LFPreviewState;
 if(d?.input&&st&&!st.busy){const s={version:typeof catalog==='object'?catalog?.version:undefined,input:d.input,dna:d.dna,parentADna:d.parentADna,parentBDna:d.parentBDna,view:['yaw','pitch','zoom'].map(k=>Number(document.getElementById(k).value)),time:st.time,clip:st.clip};if(s.version){const u=new URL('gallery/',location.href);u.hash=new URLSearchParams({lf:JSON.stringify(s)});compare.href=u;}}});
 nav.append(compare,review);host.append(nav);

 const parts=document.querySelector('#partsDetails'),settings=document.querySelector('#specSettings');
 const inspect=document.querySelector('#inspect'),info=document.querySelector('#partInfo');
 if(!parts||!settings||!inspect||!info)return;
 const row=document.createElement('div'),view=document.createElement('button');
 row.className='row';row.hidden=true;
 view.id='viewPartOnly';view.type='button';view.textContent='パネルを閉じて見る';
 row.append(view);parts.append(row);
 const update=()=>{row.hidden=inspect.disabled||inspect.value!=='isolate'};
 parts.addEventListener('change',update);
 new MutationObserver(update).observe(info,{childList:true});
 new MutationObserver(update).observe(inspect,{attributes:true,attributeFilter:['disabled']});
 view.addEventListener('click',()=>{settings.open=false;settings.querySelector(':scope > summary').focus()});
 update();
})();