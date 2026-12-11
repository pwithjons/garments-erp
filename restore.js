// ব্যবহার: node restore.js backup.json  (শুধু নতুন, খালি ডাটাবেসে)
require('dotenv').config();
const fs=require('fs'),bcrypt=require('bcryptjs'),pool=require('./db'),{TABLES}=require('./backup');
(async()=>{
  const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  // নতুন খালি ডাটাবেসে টেবিল না থাকলে আগে অ্যাপের মতোই তৈরি করে নেয়
  await pool.init();
  for(const m of ['erp','step2','step3','step4','files','tna','lines','audit'])await require('./'+m).init();
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const n=await c.query('SELECT (SELECT COUNT(*) FROM orders)+(SELECT COUNT(*) FROM workers)+(SELECT COUNT(*) FROM materials) n');
    if(Number(n.rows[0].n))throw new Error('ডাটাবেস খালি নয়, তাই restore বন্ধ।');
    if(data.users.some(u=>!u.password_hash)){
      if(!process.env.ADMIN_PASS)throw new Error('ADMIN_PASS দিন; সব ইউজারের অস্থায়ী পাসওয়ার্ড হবে।');
      const h=bcrypt.hashSync(process.env.ADMIN_PASS,10);
      data.users.forEach(u=>{u.password_hash=h;u.must_change_password=true;});
    }
    const names=[...TABLES.filter(t=>data[t]),...Object.keys(data).filter(t=>!TABLES.includes(t))];
    if(names.some(t=>!/^[a-z_]+$/.test(t)))throw new Error('ফাইল ঠিক নেই।');
    await c.query(`TRUNCATE ${names.join(',')} CASCADE`);
    for(const t of names){
      await c.query(`INSERT INTO ${t} SELECT * FROM jsonb_populate_recordset(NULL::${t},$1::jsonb)`,[JSON.stringify(data[t])]);
      const s=await c.query("SELECT pg_get_serial_sequence($1,column_name) s FROM information_schema.columns WHERE table_name=$1 AND column_name='id'",[t]);
      if(s.rows[0]?.s)await c.query(`SELECT setval($1,COALESCE((SELECT MAX(id) FROM ${t}),0)+1,false)`,[s.rows[0].s]);
    }
    await c.query('COMMIT');console.log('Restore সম্পন্ন।');
  }catch(e){await c.query('ROLLBACK');console.error(e.message);process.exitCode=1;}
  finally{c.release();await pool.end();}
})();
