require('dotenv').config();
const express=require('express'),session=require('express-session'),PgStore=require('connect-pg-simple')(session),bcrypt=require('bcryptjs');
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const stock=require('./stock');
const erp=require('./erp'),step2=require('./step2'),step3=require('./step3'),step4=require('./step4'),files=require('./files'),audit=require('./audit'),tna=require('./tna'),ledger=require('./ledger'),lines=require('./lines');
const sec=require('./security'),rules=require('./rules');
const app=express();
app.disable('x-powered-by');app.use(sec.headers);
app.set('view engine','ejs');app.set('trust proxy',1);
app.use((req,res,next)=>{res.locals.user=null;res.locals.path=req.path;res.locals.csrf='';next();}); // ত্রুটির পাতা যেন সবসময় আঁকা যায়
app.use(express.urlencoded({extended:true,limit:'5mb',parameterLimit:50000})); // বড় কারখানার হাজিরা ফর্মের জন্য
app.use(express.static('public'));
app.use(session({store:new PgStore({pool,createTableIfMissing:true}),secret:sec.secret(),resave:false,saveUninitialized:false,
  cookie:{maxAge:7*864e5,httpOnly:true,sameSite:'lax',secure:'auto'}}));
app.use(files.parse);
app.use(sec.csrf);
app.use(audit.log);
app.use((req,res,next)=>{res.locals.user=req.session.user||null;res.locals.path=req.path;next();});

// প্রতি অনুরোধে যাচাই: বন্ধ করা ইউজার সাথে সাথে বেরিয়ে যাবে
const login=async(req,res,next)=>{
  if(!req.session.user)return res.redirect('/login');
  const [u]=await q('SELECT id,name,role,must_change_password FROM users WHERE id=$1 AND active',[req.session.user.id]);
  if(!u)return req.session.destroy(()=>res.redirect('/login'));
  req.session.user=res.locals.user=u;
  if(u.must_change_password&&req.path!=='/password')return res.redirect('/password');
  next();
};
const only=(...r)=>(req,res,next)=>r.includes(req.session.user.role)||req.session.user.role==='admin'?next():res.status(403).render('msg',{m:'এই কাজের অনুমতি আপনার নেই।'});
const STATUS={booked:'বুকড',sampling:'স্যাম্পলিং',in_production:'প্রোডাকশনে',qc:'কিউসি',shipped:'শিপড',closed:'ক্লোজড',cancelled:'বাতিল'};
const bad=(res,m)=>res.status(400).render('msg',{m});
const nonNeg=(...v)=>v.every(x=>Number.isFinite(Number(x||0))&&Number(x||0)>=0);
app.locals.STATUS=STATUS;
app.locals.ROLES={admin:'অ্যাডমিন',merchandiser:'মার্চেন্ডাইজার',store:'স্টোর',production:'প্রোডাকশন',qc:'কিউসি',accounts:'অ্যাকাউন্টস'};

app.get('/login',(req,res)=>res.render('login',{error:null}));
app.post('/login',async(req,res)=>{
  const fail=m=>res.render('login',{error:m});
  if(sec.limiter.blocked(req))return res.status(429).render('login',{error:'অনেকবার ভুল চেষ্টা হয়েছে। ১৫ মিনিট পর আবার চেষ্টা করুন।'});
  const name=String(req.body.username||''),pass=String(req.body.password||'');
  const [u]=await q('SELECT * FROM users WHERE username=$1 AND active',[name]);
  if(!u||!(await bcrypt.compare(pass,u.password_hash))){sec.limiter.fail(req);return fail('ইউজারনেম বা পাসওয়ার্ড ঠিক নয়');}
  sec.limiter.ok(req);
  if(pass==='admin123')await q('UPDATE users SET must_change_password=true WHERE id=$1',[u.id]);
  req.session.regenerate(e=>{if(e)return fail('লগইন করা যায়নি, আবার চেষ্টা করুন।');
    req.session.user={id:u.id,name:u.name,role:u.role};res.redirect('/');});
});
app.post('/logout',(req,res)=>req.session.destroy(()=>res.redirect('/login')));
app.use(login);
erp.routes(app,only);
stock.routes(app,only);
step2.routes(app,only);
step3.routes(app,only);
step4.routes(app,only);
files.routes(app,only);
audit.routes(app,only);
tna.routes(app,only);
ledger.routes(app,only);
lines.routes(app,only);

