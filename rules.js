// ব্যবসার নিয়ম: অবস্থা পরিবর্তন ও প্রোডাকশনের পরিমাণ যাচাই
const pool=require('./db');

const NEXT={booked:['sampling','in_production'],sampling:['booked','in_production'],in_production:['sampling','qc'],
  qc:['in_production','shipped'],shipped:['qc','closed'],closed:[],cancelled:[]};
// শিপড ও ক্লোজড করা (এবং শিপড থেকে ফেরানো) শুধু অ্যাডমিন ও মার্চেন্ডাইজার; প্রোডাকশন/কিউসি আগের ধাপগুলো বদলাতে পারে
const LATE=['shipped','closed'];
const nextStatus=(from,role)=>{
  if(from==='closed')return role==='admin'?['shipped']:[];
  const all=NEXT[from]||[];
  if(role==='admin'||role==='merchandiser')return all;
  return LATE.includes(from)?[]:all.filter(s=>!LATE.includes(s));
};
const locked=status=>['closed','cancelled'].includes(status);

// কতটা নিয়ম ভাঙা হয়েছে (০ মানে ঠিক আছে)
function excess({total_qty,tolerance_percent,cut,sew,fin}){
  const limit=Math.floor(total_qty*(1+tolerance_percent/100)+1e-9);
  return{cut:Math.max(cut-limit,0),sew:Math.max(sew-cut,0),fin:Math.max(fin-sew,0)};
}
const MSG={cut:'কাটিং অর্ডার পরিমাণ (টলারেন্সসহ) ছাড়িয়ে যাচ্ছে। কালার-সাইজ পরিমাণ ও টলারেন্স দেখুন।',
  sew:'মোট সুইং মোট কাটিং-এর বেশি হতে পারে না।',fin:'মোট ফিনিশিং মোট সুইং-এর বেশি হতে পারে না।'};

const totals=async(c,id)=>{const {rows:[r]}=await c.query(`SELECT o.total_qty,o.tolerance_percent,
  COALESCE(SUM(p.cutting),0) cut,COALESCE(SUM(p.sewing),0) sew,COALESCE(SUM(p.finishing),0) fin
  FROM orders o LEFT JOIN production p ON p.order_id=o.id WHERE o.id=$1 GROUP BY o.id`,[id]);
  return r&&Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v)]));};

// অর্ডার লক করে কাজ করা; নিয়ম নতুন করে ভাঙলে বাতিল করে বার্তা ফেরত দেয়
// (আগে থেকেই ভুল থাকা তথ্য সংশোধন করা যাবে)
async function guarded(orderIds,work){
  const ids=[...new Set(orderIds.map(Number).filter(Boolean))].sort((a,b)=>a-b);
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const before={};
    for(const id of ids){
      await c.query('SELECT 1 FROM orders WHERE id=$1 FOR UPDATE',[id]);
      const t=await totals(c,id);if(t)before[id]=excess(t);
    }
    await work(c);
    for(const id of Object.keys(before)){
      const after=excess(await totals(c,id));
      const bad=Object.keys(MSG).find(k=>after[k]>before[id][k]);
      if(bad){await c.query('ROLLBACK');return MSG[bad];}
    }
    await c.query('COMMIT');return null;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
module.exports={nextStatus,locked,excess,guarded};
