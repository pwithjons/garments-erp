require('dotenv').config();
const {Pool}=require('pg'),fs=require('fs'),bcrypt=require('bcryptjs');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
pool.init=async()=>{
  await pool.query(fs.readFileSync(__dirname+'/schema.sql','utf8'));
  const {rows}=await pool.query('SELECT 1 FROM users LIMIT 1');
  if(!rows.length){
    const h=await bcrypt.hash(process.env.ADMIN_PASS||'admin123',10);
    await pool.query("INSERT INTO users(name,username,password_hash,role,must_change_password) VALUES('Admin',$1,$2,'admin',true)",[process.env.ADMIN_USER||'admin',h]);
    console.log('প্রথম অ্যাডমিন তৈরি হয়েছে');
  }
};
module.exports=pool;