app.get('/password',(req,res)=>res.render('password',{msg:null}));
app.post('/password',async(req,res)=>{const b=req.body,cur=String(b.current||''),pw=String(b.password||'');
  const [u]=await q('SELECT password_hash FROM users WHERE id=$1',[req.session.user.id]);
  let msg='পাসওয়ার্ড বদলানো হয়েছে।';
  if(!await bcrypt.compare(cur,u.password_hash))msg='বর্তমান পাসওয়ার্ড ঠিক নয়।';
  else if(pw.length<8)msg='নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।';
  else if(pw===cur||pw==='admin123')msg='আলাদা একটি নতুন পাসওয়ার্ড দিন।';
  else{await q('UPDATE users SET password_hash=$1,must_change_password=false WHERE id=$2',[await bcrypt.hash(pw,10),req.session.user.id]);
    res.locals.user.must_change_password=false;}
  res.render('password',{msg});});
app.post('/users/:id/toggle',only(),async(req,res)=>{
  await q('UPDATE users SET active=NOT active WHERE id=$1 AND id<>$2',[req.params.id,req.session.user.id]);res.redirect('/users');});

app.get('/',async(req,res)=>{
  const byStatus=await q('SELECT status,COUNT(*)::int n,COALESCE(SUM(total_qty),0)::int qty FROM orders GROUP BY status');
  const [c]=await q('SELECT (SELECT COUNT(*) FROM buyers)::int buyers,(SELECT COUNT(*) FROM orders)::int orders');
  const soon=await q("SELECT o.id,o.order_no,o.delivery_date,b.name buyer FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE o.status NOT IN('shipped','closed','cancelled') AND o.delivery_date IS NOT NULL ORDER BY o.delivery_date LIMIT 5");
  res.render('dashboard',{byStatus,c,soon,...await erp.alerts(),low:await require('./stock').lowStock(),charts:await require('./charts')(req.session.user.role)});
});

app.get('/buyers',async(req,res)=>res.render('buyers',{rows:await q('SELECT * FROM buyers ORDER BY name')}));
app.post('/buyers',only('merchandiser'),async(req,res)=>{const b=req.body;
  await q('INSERT INTO buyers(name,country,contact_person,email,phone) VALUES($1,$2,$3,$4,$5)',[b.name,b.country,b.contact_person,b.email,b.phone]);res.redirect('/buyers');});

app.get('/orders',async(req,res)=>{
  const st=req.query.status||null;
  res.render('orders',{st,rows:await q('SELECT o.*,b.name buyer FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE ($1::text IS NULL OR o.status=$1) ORDER BY o.id DESC',[st])});
});
app.get('/orders/new',only('merchandiser'),async(req,res)=>res.render('order_new',{buyers:await q('SELECT id,name FROM buyers ORDER BY name')}));
const CURRENCY=['USD','EUR','BDT'];
const orderForm=b=>{
  const no=String(b.order_no||'').trim(),tol=b.tolerance_percent===''||b.tolerance_percent==null?3:Number(b.tolerance_percent);
  if(!no)return{error:'অর্ডার নং দিন।'};
  if(!nonNeg(b.unit_price,tol)||tol>20)return{error:'দাম ঋণাত্মক হবে না, টলারেন্স ০ থেকে ২০% এর মধ্যে দিন।'};
  if(!CURRENCY.includes(b.currency))return{error:'মুদ্রা ঠিক নয়।'};
  return{vals:[no,b.buyer_id||null,b.style_no,b.description,b.unit_price||0,b.currency,b.delivery_date||null,tol]};
};
const DUP='এই অর্ডার নং আগেই আছে। অন্য নম্বর দিন।';
app.post('/orders',only('merchandiser'),async(req,res)=>{
  const {error,vals}=orderForm(req.body);if(error)return bad(res,error);
  let o;
  try{[o]=await q('INSERT INTO orders(order_no,buyer_id,style_no,description,unit_price,currency,delivery_date,tolerance_percent,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',[...vals,req.session.user.id]);}
  catch(e){if(e.code==='23505')return bad(res,DUP);throw e;}
  await q('INSERT INTO order_costing(order_id) VALUES($1)',[o.id]);await tna.apply(o.id);res.redirect('/orders/'+o.id);});

