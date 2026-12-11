const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const rules=require('./rules');
const TODAY="(now() AT TIME ZONE 'Asia/Dhaka')::date";
// ফিল্ড: [কলাম, লেবেল, ধরন] — '!' মানে আবশ্যক, অ্যারে মানে ড্রপডাউন
const F=s=>s.split('|').map(x=>{const [n,l,t='text']=x.split(':');return{n,l,req:t.endsWith('!'),opt:t.includes(',')?t.replace('!','').split(','):null,t:t.replace('!','')};});
const M={
 production:{g:'প্রোডাকশন',l:'কাটিং ও সুইং',r:['production'],f:F('date:তারিখ:date!|order_id:অর্ডার:order!|line:লাইন|cutting:কাটিং:num|sewing:সুইং:num|finishing:ফিনিশিং:num')},
 qc:{g:'প্রোডাকশন',l:'কিউসি ও ডিফেক্ট',r:['qc'],f:F('date:তারিখ:date!|order_id:অর্ডার:order!|stage:ইন্সপেকশন:ইনলাইন,ফাইনাল|checked:চেক:num|defect:ডিফেক্টের ধরন|reject:রিজেক্ট:num|rework:রিওয়ার্ক:num')},
 tna:{g:'প্রোডাকশন',l:'TNA ক্যালেন্ডার',r:['merchandiser'],f:F('order_id:অর্ডার:order!|task:ধাপ:text!|due:ডেডলাইন:date!|done:সম্পন্নের তারিখ:date'),calc:['অবস্থা',`CASE WHEN done IS NOT NULL THEN 'সম্পন্ন' WHEN due<${TODAY} THEN 'দেরি' ELSE 'চলমান' END`]},
 samples:{g:'প্রোডাকশন',l:'স্যাম্পল',r:['merchandiser'],f:F('order_id:অর্ডার:order!|stage:ধাপ:Proto,Fit,Size Set,PP,Shipment|sent:পাঠানোর তারিখ:date|status:বায়ারের সিদ্ধান্ত:অপেক্ষমাণ,অনুমোদিত,বাতিল|comment:মন্তব্য')},
 suppliers:{g:'কেনাকাটা',l:'সাপ্লায়ার',r:['store','merchandiser','accounts'],f:F('name:নাম:text!|phone:ফোন|address:ঠিকানা')},
 po:{g:'কেনাকাটা',l:'পারচেজ অর্ডার',r:['store','merchandiser','accounts'],print:'পারচেজ অর্ডার',f:F('po_no:PO নং:text!|date:তারিখ:date!|supplier_id:সাপ্লায়ার:supplier!|order_id:অর্ডার:order|item:আইটেম|qty:পরিমাণ:num|rate:দর:num|paid:পরিশোধ:num'),calc:['পাওনা (দেনা)','COALESCE((SELECT SUM(i.qty*i.rate) FROM po_items i WHERE i.po_id=x.id),x.qty*x.rate)-x.paid']},
 shipments:{g:'শিপমেন্ট',l:'প্যাকিং ও শিপমেন্ট',r:['merchandiser','store'],print:'প্যাকিং লিস্ট',f:F('order_id:অর্ডার:order!|date:শিপমেন্ট তারিখ:date!|carton_no:কার্টন নং|color:কালার|size:সাইজ|cartons:কার্টন:num|per_carton:প্রতি কার্টনে:num|container:কন্টেইনার'),calc:['মোট পিস','cartons*per_carton']},
 invoices:{g:'শিপমেন্ট',l:'ইনভয়েস ও LC',r:['accounts','merchandiser'],print:'কমার্শিয়াল ইনভয়েস',f:F('inv_no:ইনভয়েস নং:text!|date:তারিখ:date!|order_id:অর্ডার:order!|amount:মূল্য:num|lc_no:LC নং|lc_date:LC তারিখ:date|received:আদায়:num'),calc:['বায়ারের কাছে পাওনা','amount-received']},
 workers:{g:'HR ও বেতন',l:'শ্রমিক',r:['accounts','production'],f:F('name:নাম:text!|card_no:কার্ড নং|designation:পদবি|line:লাইন|salary:মাসিক বেতন:num|ot_rate:ওভারটাইম রেট (ঘণ্টা):num|piece_rate:পিস রেট:num|basic_wage:মূল বেতন (basic):num|att_bonus:হাজিরা বোনাস:num|joined:যোগদানের তারিখ:date')},
 attendance:{g:'HR ও বেতন',l:'হাজিরা',r:['accounts','production'],f:F('date:তারিখ:date!|worker_id:শ্রমিক:worker!|status:অবস্থা:উপস্থিত,অনুপস্থিত,ছুটি|ot:ওভারটাইম ঘণ্টা:num'),uq:'date,worker_id'},
 payroll:{g:'HR ও বেতন',l:'বেতন শিট',r:['accounts'],print:'পে-স্লিপ',f:F('month:মাস:month!|worker_id:শ্রমিক:worker!|basic:বেতন:num|overtime:ওভারটাইম:num|piece_qty:পিস:num|piece_rate:পিস রেট:num|bonus:বোনাস:num|deduction:কর্তন:num'),calc:['নিট বেতন','round(basic+overtime+piece_qty*piece_rate+bonus-deduction,2)'],uq:'month,worker_id'}
};
const REF={order:['orders','order_no'],supplier:['suppliers','name'],worker:['workers','name']};
const SQL={num:'NUMERIC(14,2) NOT NULL DEFAULT 0',date:'DATE',order:'INT REFERENCES orders(id) ON DELETE CASCADE',supplier:'INT REFERENCES suppliers(id)',worker:'INT REFERENCES workers(id)'};
const NAMES=['suppliers','workers',...Object.keys(M).filter(k=>k!=='suppliers'&&k!=='workers')];
async function init(){
  for(const k of NAMES)await q(`CREATE TABLE IF NOT EXISTS ${k}(id SERIAL PRIMARY KEY,${M[k].f.map(f=>f.n+' '+(SQL[f.t]||'TEXT')).join(',')}${M[k].uq?`,UNIQUE(${M[k].uq})`:''})`);
}
const list=(k,where='',p=[])=>q(`SELECT x.*,${M[k].f.map(f=>REF[f.t]?`(SELECT ${REF[f.t][1]} FROM ${REF[f.t][0]} r WHERE r.id=x.${f.n}) ${f.n}_txt`:`x.${f.n}::text ${f.n}_txt`).join(',')}${M[k].calc?`,(${M[k].calc[1]})::text calc`:''} FROM ${k} x ${where} ORDER BY id DESC`,p);

