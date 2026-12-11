const P={'home': 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6', 'box': 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', 'spool': 'M6 4h12M6 20h12M8 4v16M16 4v16M8 8l8 3M8 12l8 3', 'users': 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 4a4 4 0 010 7M18 15c3 1 4 3 4 6', 'scissors': 'M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM8.5 7.5L20 18M8.5 16.5L20 6', 'search': 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5', 'calendar': 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5', 'shirt': 'M8 3L2 7l3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 01-8 0z', 'truck': 'M2 6h12v11H2zM14 10h4l4 4v3h-8M6 20a2 2 0 100-4 2 2 0 000 4zM17 20a2 2 0 100-4 2 2 0 000 4z', 'doc': 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', 'money': 'M3 6h18v12H3zM12 15a3 3 0 100-6 3 3 0 000 6z', 'clock': 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2', 'check': 'M4 12l5 5L20 6', 'target': 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8z', 'chart': 'M4 20V4M4 20h16M7 15l4-5 3 3 5-7', 'save': 'M12 3v12M7 10l5 5 5-5M4 21h16', 'key': 'M8 19a4 4 0 100-8 4 4 0 000 8zM11 12l9-9M16 7l3 3', 'menu': 'M4 6h16M4 12h16M4 18h16', 'fold': 'M11 6l-6 6 6 6M19 6l-6 6 6 6'};
const ICONS={'/': 'home', '/orders': 'box', '/buyers': 'users', '/stock': 'spool', '/m/production': 'scissors', '/m/qc': 'search', '/m/tna': 'calendar', '/m/samples': 'shirt', '/m/suppliers': 'truck', '/m/po': 'doc', '/m/shipments': 'truck', '/m/invoices': 'money', '/m/workers': 'users', '/m/attendance': 'clock', '/attendance-day': 'check', '/m/payroll': 'money', '/lines': 'target', '/report': 'chart', '/ledger': 'doc', '/users': 'users', '/audit': 'search', '/backup': 'save', '/password': 'key'};
const svg=n=>'<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+P[n]+'"/></svg>';
const nav=document.querySelector('nav');
if(nav){
  nav.querySelectorAll('a').forEach(a=>{const t=a.textContent;a.title=t;a.innerHTML='';const i=document.createElement('i'),s=document.createElement('span');i.innerHTML=svg(ICONS[a.getAttribute('href')]||'doc');s.textContent=t;a.append(i,s);});
  const b=document.createElement('button');b.type='button';b.className='mini-btn';b.innerHTML=svg('fold');b.title='মেনু ছোট-বড় করুন';nav.prepend(b);
  const set=v=>document.body.classList.toggle('mini',v);
  try{set(localStorage.mini==='1')}catch(e){}
  b.onclick=()=>{set(!document.body.classList.contains('mini'));try{localStorage.mini=document.body.classList.contains('mini')?'1':'0'}catch(e){}};
}
const lamp=document.querySelector('.lamp');
if(lamp){
  const on=v=>{document.body.classList.toggle('lit',v);lamp.setAttribute('aria-pressed',v)};
  lamp.onclick=()=>on(!document.body.classList.contains('lit'));
  document.querySelector('.auth form').addEventListener('focusin',()=>on(true));
}
const drop=document.querySelector('.drop');
if(drop){
  const input=drop.querySelector('input'),label=drop.querySelector('b');
  const show=()=>{drop.classList.toggle('has',!!input.files.length);if(input.files.length)label.textContent=input.files[0].name};
  input.onchange=show;
  ['dragenter','dragover'].forEach(n=>drop.addEventListener(n,e=>{e.preventDefault();drop.classList.add('over')}));
  drop.addEventListener('dragleave',()=>drop.classList.remove('over'));
  drop.addEventListener('drop',e=>{e.preventDefault();drop.classList.remove('over');if(e.dataTransfer.files.length){const d=new DataTransfer();d.items.add(e.dataTransfer.files[0]);input.files=d.files;show()}});
}
