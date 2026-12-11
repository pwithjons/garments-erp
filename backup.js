// ব্যাকআপ: ম্যানুয়াল ডাউনলোড ও দৈনিক R2 কপি
const pool=require('./db');
const E=process.env;
// ক্রম গুরুত্বপূর্ণ: restore এই ক্রমে ডাটা ঢোকায়
const TABLES=['users','buyers','suppliers','materials','workers','orders','order_items','bom_items','order_costing','po','po_items','stock_moves',
 'attendance','payroll','production','qc','tna','shipments','invoices','payroll_lock','order_files'];
async function dump(withHash){
  const c=await pool.connect(),parts=[];
  try{
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const all=(await c.query("SELECT tablename t FROM pg_tables WHERE schemaname='public' AND tablename NOT LIKE '%session%'")).rows.map(r=>r.t);
    for(const t of [...TABLES.filter(t=>all.includes(t)),...all.filter(t=>!TABLES.includes(t))]){
      const row=t==='users'&&!withHash?"to_jsonb(x)-'password_hash'":'to_jsonb(x)';
      const r=await c.query(`SELECT COALESCE(jsonb_agg(${row}),'[]')::text j FROM "${t}" x`);
      parts.push(JSON.stringify(t)+':'+r.rows[0].j);
    }
    await c.query('COMMIT');
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  return '{'+parts.join(',')+'}';
}
async function daily(){
  if(!(E.R2_ACCOUNT_ID&&E.R2_ACCESS_KEY_ID&&E.R2_SECRET_ACCESS_KEY&&E.R2_BUCKET))return;
  const {S3Client,PutObjectCommand,HeadObjectCommand}=require('@aws-sdk/client-s3');
  const s3=new S3Client({region:'auto',endpoint:`https://${E.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,credentials:{accessKeyId:E.R2_ACCESS_KEY_ID,secretAccessKey:E.R2_SECRET_ACCESS_KEY}});
  const key={Bucket:E.R2_BUCKET,Key:`backups/${new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Dhaka'})}.json`};
  try{await s3.send(new HeadObjectCommand(key));return;}catch(e){if(e.$metadata?.httpStatusCode!==404)throw e;}
  await s3.send(new PutObjectCommand({...key,Body:await dump(true),ContentType:'application/json'}));
  console.log('ব্যাকআপ রাখা হলো:',key.Key);
}
const start=()=>{if(!(E.R2_ACCOUNT_ID&&E.R2_ACCESS_KEY_ID&&E.R2_SECRET_ACCESS_KEY&&E.R2_BUCKET))console.warn('সতর্কতা: R2 সেট নেই, তাই দৈনিক স্বয়ংক্রিয় ব্যাকআপ বন্ধ। নিয়মিত /backup থেকে হাতে ডাউনলোড করুন।');
  const run=()=>daily().catch(e=>console.error('ব্যাকআপ ব্যর্থ:',e.message));setTimeout(run,30000);setInterval(run,3600000);};
module.exports={dump,start,TABLES};