// বন্ধ বা বাতিল অর্ডারে পরিবর্তন করা যাবে না
const openOrder=async(req,res,next)=>{
  const [o]=await q('SELECT * FROM orders WHERE id=$1',[req.params.id]);
  if(!o)return res.status(404).render('msg',{m:'অর্ডার পাওয়া যায়নি।'});
  if(rules.locked(o.status))return bad(res,'বন্ধ বা বাতিল অর্ডার পরিবর্তন করা যায় না।');
  req.order=o;next();
};
app.get('/orders/:id/edit',only('merchandiser'),openOrder,async(req,res)=>
  res.render('order_new',{o:req.order,buyers:await q('SELECT id,name FROM buyers ORDER BY name')}));
app.post('/orders/:id/edit',only('merchandiser'),openOrder,async(req,res)=>{
  const {error,vals}=orderForm(req.body);if(error)return bad(res,error);
  let m;
  try{m=await rules.guarded([req.order.id],c=>c.query('UPDATE orders SET order_no=$1,buyer_id=$2,style_no=$3,description=$4,unit_price=$5,currency=$6,delivery_date=$7,tolerance_percent=$8 WHERE id=$9',[...vals,req.order.id]));}
  catch(e){if(e.code==='23505')return bad(res,DUP);throw e;}
  if(m)return bad(res,m);
  res.redirect('/orders/'+req.order.id);});
app.post('/orders/:id/cancel',only('merchandiser'),openOrder,async(req,res)=>{
  const reason=String(req.body.reason||'').trim();
  if(!reason)return bad(res,'বাতিলের কারণ লিখুন।');
  if(req.order.status==='shipped')return bad(res,'শিপ হওয়া অর্ডার বাতিল করা যায় না।');
  await q("UPDATE orders SET prev_status=status,status='cancelled',cancel_reason=$1 WHERE id=$2 AND status<>'cancelled'",[reason,req.order.id]);
  res.redirect('/orders/'+req.order.id);});
app.post('/orders/:id/restore',only(),async(req,res)=>{
  await q("UPDATE orders SET status=COALESCE(prev_status,'booked'),prev_status=NULL,cancel_reason=NULL WHERE id=$1 AND status='cancelled'",[req.params.id]);
  res.redirect('/orders/'+req.params.id);});

