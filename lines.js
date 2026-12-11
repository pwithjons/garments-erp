// লাইন অনুযায়ী দৈনিক target, আসল সুইং ও efficiency
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const init=()=>q(`CREATE TABLE IF NOT EXISTS line_target(date DATE NOT NULL,line TEXT NOT NULL,target INT NOT NULL CHECK(target>0),manpower INT NOT NULL CHECK(manpower>0),
 hours NUMERIC(4,1) NOT NULL CHECK(hours>0 AND hours<=24),smv NUMERIC(6,2) NOT NULL CHECK(smv>0),PRIMARY KEY(date,line))`);
const KEY="lower(trim(line))";
function routes(app,only){
  const p=only('production'),day=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().startsWith(s)?s:null;
  app.get('/lines',p,async(req,res)=>{
    const date=day(String(req.query.date))||(await q("SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date::text d"))[0].d;
    const rows=await q(`WITH a AS(SELECT ${KEY} k,MIN(trim(line)) line,SUM(sewing)::int done FROM production WHERE date=$1 AND trim(line)<>'' GROUP BY 1),
      t AS(SELECT *,${KEY} k FROM line_target WHERE date=$1)
      SELECT COALESCE(t.line,a.line) line,t.target,t.manpower,t.hours,t.smv,COALESCE(a.done,0) done FROM t FULL JOIN a ON a.k=t.k ORDER BY 1`,[date]);
    res.render('lines',{date,rows});});
  app.post('/lines',p,async(req,res)=>{
    const b=req.body,date=day(String(b.date)),line=String(b.line||'').trim();
    const [target,manpower,hours,smv]=['target','manpower','hours','smv'].map(k=>Number(b[k]));
    if(!date||!line||!(Number.isInteger(target)&&target>0&&Number.isInteger(manpower)&&manpower>0&&hours>0&&hours<=24&&smv>0&&smv<1000))
      return res.status(400).render('msg',{m:'তারিখ, লাইন, target, জনবল, ঘণ্টা ও SMV ঠিকভাবে দিন।'});
    const c=await pool.connect();
    try{
      await c.query('BEGIN');
      await c.query(`DELETE FROM line_target WHERE date=$1 AND ${KEY}=lower($2)`,[date,line]);
      await c.query('INSERT INTO line_target VALUES($1,$2,$3,$4,$5,$6)',[date,line,target,manpower,hours,smv]);
      await c.query('COMMIT');
    }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
    res.redirect('/lines?date='+date);});
}
module.exports={init,routes};
