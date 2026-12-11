// TNA টেমপ্লেট: ডেলিভারি তারিখ থেকে পেছনে হিসাব
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const DEF=[['Fabric ও trims booking',60],['Lab dip approval',55],['PP sample approval',40],['Fabric in-house',30],['Cutting শুরু',25],['Sewing শুরু',20],['Finishing শুরু',10],['Final inspection',5],['Shipment',0]];
async function init(){
  await q('CREATE TABLE IF NOT EXISTS tna_template(task TEXT PRIMARY KEY,days INT NOT NULL CHECK(days>=0))');
  if(!(await q('SELECT 1 FROM tna_template LIMIT 1')).length)
    for(const d of DEF)await q('INSERT INTO tna_template VALUES($1,$2) ON CONFLICT DO NOTHING',d);
}
// বাকি ধাপের ডেডলাইন আবার বসে, আর যে ধাপ নেই তা যোগ হয়
async function apply(id){
  await q(`UPDATE tna x SET due=o.delivery_date-t.days FROM orders o,tna_template t WHERE o.id=$1 AND x.order_id=o.id AND x.task=t.task AND x.done IS NULL AND o.delivery_date IS NOT NULL`,[id]);
  await q(`INSERT INTO tna(order_id,task,due) SELECT o.id,t.task,o.delivery_date-t.days FROM orders o CROSS JOIN tna_template t
    WHERE o.id=$1 AND o.delivery_date IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tna x WHERE x.order_id=o.id AND x.task=t.task) ORDER BY t.days DESC`,[id]);
}
function routes(app,only){
  const m=only('merchandiser'),bad=(res,t)=>res.status(400).render('msg',{m:t});
  app.post('/orders/:id/tna',m,async(req,res)=>{
    const [o]=await q('SELECT delivery_date,status FROM orders WHERE id=$1',[req.params.id]);
    if(!o?.delivery_date||['closed','cancelled'].includes(o.status))return bad(res,'ডেলিভারি তারিখ লাগবে; বন্ধ বা বাতিল অর্ডারে হবে না।');
    await apply(req.params.id);res.redirect('/m/tna');});
  app.get('/tna-template',m,async(req,res)=>res.render('tna_template',{rows:await q('SELECT * FROM tna_template ORDER BY days DESC')}));
  app.post('/tna-template',m,async(req,res)=>{
    const lines=String(req.body.lines||'').split('\n').map(s=>s.trim()).filter(Boolean).map(s=>s.split('=').map(x=>x.trim()));
    if(!lines.length||lines.some(l=>l.length!==2||!l[0]||!/^\d{1,3}$/.test(l[1])))return bad(res,'প্রতি লাইনে "ধাপের নাম = দিন" লিখুন।');
    const c=await pool.connect();
    try{
      await c.query('BEGIN');await c.query('DELETE FROM tna_template');
      for(const l of lines)await c.query('INSERT INTO tna_template VALUES($1,$2) ON CONFLICT(task) DO UPDATE SET days=EXCLUDED.days',l);
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    res.redirect('/tna-template');});
}
module.exports={init,apply,routes};
