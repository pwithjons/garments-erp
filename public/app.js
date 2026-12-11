// দুইবার সেভ হওয়া আটকানো
document.addEventListener('submit',e=>{
  if(e.defaultPrevented||e.target.method!=='post')return;
  const b=e.submitter;if(!b)return;
  setTimeout(()=>{b.disabled=true;b.dataset.old=b.textContent;b.textContent='অপেক্ষা করুন…';});
});
addEventListener('pageshow',()=>document.querySelectorAll('[data-old]').forEach(b=>{b.disabled=false;b.textContent=b.dataset.old;}));
// Esc চাপলে মেনু বন্ধ
addEventListener('keydown',e=>{const n=document.getElementById('nt');if(e.key==='Escape'&&n)n.checked=false;});

document.querySelectorAll('.wrap table').forEach(t=>{
  const head=t.rows[0],body=[...t.rows].slice(1);
  if(!head||![...head.cells].every(c=>c.tagName==='TH'))return;
  // কলামের নামে ক্লিক করলে সাজানো
  const key=s=>s.trim().replace(/^(\d\d)\/(\d\d)\/(\d{4})$/,'$3$2$1');
  [...head.cells].forEach((th,i)=>{if(!th.textContent.trim())return;let dir=1;th.style.cursor='pointer';th.title='সাজাতে ক্লিক করুন';
    th.onclick=()=>{body.filter(r=>r.cells.length===head.cells.length)
      .sort((a,b)=>dir*key(a.cells[i].textContent).localeCompare(key(b.cells[i].textContent),undefined,{numeric:true}))
      .forEach(r=>r.parentNode.append(r));dir=-dir;};});
  // বড় তালিকায় খোঁজার ঘর (আগে থেকে না থাকলে)
  if(body.length>8&&!document.querySelector('.bar input[placeholder]')){
    const s=document.createElement('input');s.type='search';s.placeholder='খুঁজুন...';s.style.marginBottom='10px';
    s.oninput=()=>body.forEach(r=>r.hidden=!r.textContent.toLowerCase().includes(s.value.toLowerCase()));
    t.closest('.wrap').before(s);
  }
});
// কালার-সাইজ এন্ট্রির চলতি মোট
const boxes=[...document.querySelectorAll('input[name^="cutting_"],input[name^="sewing_"],input[name^="finishing_"]')];
if(boxes.length){
  const out=document.createElement('p');out.style.fontWeight='700';boxes[0].closest('.wrap').after(out);
  const sum=p=>boxes.filter(x=>x.name.startsWith(p)).reduce((n,x)=>n+(+x.value||0),0);
  const show=()=>out.textContent=`এখন দিচ্ছেন: কাটিং ${sum('cutting_')}, সুইং ${sum('sewing_')}, ফিনিশিং ${sum('finishing_')}`;
  boxes.forEach(x=>x.addEventListener('input',show));show();
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js');
// CSV লিংকের পাশে Excel লিংক
document.querySelectorAll('a[href$=".csv"]').forEach(a=>{
  const x=a.cloneNode();x.href=a.getAttribute('href')+'?format=xlsx';x.textContent='Excel';
  a.after(' ',x);
});
