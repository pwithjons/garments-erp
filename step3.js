// ধাপ ৩: ক্রয়দর, এক্সচেঞ্জ রেট, ইনভয়েস ও প্যাকিং লিস্ট প্রিন্ট
const pool=require('./db'),q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const init=()=>q(`ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS rate NUMERIC(14,2);
 ALTER TABLE orders ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(12,4)`);
const ORDER=`SELECT o.*,b.name buyer,b.country,b.contact_person FROM orders o LEFT JOIN buyers b ON b.id=o.buyer_id WHERE o.id=$1`;
function routes(app,only){
  app.post('/report/rate/:id',only('accounts','merchandiser'),async(req,res)=>{
    const n=Number(req.body.rate);
    if(!(n>0&&n<100000))return res.status(400).render('msg',{m:'সঠিক এক্সচেঞ্জ রেট দিন।'});
    await q('UPDATE orders SET exchange_rate=$1 WHERE id=$2',[n,req.params.id]);res.redirect('/report');});
  const doc=(type,roles)=>app.get(`/doc/${type}/:id`,only(...roles),async(req,res)=>{
    const [r]=await q(`SELECT *,to_char(date,'DD-MM-YYYY') d${type==='invoices'?",to_char(lc_date,'DD-MM-YYYY') lcd":''} FROM ${type} WHERE id=$1`,[req.params.id]);
    const [o]=r?await q(ORDER,[r.order_id]):[];
    if(!o)return res.status(404).render('msg',{m:'তথ্য পাওয়া যায়নি।'});
    // প্যাকিং লিস্টে একই অর্ডারের একই তারিখের সব সারি
    const rows=type==='shipments'?await q('SELECT * FROM shipments WHERE order_id=$1 AND date IS NOT DISTINCT FROM $2::date ORDER BY id',[o.id,r.date]):[];
    const [{shipped}]=await q('SELECT COALESCE(SUM(cartons*per_carton),0) shipped FROM shipments WHERE order_id=$1',[o.id]);
    res.render('doc',{type,r,o,rows,shipped:Number(shipped),company:process.env.COMPANY_NAME||'Your Company Name',address:process.env.COMPANY_ADDRESS||''});});
  doc('invoices',['accounts','merchandiser']);
  doc('shipments',['merchandiser','store']);
}
module.exports={init,routes};
