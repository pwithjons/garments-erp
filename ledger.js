// সাপ্লায়ার লেজার ও বায়ারের বকেয়া (aging)
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const PO=`SELECT p.id,p.po_no,p.date,p.supplier_id,COALESCE((SELECT SUM(i.qty*i.rate) FROM po_items i WHERE i.po_id=p.id),p.qty*p.rate,0) total,COALESCE(p.paid,0) paid FROM po p`;
function routes(app,only){
  app.get('/ledger',only('accounts'),async(req,res)=>{
    const id=Number(req.query.supplier)||0;
    const suppliers=await q(`SELECT s.id,s.name,SUM(x.total) total,SUM(x.paid) paid,SUM(x.total-x.paid) due FROM(${PO}) x JOIN suppliers s ON s.id=x.supplier_id GROUP BY s.id ORDER BY due DESC`);
    const pos=id?await q(`SELECT *,to_char(date,'DD/MM/YYYY') d FROM(${PO}) x WHERE supplier_id=$1 ORDER BY x.date,x.id`,[id]):[];
    const age="(now() AT TIME ZONE 'Asia/Dhaka')::date-i.date";
    const aging=await q(`SELECT b.name buyer,o.currency,
      ${[[null,30],[31,60],[61,90],[91,null]].map(([a,z],n)=>`COALESCE(SUM(i.amount-i.received) FILTER(WHERE ${[a!==null&&`${age}>=${a}`,z!==null&&`${age}<=${z}`].filter(Boolean).join(' AND ')}),0) b${n}`)},
      SUM(i.amount-i.received) due FROM invoices i JOIN orders o ON o.id=i.order_id LEFT JOIN buyers b ON b.id=o.buyer_id
      WHERE i.amount-i.received>0 GROUP BY b.name,o.currency ORDER BY b.name`);
    res.render('ledger',{suppliers,pos,aging,id});});
}
module.exports={routes};
