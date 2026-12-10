// ধাপ ৪ (ক): বেতন লক। ডাটাবেস ট্রিগার সব পথের পরিবর্তন আটকায়
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const init=()=>q(`ALTER TABLE workers ADD COLUMN IF NOT EXISTS basic_wage NUMERIC(14,2) NOT NULL DEFAULT 0;
 ALTER TABLE workers ADD COLUMN IF NOT EXISTS att_bonus NUMERIC(14,2) NOT NULL DEFAULT 0;
 ALTER TABLE workers ADD COLUMN IF NOT EXISTS joined DATE;
 CREATE TABLE IF NOT EXISTS payroll_lock(month TEXT PRIMARY KEY,locked_by INT REFERENCES users(id),locked_at TIMESTAMPTZ DEFAULT now());
 CREATE OR REPLACE FUNCTION payroll_guard() RETURNS trigger AS $$
 BEGIN
  IF (TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM payroll_lock WHERE month=OLD.month))
   OR (TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM payroll_lock WHERE month=NEW.month)) THEN RAISE EXCEPTION 'PAYROLL_LOCKED'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
 END $$ LANGUAGE plpgsql;
 DROP TRIGGER IF EXISTS payroll_guard ON payroll;
 CREATE TRIGGER payroll_guard BEFORE INSERT OR UPDATE OR DELETE ON payroll FOR EACH ROW EXECUTE FUNCTION payroll_guard()`);
function routes(app,only){
  app.get('/payroll-lock',only('accounts'),async(req,res)=>res.render('lock',{rows:await q(
    `SELECT p.month,l.month IS NOT NULL locked,COUNT(*)::int n FROM payroll p LEFT JOIN payroll_lock l ON l.month=p.month GROUP BY p.month,l.month ORDER BY p.month DESC`)}));
  app.post('/payroll-lock',only('accounts'),async(req,res)=>{
    await q('INSERT INTO payroll_lock(month,locked_by) VALUES($1,$2) ON CONFLICT DO NOTHING',[req.body.month,req.session.user.id]);res.redirect('/payroll-lock');});
  app.post('/payroll-unlock',only(),async(req,res)=>{ // শুধু অ্যাডমিন
    await q('DELETE FROM payroll_lock WHERE month=$1',[req.body.month]);res.redirect('/payroll-lock');});
}
module.exports={init,routes};