app.get('/orders/:id',async(req,res)=>{
  const [o]=await q('SELECT o.*,b.name buyer FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE o.id=$1',[req.params.id]);
  if(!o)return res.status(404).render('msg',{m:'অর্ডার পাওয়া যায়নি।'});
  const items=await q('SELECT * FROM order_items WHERE order_id=$1 ORDER BY id',[o.id]);
  const bom=await q('SELECT * FROM bom_items WHERE order_id=$1 ORDER BY id',[o.id]);
  const [cost]=await q('SELECT * FROM order_costing WHERE order_id=$1',[o.id]);
  const mat=bom.reduce((s,i)=>s+i.consumption_per_pc*i.unit_cost*(1+i.wastage_percent/100),0);
  const c=cost||{cm_cost:0,washing_cost:0,other_cost:0,profit_percent:10};
  const base=mat+ +c.cm_cost+ +c.washing_cost+ +c.other_cost;
  const materials=await q('SELECT * FROM materials ORDER BY name,color');
  const mstock=await stock.orderStock(o.id);
  const editItem=items.find(i=>i.id==req.query.item)||null,editBom=bom.find(i=>i.id==req.query.bom)||null;
  res.render('order',{o,items,bom,materials,mstock,c,editItem,editBom,next:rules.nextStatus(o.status,req.session.user.role),locked:rules.locked(o.status),calc:{mat,base,quote:base*(1+c.profit_percent/100)}});
});
const ownOrder=[only('merchandiser'),openOrder];
const SUM='UPDATE orders SET total_qty=(SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id=$1) WHERE id=$1';
app.post('/orders/:id/status',only('merchandiser','production','qc'),async(req,res)=>{
  const [o]=await q('SELECT status,total_qty FROM orders WHERE id=$1',[req.params.id]),to=req.body.status;
  if(!o||!rules.nextStatus(o.status,req.session.user.role).includes(to))return bad(res,'এই অবস্থা থেকে সরাসরি ওই অবস্থায় যাওয়া যায় না।');
  if(to==='in_production'&&!o.total_qty)return bad(res,'প্রোডাকশনে নেওয়ার আগে কালার-সাইজ পরিমাণ যোগ করুন।');
  await q('UPDATE orders SET status=$1 WHERE id=$2 AND status=$3',[to,req.params.id,o.status]);res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/items',ownOrder,async(req,res)=>{
  const b=req.body,id=req.order.id,rid=Number(b.rid)||0,qty=Number(b.qty),color=String(b.color||'').trim(),size=String(b.size||'').trim();
  if(!color||!size||!Number.isInteger(qty)||qty<=0)return bad(res,'কালার, সাইজ ও ধনাত্মক পূর্ণ সংখ্যার পরিমাণ দিন।');
  const [dup]=await q('SELECT 1 FROM order_items WHERE order_id=$1 AND lower(color)=lower($2) AND lower(size)=lower($3) AND id<>$4',[id,color,size,rid]);
  if(dup)return bad(res,'এই কালার-সাইজ আগেই আছে। সেটি এডিট করুন।');
  const m=await rules.guarded([id],async c=>{
    if(rid)await c.query('UPDATE order_items SET color=$1,size=$2,qty=$3 WHERE id=$4 AND order_id=$5',[color,size,qty,rid,id]);
    else await c.query('INSERT INTO order_items(order_id,color,size,qty) VALUES($1,$2,$3,$4)',[id,color,size,qty]);
    await c.query(SUM,[id]);});
  if(m)return bad(res,m);
  res.redirect('/orders/'+id);});
