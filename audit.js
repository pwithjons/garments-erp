// অডিট লগ: কে কী করল, আর বদলানো বা মোছার আগের তথ্য
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const {TABLES}=require('./backup');
async function init(){
  await q(`CREATE TABLE IF NOT EXISTS audit(id SERIAL PRIMARY KEY,at TIMESTAMPTZ DEFAULT now(),user_name TEXT,action TEXT NOT NULL,detail JSONB);
   CREATE OR REPLACE FUNCTION audit_old() RETURNS trigger AS $$
   BEGIN
    IF TG_OP='DELETE' OR to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
     INSERT INTO audit(action,detail) VALUES('আগের তথ্য: '||TG_OP||' '||TG_TABLE_NAME,to_jsonb(OLD));
    END IF;
    RETURN NULL;
   END $$ LANGUAGE plpgsql;
   DELETE FROM audit WHERE at<now()-interval '180 days'`);
  const have=(await q("SELECT tablename t FROM pg_tables WHERE schemaname='public'")).map(r=>r.t);
  for(const t of [...TABLES,'samples'].filter(t=>t!=='users'&&have.includes(t)))
    await q(`DROP TRIGGER IF EXISTS audit_old ON ${t};CREATE TRIGGER audit_old AFTER UPDATE OR DELETE ON ${t} FOR EACH ROW EXECUTE FUNCTION audit_old()`);
}
// সফল POST (redirect) হলে লগ; পাসওয়ার্ড ও টোকেন বাদ
function log(req,res,next){
  const user=req.session.user;
  if(req.method==='POST'&&user)res.on('finish',()=>{
    if(res.statusCode<300||res.statusCode>=400)return;
    const body=Object.fromEntries(Object.entries(req.body||{}).filter(([k,v])=>v!==''&&!/pass|csrf|current|confirm/i.test(k)));
    q('INSERT INTO audit(user_name,action,detail) VALUES($1,$2,$3)',[user.username||user.name,req.path,JSON.stringify(body)]).catch(e=>console.error('audit:',e.message));
  });
  next();
}
function routes(app,only){
  app.get('/audit',only(),async(req,res)=>res.render('audit',{rows:await q(
    "SELECT to_char(at AT TIME ZONE 'Asia/Dhaka','DD-MM-YYYY HH24:MI:SS') t,user_name,action,detail::text d FROM audit ORDER BY id DESC LIMIT 300")}));
}
module.exports={init,log,routes};
