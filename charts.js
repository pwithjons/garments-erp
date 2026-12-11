// ড্যাশবোর্ড চার্ট (শুধু CSS বার, কোনো লাইব্রেরি নেই)
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
module.exports=async role=>{
  const ship=await q(`SELECT to_char(m,'MM/YYYY') label,COALESCE(SUM(s.cartons*s.per_carton),0)::float v
    FROM generate_series(date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka')-interval '5 months',date_trunc('month',now() AT TIME ZONE 'Asia/Dhaka'),interval '1 month') m
    LEFT JOIN shipments s ON date_trunc('month',s.date::timestamp)=m GROUP BY m ORDER BY m`);
  const charts=[{title:'মাসিক শিপমেন্ট (পিস, শেষ ৬ মাস)',rows:ship}];
  // বিক্রয়ের অঙ্ক সব role দেখবে না
  if(['admin','accounts','merchandiser'].includes(role))charts.push({title:'বায়ার অনুযায়ী অর্ডার মূল্য (টাকা, রেট দেওয়া অর্ডার)',rows:await q(
    `SELECT b.name label,SUM(o.total_qty*o.unit_price*CASE WHEN o.currency='BDT' THEN 1 ELSE o.exchange_rate END)::float v
     FROM orders o JOIN buyers b ON b.id=o.buyer_id WHERE o.status<>'cancelled' AND (o.currency='BDT' OR o.exchange_rate>0)
     GROUP BY b.id ORDER BY v DESC LIMIT 8`)});
  return charts;
};
