// স্টোর/স্টক: মালামাল, গ্রহণ-ইস্যু, ঘাটতি
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);

// অর্ডার+মালামাল অনুযায়ী প্রয়োজন ও ইস্যু
const NEED=`SELECT b.material_id,b.order_id,SUM(o.total_qty*b.consumption_per_pc*(1+b.wastage_percent/100)) need,
 COALESCE((SELECT SUM(qty) FROM stock_moves s WHERE s.move_type='out' AND s.order_id=b.order_id AND s.material_id=b.material_id),0) issued
 FROM bom_items b JOIN orders o ON o.id=b.order_id`;
const STOCK=`COALESCE((SELECT SUM(CASE WHEN move_type='in' THEN qty ELSE -qty END) FROM stock_moves s WHERE s.material_id=m.id),0)`;

const orderStock=id=>q(`WITH n AS(${NEED} WHERE b.order_id=$1 GROUP BY b.material_id,b.order_id)
 SELECT m.*,n.need,n.issued,${STOCK} stock FROM n JOIN materials m ON m.id=n.material_id ORDER BY m.name,m.color`,[id]);

// স্টক যেন ঋণাত্মক না হয়: মালামাল লক করে কাজ, শেষে ব্যালেন্স যাচাই
async function safeMove(materialId,work){
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    await c.query('SELECT 1 FROM materials WHERE id=$1 FOR UPDATE',[materialId]);
    await work(c);
    const {rows}=await c.query(`SELECT ${STOCK}>=0 ok FROM materials m WHERE id=$1`,[materialId]);
    await c.query(rows[0].ok?'COMMIT':'ROLLBACK');
    return rows[0].ok;
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}

function routes(app,only){
  const bad=(res,m)=>res.status(400).render('msg',{m});

  app.get('/stock',async(req,res)=>{
    const rows=await q(`WITH n AS(${NEED} WHERE o.status NOT IN('shipped','closed','cancelled') GROUP BY b.material_id,b.order_id),
     t AS(SELECT material_id,SUM(GREATEST(need-issued,0)) pending FROM n GROUP BY material_id)
     SELECT m.*,${STOCK} stock,COALESCE(t.pending,0) pending FROM materials m LEFT JOIN t ON t.material_id=m.id ORDER BY m.item_type DESC,m.name,m.color`);
    const orders=await q("SELECT id,order_no FROM orders WHERE status NOT IN('closed','cancelled') ORDER BY id DESC");
    const moves=await q(`SELECT s.*,to_char(s.move_date,'DD/MM/YYYY') d,m.name,m.color,m.unit,o.order_no,u.name by_name FROM stock_moves s
     JOIN materials m ON m.id=s.material_id LEFT JOIN orders o ON o.id=s.order_id LEFT JOIN users u ON u.id=s.created_by ORDER BY s.id DESC LIMIT 50`);
    const [{today}]=await q("SELECT to_char(now() AT TIME ZONE 'Asia/Dhaka','YYYY-MM-DD') today");
    res.render('stock',{rows,orders,moves,today});
  });

  app.post('/stock/materials',only('store','merchandiser'),async(req,res)=>{
    const b=req.body,name=(b.name||'').trim();
    if(!name||!['fabric','accessory'].includes(b.item_type))return bad(res,'মালামালের নাম ও ধরন দিন।');
    const r=await q('INSERT INTO materials(name,item_type,unit,color) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',
      [name,b.item_type,(b.unit||'').trim(),(b.color||'').trim()]);
    if(!r.length)return bad(res,'এই মালামাল আগেই তালিকায় আছে।');
    res.redirect('/stock');
  });

  app.post('/stock/moves',only('store'),async(req,res)=>{
    const b=req.body,qty=Number(b.qty),mid=Number(b.material_id);
    if(!mid||!(qty>=0.01)||!['in','out'].includes(b.move_type)||!b.move_date)return bad(res,'মালামাল, পরিমাণ ও তারিখ ঠিকভাবে দিন।');
    if(b.move_type==='out'&&b.order_id){
      const [o]=await q('SELECT status FROM orders WHERE id=$1',[b.order_id]);
      if(!o||['closed','cancelled'].includes(o.status))return bad(res,'বন্ধ বা বাতিল অর্ডারে মাল ইস্যু করা যায় না।');
    }
    const ok=await safeMove(mid,c=>c.query('INSERT INTO stock_moves(material_id,move_type,qty,move_date,challan_no,supplier,order_id,note,created_by,rate) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [mid,b.move_type,qty,b.move_date,b.challan_no,b.supplier,b.order_id||null,b.note,req.session.user.id,b.move_type==='in'&&Number(b.rate)>0?Number(b.rate):null]));
    if(!ok)return bad(res,'স্টকে এত মাল নেই, তাই ইস্যু করা যায়নি।');
    res.redirect('/stock');
  });

  app.post('/stock/min',only('store','merchandiser'),async(req,res)=>{
    const n=Number(req.body.min_stock);
    if(!Number(req.body.material_id)||req.body.min_stock===''||!(n>=0&&n<1e11))return bad(res,'মালামাল ও সঠিক পরিমাণ দিন।');
    await q('UPDATE materials SET min_stock=$1 WHERE id=$2',[n,req.body.material_id]);res.redirect('/stock');
  });

  // ভুল এন্ট্রি মোছা (শুধু অ্যাডমিন)
  app.post('/stock/moves/:id/delete',only(),async(req,res)=>{
    const [s]=await q('SELECT material_id FROM stock_moves WHERE id=$1',[req.params.id]);
    if(s&&!await safeMove(s.material_id,c=>c.query('DELETE FROM stock_moves WHERE id=$1',[req.params.id])))
      return bad(res,'এই গ্রহণ এন্ট্রি মুছলে স্টক ঋণাত্মক হয়ে যাবে। আগে সংশ্লিষ্ট ইস্যু মুছুন।');
    res.redirect('/stock');
  });
}
const lowStock=()=>q(`SELECT * FROM(SELECT m.name,m.color,m.unit,m.min_stock,${STOCK} stock FROM materials m WHERE m.min_stock>0) x WHERE stock<=min_stock ORDER BY stock/min_stock LIMIT 15`);
module.exports={routes,orderStock,lowStock};
