require('dotenv').config();
const express=require('express'),session=require('express-session'),PgStore=require('connect-pg-simple')(session),bcrypt=require('bcryptjs');
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const stock=require('./stock');
const erp=require('./erp');
const app=express();
app.set('view engine','ejs');app.set('trust proxy',1);
app.use(express.urlencoded({extended:true}));app.use(express.static('public'));
app.use(session({store:new PgStore({pool,createTableIfMissing:true}),secret:process.env.SESSION_SECRET||'dev',resave:false,saveUninitialized:false,
  cookie:{maxAge:7*864e5,httpOnly:true,sameSite:'lax',secure:'auto'}}));
app.use((req,res,next)=>{res.locals.user=req.session.user||null;res.locals.path=req.path;next();});

// প্রতি অনুরোধে যাচাই: বন্ধ করা ইউজার সাথে সাথে বেরিয়ে যাবে
const login=async(req,res,next)=>{
  if(!req.session.user)return res.redirect('/login');
  const [u]=await q('SELECT id,name,role FROM users WHERE id=$1 AND active',[req.session.user.id]);
  if(!u)return req.session.destroy(()=>res.redirect('/login'));
  req.session.user=res.locals.user=u;next();
};
const only=(...r)=>(req,res,next)=>r.includes(req.session.user.role)||req.session.user.role==='admin'?next():res.status(403).render('msg',{m:'এই কাজের অনুমতি আপনার নেই।'});
const STATUS={booked:'বুকড',sampling:'স্যাম্পলিং',in_production:'প্রোডাকশনে',qc:'কিউসি',shipped:'শিপড',closed:'ক্লোজড'};
app.locals.STATUS=STATUS;
app.locals.ROLES={admin:'অ্যাডমিন',merchandiser:'মার্চেন্ডাইজার',store:'স্টোর',production:'প্রোডাকশন',qc:'কিউসি',accounts:'অ্যাকাউন্টস'};

app.get('/login',(req,res)=>res.render('login',{error:null}));
app.post('/login',async(req,res)=>{
  const [u]=await q('SELECT * FROM users WHERE username=$1 AND active',[req.body.username]);
  if(!u||!(await bcrypt.compare(req.body.password,u.password_hash)))return res.render('login',{error:'ইউজারনেম বা পাসওয়ার্ড ঠিক নয়'});
  req.session.user={id:u.id,name:u.name,role:u.role};res.redirect('/');
});
app.get('/logout',(req,res)=>req.session.destroy(()=>res.redirect('/login')));
app.use(login);
erp.routes(app,only);
stock.routes(app,only);

app.get('/password',(req,res)=>res.render('password',{msg:null}));
app.post('/password',async(req,res)=>{const b=req.body;
  const [u]=await q('SELECT password_hash FROM users WHERE id=$1',[req.session.user.id]);
  let msg='পাসওয়ার্ড বদলানো হয়েছে।';
  if(!await bcrypt.compare(b.current||'',u.password_hash))msg='বর্তমান পাসওয়ার্ড ঠিক নয়।';
  else if((b.password||'').length<6)msg='নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।';
  else await q('UPDATE users SET password_hash=$1 WHERE id=$2',[await bcrypt.hash(b.password,10),req.session.user.id]);
  res.render('password',{msg});});
app.post('/users/:id/toggle',only(),async(req,res)=>{
  await q('UPDATE users SET active=NOT active WHERE id=$1 AND id<>$2',[req.params.id,req.session.user.id]);res.redirect('/users');});

app.get('/',async(req,res)=>{
  const byStatus=await q('SELECT status,COUNT(*)::int n,COALESCE(SUM(total_qty),0)::int qty FROM orders GROUP BY status');
  const [c]=await q('SELECT (SELECT COUNT(*) FROM buyers)::int buyers,(SELECT COUNT(*) FROM orders)::int orders');
  const soon=await q("SELECT o.id,o.order_no,o.delivery_date,b.name buyer FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE o.status NOT IN('shipped','closed') AND o.delivery_date IS NOT NULL ORDER BY o.delivery_date LIMIT 5");
  res.render('dashboard',{byStatus,c,soon,...await erp.alerts()});
});

