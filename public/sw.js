// কোনো পেজ বা ডাটা cache করা হয় না; শুধু নেট না থাকলে বার্তা
self.addEventListener('fetch',e=>{
  if(e.request.mode==='navigate'&&e.request.method==='GET')e.respondWith(fetch(e.request).catch(()=>new Response(
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><h2>ইন্টারনেট সংযোগ নেই</h2><p>সংযোগ এলে আবার চেষ্টা করুন।</p>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}})));
});