// সব হিসাব টাকায়। মালের দর = ক্রয়ের ওজনভিত্তিক গড়; ক্রয়দর না থাকলে BOM দর × রেট
const report=()=>q(`WITH a AS(SELECT s.material_id,SUM(s.qty*COALESCE(s.rate,i.rate))/SUM(s.qty) rate FROM stock_moves s LEFT JOIN po_items i ON i.id=s.po_item_id
  WHERE s.move_type='in' AND COALESCE(s.rate,i.rate)>0 GROUP BY s.material_id),
 o AS(SELECT *,CASE WHEN currency='BDT' THEN 1 ELSE exchange_rate END fx,CASE WHEN status='cancelled' THEN 0 ELSE total_qty END bill FROM orders)
 SELECT o.id,o.order_no,o.currency,o.fx,o.total_qty qty,o.status,o.bill*o.unit_price*o.fx sales,
 (SELECT COALESCE(SUM(cutting),0) FROM production p WHERE p.order_id=o.id) cut,
 (SELECT COALESCE(SUM(sewing),0) FROM production p WHERE p.order_id=o.id) sew,
 (SELECT COALESCE(SUM(finishing),0) FROM production p WHERE p.order_id=o.id) finish,
 (SELECT COUNT(*) FROM stock_moves s WHERE s.order_id=o.id AND s.move_type='out' AND s.material_id NOT IN(SELECT material_id FROM a))::int est,
 COALESCE((SELECT SUM(s.qty*COALESCE(a.rate,COALESCE((SELECT AVG(unit_cost) FROM bom_items b WHERE b.order_id=o.id AND b.material_id=s.material_id),0)*o.fx)) FROM stock_moves s LEFT JOIN a ON a.material_id=s.material_id WHERE s.order_id=o.id AND s.move_type='out'),0)
 +o.bill*COALESCE((SELECT cm_cost+washing_cost+other_cost FROM order_costing c WHERE c.order_id=o.id),0)*o.fx cost
 FROM o ORDER BY o.id DESC`);
