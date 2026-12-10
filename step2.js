// ধাপ ২: কালার-সাইজ প্রোডাকশন, একাধিক আইটেমের PO ও GRN
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows),rules=require('./rules');
const TODAY="(now() AT TIME ZONE 'Asia/Dhaka')::date::text";
const STAGES=['cutting','sewing','finishing'];
const init=()=>q(`ALTER TABLE production ADD COLUMN IF NOT EXISTS item_id INT REFERENCES order_items(id) ON DELETE SET NULL;
 CREATE TABLE IF NOT EXISTS po_items(id SERIAL PRIMARY KEY,po_id INT NOT NULL REFERENCES po(id) ON DELETE CASCADE,material_id INT NOT NULL REFERENCES materials(id),qty NUMERIC(14,2) NOT NULL CHECK(qty>0),rate NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(rate>=0));
 ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS po_item_id INT REFERENCES po_items(id) ON DELETE SET NULL`);
const matrix=(c,id)=>c.query(`SELECT i.id,i.color,i.size,i.qty,o.tolerance_percent tol,${STAGES.map(s=>`COALESCE(SUM(p.${s}),0)::int ${s}`)}
 FROM order_items i JOIN orders o ON o.id=i.order_id LEFT JOIN production p ON p.item_id=i.id AND p.order_id=i.order_id
 WHERE i.order_id=$1 GROUP BY i.id,o.id ORDER BY i.color,i.id`,[id]).then(r=>r.rows);

function routes(app,only){
  const bad=(res,m)=>res.status(400).render('msg',{m});
  const prod=only('production');
  app.get('/orders/:id/matrix',prod,async(req,res)=>{
    const [o]=await q(`SELECT *,${TODAY} today FROM orders WHERE id=$1`,[req.params.id]);
    if(!o)return bad(res,'অর্ডার পাওয়া যায়নি।');
    res.render('matrix',{o,rows:await matrix(pool,o.id),STAGES,locked:rules.locked(o.status)});});
  app.post('/orders/:id/matrix',prod,async(req,res)=>{
    const b=req.body,id=Number(req.params.id);
    const [o]=await q('SELECT status FROM orders WHERE id=$1',[id]);
    if(!o||rules.locked(o.status)||!b.date)return bad(res,'তারিখ দিন; বন্ধ বা বাতিল অর্ডারে এন্ট্রি হয় না।');
    let err;
    try{err=await rules.guarded([id],async c=>{
      let count=0;
      for(const r of await matrix(c,id)){
        const v=STAGES.map(s=>Number(b[s+'_'+r.id]||0));
        if(v.some(n=>!Number.isInteger(n)||n<0))throw{user:'শুধু ধনাত্মক পূর্ণ সংখ্যা দিন।'};
        if(!v.some(n=>n))continue;
        const [cut,sew,fin]=STAGES.map((s,i)=>r[s]+v[i]);
        if(cut>Math.floor(r.qty*(1+r.tol/100)+1e-9)||sew>cut||fin>sew)throw{user:`${r.color} / ${r.size}: কাটিং, সুইং বা ফিনিশিং সীমার বেশি।`};
        await c.query('INSERT INTO production(date,order_id,item_id,line,cutting,sewing,finishing) VALUES($1,$2,$3,$4,$5,$6,$7)',[b.date,id,r.id,b.line||null,...v]);
        count++;
      }
      if(!count)throw{user:'অন্তত একটি ঘরে পরিমাণ দিন।'};
    });}catch(e){if(!e.user)throw e;err=e.user;}
    if(err)return bad(res,err);
    res.redirect('/orders/'+id+'/matrix');});

  const buy=only('store','merchandiser','accounts');
  const lines=id=>q(`SELECT i.*,m.name,m.color,m.unit,COALESCE((SELECT SUM(qty) FROM stock_moves s WHERE s.po_item_id=i.id),0) received
    FROM po_items i JOIN materials m ON m.id=i.material_id WHERE i.po_id=$1 ORDER BY i.id`,[id]);
  const find=id=>q(`SELECT p.*,s.name supplier,${TODAY} today FROM po p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=$1`,[id]).then(r=>r[0]);
  app.get('/po/:id',buy,async(req,res)=>{
    const po=await find(req.params.id);if(!po)return bad(res,'PO পাওয়া যায়নি।');
    res.render('po',{po,rows:await lines(po.id),materials:await q('SELECT * FROM materials ORDER BY name,color')});});
  app.post('/po/:id/items',buy,async(req,res)=>{
    const b=req.body,qty=Number(b.qty),rate=Number(b.rate||0);
    if(!(qty>=0.01)||!(rate>=0)||!Number(b.material_id)||!await find(req.params.id))return bad(res,'মালামাল, পরিমাণ ও দর ঠিকভাবে দিন।');
    await q('INSERT INTO po_items(po_id,material_id,qty,rate) VALUES($1,$2,$3,$4)',[req.params.id,b.material_id,qty,rate]);
    res.redirect('/po/'+req.params.id);});
  app.post('/po/:id/items/:item/delete',buy,async(req,res)=>{
    const r=await q('DELETE FROM po_items WHERE id=$1 AND po_id=$2 AND NOT EXISTS(SELECT 1 FROM stock_moves WHERE po_item_id=$1) RETURNING id',[req.params.item,req.params.id]);
    if(!r.length)return bad(res,'মাল গ্রহণ হয়ে গেছে, তাই আইটেম মোছা যাবে না।');
    res.redirect('/po/'+req.params.id);});
  app.post('/po/:id/grn',only('store'),async(req,res)=>{
    const b=req.body,po=await find(req.params.id);
    if(!po||!b.date)return bad(res,'তারিখ দিন।');
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM po WHERE id=$1 FOR UPDATE',[po.id]);
      let count=0,err;
      for(const r of await lines(po.id)){ // PO লক থাকায় একই PO-র অন্য GRN অপেক্ষা করবে
        const n=Number(b['recv_'+r.id]||0);
        if(!n)continue;
        if(!(n>=0.01)||n>r.qty-r.received+1e-6){err=r.name+': বাকি পরিমাণের বেশি বা ভুল সংখ্যা।';break;}
        await c.query("INSERT INTO stock_moves(material_id,move_type,qty,move_date,challan_no,supplier,note,created_by,po_item_id) VALUES($1,'in',$2,$3,$4,$5,$6,$7,$8)",
          [r.material_id,n,b.date,b.challan_no,po.supplier,'GRN: PO '+po.po_no,req.session.user.id,r.id]);
        count++;
      }
      if(err||!count){await c.query('ROLLBACK');return bad(res,err||'গ্রহণের পরিমাণ দিন।');}
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    res.redirect('/po/'+po.id);});
}
module.exports={init,routes};
