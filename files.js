// ধাপ ৪ (খ): অর্ডারে ফাইল সংযুক্তি (Cloudflare R2)
const crypto=require('crypto'),path=require('path'),multer=require('multer');
const {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand}=require('@aws-sdk/client-s3');
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const E=process.env,ready=!!(E.R2_ACCOUNT_ID&&E.R2_ACCESS_KEY_ID&&E.R2_SECRET_ACCESS_KEY&&E.R2_BUCKET);
const s3=()=>new S3Client({region:'auto',endpoint:`https://${E.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,credentials:{accessKeyId:E.R2_ACCESS_KEY_ID,secretAccessKey:E.R2_SECRET_ACCESS_KEY}});
const TYPES=['.pdf','.jpg','.jpeg','.png','.xlsx','.docx'];
const one=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1}}).single('file');
// CSRF যাচাইয়ের আগে multipart ফর্ম পড়তে হয়; শুধু লগইন করা ইউজারের জন্য
const parse=(req,res,next)=>req.method==='POST'&&/^\/orders\/\d+\/files\/?$/.test(req.path)&&req.session.user
  ?one(req,res,e=>e?res.status(400).type('text/plain; charset=utf-8').send('ফাইল নেওয়া যায়নি (সর্বোচ্চ ৫ MB)।'):next()):next();
const init=()=>q(`CREATE TABLE IF NOT EXISTS order_files(id SERIAL PRIMARY KEY,order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,name TEXT NOT NULL,object_key TEXT NOT NULL,created_by INT REFERENCES users(id),created_at TIMESTAMPTZ DEFAULT now())`);
function routes(app,only){
  const bad=(res,m)=>res.status(400).render('msg',{m});
  const view=only('merchandiser','accounts','production','qc'),edit=only('merchandiser');
  const find=req=>q('SELECT * FROM order_files WHERE id=$1 AND order_id=$2',[req.params.file,req.params.id]).then(r=>r[0]);
  app.get('/orders/:id/files',view,async(req,res)=>{
    const [o]=await q('SELECT id,order_no FROM orders WHERE id=$1',[req.params.id]);
    if(!o)return bad(res,'অর্ডার পাওয়া যায়নি।');
    res.render('files',{o,ready,rows:await q('SELECT * FROM order_files WHERE order_id=$1 ORDER BY id DESC',[o.id])});});
  app.post('/orders/:id/files',edit,async(req,res)=>{
    const f=req.file,name=f?Buffer.from(f.originalname,'latin1').toString('utf8'):'',ext=path.extname(name).toLowerCase();
    if(!ready||!f||!TYPES.includes(ext))return bad(res,'PDF, ছবি, xlsx বা docx ফাইল দিন (R2 সেটআপ থাকতে হবে)।');
    const [o]=await q('SELECT id FROM orders WHERE id=$1',[req.params.id]);
    if(!o)return bad(res,'অর্ডার পাওয়া যায়নি।');
    const key=`orders/${o.id}/${crypto.randomUUID()}${ext}`;
    await s3().send(new PutObjectCommand({Bucket:E.R2_BUCKET,Key:key,Body:f.buffer}));
    await q('INSERT INTO order_files(order_id,name,object_key,created_by) VALUES($1,$2,$3,$4)',[o.id,name,key,req.session.user.id]);
    res.redirect(`/orders/${o.id}/files`);});
  app.get('/orders/:id/files/:file',view,async(req,res)=>{
    const f=ready&&await find(req);if(!f)return bad(res,'ফাইল পাওয়া যায়নি।');
    const r=await s3().send(new GetObjectCommand({Bucket:E.R2_BUCKET,Key:f.object_key}));
    res.attachment(f.name).send(Buffer.from(await r.Body.transformToByteArray()));});
  app.post('/orders/:id/files/:file/delete',edit,async(req,res)=>{
    const f=ready&&await find(req);if(!f)return bad(res,'ফাইল পাওয়া যায়নি।');
    await s3().send(new DeleteObjectCommand({Bucket:E.R2_BUCKET,Key:f.object_key}));
    await q('DELETE FROM order_files WHERE id=$1',[f.id]);
    res.redirect(`/orders/${req.params.id}/files`);});
}
module.exports={parse,init,routes};
