(()=>{
 const host=document.querySelector('#generatePanel .trayItems')||document.querySelector('#generatePanel')||document.querySelector('#partsDetails')?.parentNode;
 if(!host)return;
 const nav=document.createElement('nav');nav.setAttribute('aria-label','ギャラリー');nav.className='row';
 const compare=document.createElement('a'),review=document.createElement('a');
 compare.href='gallery/';compare.textContent='親子・版の比較';review.href='gallery/review.html';review.textContent='無記名評価';
 compare.addEventListener('click',()=>{const d=window.LFGallerySpecimen,st=window.LFPreviewState;
 if(d?.input&&st&&!st.busy){const s={version:typeof catalog==='object'?catalog?.version:undefined,input:d.input,dna:d.dna,parentADna:d.parentADna,parentBDna:d.parentBDna,view:['yaw','pitch','zoom'].map(k=>Number(document.getElementById(k).value)),time:st.time,clip:st.clip};if(s.version){const u=new URL('gallery/',location.href);u.hash=new URLSearchParams({lf:JSON.stringify(s)});compare.href=u;}}});
 nav.append(compare,review);host.append(nav);
})();