const alerts=async()=>({late:await q(`SELECT t.task,t.due::text due,o.id,o.order_no FROM tna t JOIN orders o ON o.id=t.order_id WHERE o.status<>'cancelled' AND t.done IS NULL AND t.due<${TODAY} ORDER BY t.due LIMIT 10`),
 near:await q(`SELECT id,order_no,delivery_date::text d FROM orders WHERE status NOT IN('shipped','closed','cancelled') AND delivery_date<=${TODAY}+7 ORDER BY delivery_date LIMIT 10`),rep:(await report()).filter(r=>r.status!=='cancelled').slice(0,6)});
const cell=v=>{let s=String(v??'');if(/^[=+@]|^-(?!\d)/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"';};
// ?format=xlsx দিলে আসল Excel ফাইল
async function xlsx(res,name,rows){
  const wb=new (require('exceljs').Workbook)(),ws=wb.addWorksheet(name.slice(0,31),{views:[{state:'frozen',ySplit:1}]});
  rows.forEach(r=>ws.addRow(r.map(v=>typeof v==='string'&&/^-?(0|[1-9]\d{0,11})(\.\d+)?$/.test(v)?Number(v):v??'')));
  ws.getRow(1).font={bold:true};ws.columns.forEach(c=>c.width=18);
  res.attachment(name+'.xlsx').send(Buffer.from(await wb.xlsx.writeBuffer()));
}
const csv=(res,name,rows)=>res.req.query.format==='xlsx'?xlsx(res,name,rows):res.attachment(name+'.csv').send('\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n'));

function routes(app,only){
  app.use((req,res,next)=>{res.locals.menu=Object.entries(M).filter(([,m])=>req.session.user.role==='admin'||m.r.includes(req.session.user.role));next();});
  for(const [k,m] of Object.entries(M)){
    const ok=only(...m.r),url='/m/'+k;
    app.get(url,ok,async(req,res)=>{
      const refs={};
      for(const f of m.f)if(REF[f.t])refs[f.t]=await q(`SELECT id,${f.t==='order'?"order_no||CASE WHEN status='cancelled' THEN ' (বাতিল)' ELSE '' END":REF[f.t][1]} label FROM ${REF[f.t][0]} ORDER BY id DESC`);
      const rows=await list(k),edit=rows.find(r=>r.id==req.query.edit)||null;
      res.render('mod',{title:m.l,k,m,rows,refs,edit});
    });
    app.post(url,ok,async(req,res)=>{const b=req.body,id=Number(b.id)||0;
      if(m.f.some(f=>f.req&&!b[f.n]))return res.status(400).render('msg',{m:'আবশ্যক ঘরগুলো পূরণ করুন।'});
      const cols=m.f.map(f=>f.n),vals=m.f.map(f=>f.t==='num'?Number(b[f.n])||0:b[f.n]||null);
      const bad=t=>res.status(400).render('msg',{m:t});
      if(m.f.some((f,i)=>f.t==='num'&&(vals[i]<0||(['production','qc'].includes(k)&&!Number.isInteger(vals[i])))))return bad('সংখ্যা ঋণাত্মক হবে না; প্রোডাকশন ও কিউসিতে পূর্ণ সংখ্যা দিন।');
      if(k==='qc'&&Number(b.reject||0)+Number(b.rework||0)>Number(b.checked||0))return bad('রিজেক্ট ও রিওয়ার্ক মিলে চেক করা পরিমাণের বেশি হতে পারে না।');
      const dupe=async(col)=>(await q(`SELECT 1 FROM ${k} WHERE lower(trim(${col}))=lower(trim($1)) AND id<>$2`,[b[col],id])).length;
      if(k==='po'&&await dupe('po_no'))return bad('এই PO নম্বর আগেই আছে।');
      if(k==='invoices'){
        if(await dupe('inv_no'))return bad('এই ইনভয়েস নম্বর আগেই আছে।');
        if(Number(b.received||0)>Number(b.amount||0))return bad('আদায়কৃত অঙ্ক ইনভয়েসের মূল্যের বেশি হতে পারে না।');
      }
      if(['production','qc','shipments'].includes(k)){
        const [o]=await q('SELECT status FROM orders WHERE id=$1',[b.order_id]);
        if(!o||rules.locked(o.status))return bad('বন্ধ বা বাতিল অর্ডারে এন্ট্রি দেওয়া যায় না।');
      }
      const save=c=>id?c.query(`UPDATE ${k} SET ${cols.map((c,i)=>c+'=$'+(i+1))} WHERE id=$${cols.length+1}`,[...vals,id])
        :c.query(`INSERT INTO ${k}(${cols}) VALUES(${cols.map((c,i)=>'$'+(i+1))})`,vals);
      if(k==='production'){
        const [old]=id?await q('SELECT order_id FROM production WHERE id=$1',[id]):[];
        const err=await rules.guarded([b.order_id,old?.order_id],save);
        if(err)return bad(err);
      }else await save(pool);
      res.redirect(url);});
    app.post(url+'/:id/delete',ok,async(req,res)=>{
      if(k==='po'&&(await q('SELECT 1 FROM stock_moves s JOIN po_items i ON i.id=s.po_item_id WHERE i.po_id=$1 LIMIT 1',[req.params.id])).length)
        return res.status(400).render('msg',{m:'এই PO-র মাল গ্রহণ হয়ে গেছে, তাই মোছা যাবে না।'});
      const del=c=>c.query(`DELETE FROM ${k} WHERE id=$1`,[req.params.id]);
      if(k==='production'){
        const [old]=await q('SELECT order_id FROM production WHERE id=$1',[req.params.id]);
        const err=await rules.guarded([old?.order_id],del);
        if(err)return res.status(400).render('msg',{m:err});
      }else await del(pool);
      res.redirect(url);});
    app.get(url+'.csv',ok,async(req,res)=>csv(res,k,[[...m.f.map(f=>f.l),...(m.calc?[m.calc[0]]:[])],...(await list(k)).map(r=>[...m.f.map(f=>r[f.n+'_txt']),...(m.calc?[r.calc]:[])])]));
    if(m.print)app.get(url+'/:id/print',ok,async(req,res)=>{const [r]=await list(k,'WHERE x.id=$1',[req.params.id]);
      r?res.render('print',{title:m.print,m,r}):res.redirect(url);});
  }
  const hr=only('accounts','production');
  app.get('/attendance-day',hr,async(req,res)=>{
    const [{d}]=await q(`SELECT COALESCE($1::date,${TODAY})::text d`,[req.query.date||null]);
    res.render('day',{title:'দৈনিক হাজিরা',d,rows:await q('SELECT w.id,w.name,w.card_no,a.status,a.ot FROM workers w LEFT JOIN attendance a ON a.worker_id=w.id AND a.date=$1 ORDER BY w.name',[d])});});
  app.post('/attendance-day',hr,async(req,res)=>{const b=req.body;
    const ids=[],sts=[],ots=[],bad=m=>res.status(400).render('msg',{m});
    if(!/^\d{4}-\d\d-\d\d$/.test(String(b.date||'')))return bad('তারিখ ঠিক নয়।');
    for(const [key,status] of Object.entries(b.s||{})){
      const wid=/^w\d{1,9}$/.test(key)?Number(key.slice(1)):0,ot=Number(b.ot?.[key])||0;
      if(!wid||!['উপস্থিত','অনুপস্থিত','ছুটি'].includes(status)||!(ot>=0&&ot<=24))return bad('হাজিরার তথ্য ঠিক নয় (ওভারটাইম ০ থেকে ২৪ ঘণ্টা)।');
      ids.push(wid);sts.push(status);ots.push(ot);
    }
    // একটি কোয়েরিতে সবার হাজিরা: দ্রুত, আর হয় সব সেভ হবে নয়তো কিছুই না
    if(ids.length)await q('INSERT INTO attendance(date,worker_id,status,ot) SELECT $1,x.w,x.s,x.o FROM unnest($2::int[],$3::text[],$4::numeric[]) x(w,s,o) ON CONFLICT(date,worker_id) DO UPDATE SET status=EXCLUDED.status,ot=EXCLUDED.ot',[b.date,ids,sts,ots]);
    res.redirect('/attendance-day?date='+encodeURIComponent(b.date));});
  // মাসের বেতন তৈরি: অনুপস্থিতি প্রতি দিন বেতন/৩০ কর্তন
  // OT = basic ÷ ২০৮ × ২ (basic না থাকলে শ্রমিকের OT রেট); ঈদ বোনাস = basic-এর %
  app.post('/payroll-generate',only('accounts'),async(req,res)=>{
    const month=String(req.body.month||''),pct=Number(req.body.festival||0),min=Number(req.body.min_months||0);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!(pct>=0&&pct<=200)||!(Number.isInteger(min)&&min>=0))return res.status(400).render('msg',{m:'মাস ও বোনাসের তথ্য ঠিকভাবে দিন।'});
    await q(`INSERT INTO payroll(month,worker_id,basic,overtime,piece_rate,bonus,deduction) SELECT $1,w.id,w.salary,
     round(CASE WHEN w.basic_wage>0 THEN w.basic_wage/208*2 ELSE w.ot_rate END*COALESCE(SUM(a.ot),0),2),w.piece_rate,
     round(CASE WHEN COUNT(a.id)>0 AND COUNT(*) FILTER(WHERE a.status IN('অনুপস্থিত','ছুটি'))=0 THEN w.att_bonus ELSE 0 END
      +CASE WHEN $3::int=0 OR w.joined<=(to_date($1,'YYYY-MM')+interval '1 month -1 day'-make_interval(months=>$3::int)) THEN w.basic_wage*$2::numeric/100 ELSE 0 END,2),
     round(w.salary/30*COUNT(*) FILTER(WHERE a.status='অনুপস্থিত'),2)
     FROM workers w LEFT JOIN attendance a ON a.worker_id=w.id AND to_char(a.date,'YYYY-MM')=$1 GROUP BY w.id ON CONFLICT(month,worker_id) DO NOTHING`,[month,pct,min]);
    res.redirect('/m/payroll');});
  app.get('/report',only('accounts','merchandiser'),async(req,res)=>res.render('report',{title:'মুনাফা রিপোর্ট',rows:await report()}));
  app.get('/report.csv',only('accounts','merchandiser'),async(req,res)=>csv(res,'report',[['অর্ডার','পরিমাণ','কাটিং','সুইং','ফিনিশিং','বিক্রয়','খরচ','মুনাফা','মুদ্রা'],...(await report()).map(r=>[r.order_no,r.qty,r.cut,r.sew,r.finish,r.fx?(+r.sales).toFixed(2):'',r.fx?(+r.cost).toFixed(2):'',r.fx?(r.sales-r.cost).toFixed(2):'',r.fx?'BDT':'রেট নেই'])]));
  app.get('/backup',only(),async(req,res)=>res.attachment('erp-backup.json').send(await require('./backup').dump(false)));
}
module.exports={init,routes,alerts};