app.post('/orders/:id/bom',ownOrder,async(req,res)=>{const b=req.body,id=req.order.id,rid=Number(b.rid)||0;
  if(!nonNeg(b.consumption_per_pc,b.wastage_percent,b.unit_cost)||Number(b.wastage_percent||0)>100)return bad(res,'BOM-এর সংখ্যা ঋণাত্মক হবে না, ওয়েস্টেজ ১০০% এর বেশি নয়।');
  const [m]=await q('SELECT * FROM materials WHERE id=$1',[b.material_id||0]);
  if(!m)return bad(res,'মালামাল বাছাই করুন।');
  const v=[m.id,m.item_type,m.name+(m.color?' - '+m.color:''),m.unit,b.consumption_per_pc||0,b.wastage_percent||0,b.unit_cost||0];
  if(rid)await q('UPDATE bom_items SET material_id=$1,item_type=$2,item_name=$3,unit=$4,consumption_per_pc=$5,wastage_percent=$6,unit_cost=$7 WHERE id=$8 AND order_id=$9',[...v,rid,id]);
  else await q('INSERT INTO bom_items(material_id,item_type,item_name,unit,consumption_per_pc,wastage_percent,unit_cost,order_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...v,id]);
  res.redirect('/orders/'+id);});
app.post('/orders/:id/costing',only('merchandiser','accounts'),openOrder,async(req,res)=>{const b=req.body;
  if(!nonNeg(b.cm_cost,b.washing_cost,b.other_cost,b.profit_percent))return bad(res,'কস্টিং-এর সংখ্যা ঋণাত্মক হবে না।');
  await q(`INSERT INTO order_costing(order_id,cm_cost,washing_cost,other_cost,profit_percent) VALUES($1,$2,$3,$4,$5)
   ON CONFLICT(order_id) DO UPDATE SET cm_cost=$2,washing_cost=$3,other_cost=$4,profit_percent=$5`,[req.params.id,b.cm_cost||0,b.washing_cost||0,b.other_cost||0,b.profit_percent||0]);res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/delete-row',ownOrder,async(req,res)=>{
  const t={items:'order_items',bom:'bom_items'}[req.body.t],id=req.order.id;
  const m=t&&await rules.guarded([id],async c=>{
    await c.query(`DELETE FROM ${t} WHERE id=$1 AND order_id=$2`,[req.body.rid,id]);await c.query(SUM,[id]);});
  if(m)return bad(res,m);
  res.redirect('/orders/'+id);});

app.get('/users',only(),async(req,res)=>res.render('users',{rows:await q('SELECT id,name,username,role,active FROM users ORDER BY id')}));
app.post('/users',only(),async(req,res)=>{const b=req.body,name=String(b.name||'').trim(),username=String(b.username||'').trim(),pw=String(b.password||'');
  if(!name||!username||pw.length<8||!app.locals.ROLES[b.role])return bad(res,'নাম, ইউজারনেম, ভূমিকা ও কমপক্ষে ৮ অক্ষরের পাসওয়ার্ড দিন।');
  try{await q('INSERT INTO users(name,username,password_hash,role) VALUES($1,$2,$3,$4)',[name,username,await bcrypt.hash(pw,10),b.role]);}
  catch(e){if(e.code==='23505')return bad(res,'এই ইউজারনেম আগেই আছে। অন্য একটি দিন।');throw e;}
  res.redirect('/users');});

const PGMSG={'23505':'এই তথ্য আগেই আছে (একই তারিখ, মাস বা নম্বর)। যেটি আছে সেটি এডিট করুন।','23503':'এই তথ্যের সাথে অন্য রেকর্ড যুক্ত আছে, তাই মোছা বা বদলানো যাবে না।',
  '22003':'সংখ্যাটি অনেক বড়। ঠিক সংখ্যা দিন।','22007':'তারিখ ঠিক নয়।','22008':'তারিখ ঠিক নয়।','22P02':'কোনো ঘরের তথ্য ঠিক নয়।','23514':'কোনো ঘরের মান সীমার বাইরে।'};
app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(String(err.message).includes('PAYROLL_LOCKED'))return res.status(400).render('msg',{m:'এই মাসের বেতন লক করা আছে।'});
  if(err.type==='entity.too.large'||err.type==='parameters.too.many')return res.status(413).render('msg',{m:'একসাথে অনেক বেশি তথ্য পাঠানো হয়েছে।'});
  if(req.method==='GET'&&['22P02','22003'].includes(err.code))return res.status(404).render('msg',{m:'তথ্য পাওয়া যায়নি।'}); // ভুল ID ঠিকানায়
  if(PGMSG[err.code])return res.status(400).render('msg',{m:PGMSG[err.code]});
  console.error(err);res.status(500).render('msg',{m:'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।'});});
pool.init().then(erp.init).then(step2.init).then(step3.init).then(step4.init).then(files.init).then(tna.init).then(lines.init).then(audit.init).then(()=>require('./backup').start()).then(()=>app.listen(process.env.PORT||3000,()=>console.log('চালু')));