app.get('/buyers',async(req,res)=>res.render('buyers',{rows:await q('SELECT * FROM buyers ORDER BY name')}));
app.post('/buyers',only('merchandiser'),async(req,res)=>{const b=req.body;
  await q('INSERT INTO buyers(name,country,contact_person,email,phone) VALUES($1,$2,$3,$4,$5)',[b.name,b.country,b.contact_person,b.email,b.phone]);res.redirect('/buyers');});

app.get('/orders',async(req,res)=>{
  const st=req.query.status||null;
  res.render('orders',{st,rows:await q('SELECT o.*,b.name buyer FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE ($1::text IS NULL OR o.status=$1) ORDER BY o.id DESC',[st])});
});
app.get('/orders/new',only('merchandiser'),async(req,res)=>res.render('order_new',{buyers:await q('SELECT id,name FROM buyers ORDER BY name')}));
app.post('/orders',only('merchandiser'),async(req,res)=>{const b=req.body;
  const [o]=await q('INSERT INTO orders(order_no,buyer_id,style_no,description,unit_price,currency,delivery_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
    [b.order_no,b.buyer_id||null,b.style_no,b.description,b.unit_price||0,b.currency,b.delivery_date||null,req.session.user.id]);
  await q('INSERT INTO order_costing(order_id) VALUES($1)',[o.id]);res.redirect('/orders/'+o.id);});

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
  res.render('order',{o,items,bom,materials,mstock,c,calc:{mat,base,quote:base*(1+c.profit_percent/100)}});
});
const ownOrder=[only('merchandiser')];
app.post('/orders/:id/status',only('merchandiser','production','qc'),async(req,res)=>{
  if(STATUS[req.body.status])await q('UPDATE orders SET status=$1 WHERE id=$2',[req.body.status,req.params.id]);res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/items',ownOrder,async(req,res)=>{
  await q('INSERT INTO order_items(order_id,color,size,qty) VALUES($1,$2,$3,$4)',[req.params.id,req.body.color,req.body.size,req.body.qty]);
  await q('UPDATE orders SET total_qty=(SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id=$1) WHERE id=$1',[req.params.id]);res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/bom',ownOrder,async(req,res)=>{const b=req.body;
  const [m]=await q('SELECT * FROM materials WHERE id=$1',[b.material_id||0]);
  if(m)await q('INSERT INTO bom_items(order_id,material_id,item_type,item_name,unit,consumption_per_pc,wastage_percent,unit_cost) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
    [req.params.id,m.id,m.item_type,m.name+(m.color?' - '+m.color:''),m.unit,b.consumption_per_pc||0,b.wastage_percent||0,b.unit_cost||0]);
  res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/costing',only('merchandiser','accounts'),async(req,res)=>{const b=req.body;
  await q(`INSERT INTO order_costing(order_id,cm_cost,washing_cost,other_cost,profit_percent) VALUES($1,$2,$3,$4,$5)
   ON CONFLICT(order_id) DO UPDATE SET cm_cost=$2,washing_cost=$3,other_cost=$4,profit_percent=$5`,[req.params.id,b.cm_cost||0,b.washing_cost||0,b.other_cost||0,b.profit_percent||0]);res.redirect('/orders/'+req.params.id);});
app.post('/orders/:id/delete-row',ownOrder,async(req,res)=>{
  const t={items:'order_items',bom:'bom_items'}[req.body.t];
  if(t)await q(`DELETE FROM ${t} WHERE id=$1 AND order_id=$2`,[req.body.rid,req.params.id]);
  await q('UPDATE orders SET total_qty=(SELECT COALESCE(SUM(qty),0) FROM order_items WHERE order_id=$1) WHERE id=$1',[req.params.id]);res.redirect('/orders/'+req.params.id);});

app.get('/users',only(),async(req,res)=>res.render('users',{rows:await q('SELECT id,name,username,role,active FROM users ORDER BY id')}));
app.post('/users',only(),async(req,res)=>{const b=req.body;
  try{await q('INSERT INTO users(name,username,password_hash,role) VALUES($1,$2,$3,$4)',[b.name,b.username,await bcrypt.hash(b.password,10),b.role]);}catch(e){}
  res.redirect('/users');});

app.use((err,req,res,next)=>{console.error(err);res.status(500).render('msg',{m:'কিছু একটা সমস্যা হয়েছে: '+err.message});});
pool.init().then(erp.init).then(()=>app.listen(process.env.PORT||3000,()=>console.log('চালু')));
