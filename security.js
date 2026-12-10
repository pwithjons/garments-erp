// নিরাপত্তা: হেডার, CSRF টোকেন, লগইন চেষ্টার সীমা
const crypto=require('crypto');

function secret(){
  const s=process.env.SESSION_SECRET;
  if(!s||['change-me','dev'].includes(s)){console.error('SESSION_SECRET সেট করুন (লম্বা এলোমেলো লেখা)। অ্যাপ চালু হলো না।');process.exit(1);}
  return s;
}
const headers=(req,res,next)=>{res.set({'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'});next();};

function csrf(req,res,next){
  if(!req.session.csrf)req.session.csrf=crypto.randomBytes(24).toString('hex');
  res.locals.csrf=req.session.csrf;
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const a=Buffer.from(String(req.body?._csrf||'')),b=Buffer.from(req.session.csrf);
  if(a.length===b.length&&crypto.timingSafeEqual(a,b))return next();
  res.status(403).render('msg',{m:'পাতাটির মেয়াদ শেষ। পাতাটি রিফ্রেশ করে আবার চেষ্টা করুন।'});
}

// ১৫ মিনিটে ভুল চেষ্টা: এক ইউজারনেমে ৫ বার, এক IP থেকে ৩০ বার
const WINDOW=15*60*1000,fails=new Map();
const keys=req=>[[req.ip+'|'+String(req.body?.username||'').toLowerCase(),5],[req.ip,30]];
const get=k=>{const f=fails.get(k);if(f&&f.until<Date.now()){fails.delete(k);return;}return f;};
const limiter={
  blocked:req=>keys(req).some(([k,max])=>(get(k)?.n||0)>=max),
  fail(req){if(fails.size>5000)for(const k of fails.keys())get(k);
    for(const [k] of keys(req)){const f=get(k)||{n:0,until:Date.now()+WINDOW};f.n++;fails.set(k,f);}},
  ok:req=>fails.delete(keys(req)[0][0])
};
module.exports={secret,headers,csrf,limiter};
