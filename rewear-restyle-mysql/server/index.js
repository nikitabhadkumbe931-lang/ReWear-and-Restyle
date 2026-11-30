import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import nodemailer from 'nodemailer';
import { co2Avoided, methodology } from './impact.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 5000);
const DB = process.env.DB_NAME || 'rewear_restyle';
const IS_PROD = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET || (IS_PROD ? '' : 'dev_secret');
if (IS_PROD && (JWT_SECRET.length < 32)) { console.error('Set JWT_SECRET (32+ chars) in production'); process.exit(1); }
const APP_URL = process.env.APP_URL || 'http://localhost:5173';
const SMTP_ON = !!process.env.SMTP_HOST;
const mailer = SMTP_ON ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT||587), secure: process.env.SMTP_PORT==='465', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }) : null;
const RZP_ON = !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const SMS_ON = !!(process.env.MSG91_AUTH_KEY && process.env.MSG91_FLOW_ID);
const OTP_EMAIL = SMTP_ON || !IS_PROD;   // in development the code is printed in the backend terminal
const OTP_PHONE = SMS_ON  || !IS_PROD;
const COD_MAX = Number(process.env.COD_MAX_AMOUNT || 5000);
const PAY_WINDOW_MIN = Number(process.env.PAYMENT_WINDOW_MIN || 30);
const RZP_API = process.env.RAZORPAY_API || 'https://api.razorpay.com/v1';
const COURIERS = ['Delhivery','India Post','DTDC','Blue Dart','Xpressbees','Ecom Express','Shadowfax','Other'];
async function sendMail(to, subject, html){ if(!mailer){ console.log('[mail disabled]', to, subject); return; } await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html }); }

const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' }, contentSecurityPolicy: false }));
app.use(cors({ origin: FRONTEND_ORIGIN, credentials: true }));
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
const uploads = path.join(__dirname, 'uploads');
fs.mkdirSync(uploads, { recursive: true });
app.use('/uploads', express.static(uploads));
const authLimiter = rateLimit({ windowMs: 15*60*1000, limit: Number(process.env.AUTH_RATE_LIMIT || 30), standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts. Try again in 15 minutes.' } });
app.use('/api/auth', authLimiter);

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  waitForConnections: true,
  connectionLimit: 10
});

async function columnExists(connection, table, column) {
  const [rows] = await connection.query(
    `SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?`,
    [DB, table, column]
  );
  return Number(rows[0].n) > 0;
}

async function init() {
  const c = await pool.getConnection();
  try {
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${DB}\``);
    await c.query(`USE \`${DB}\``);
    await c.query(`CREATE TABLE IF NOT EXISTS users(
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(180) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('buyer','seller','admin') NOT NULL DEFAULT 'buyer',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    await c.query(`CREATE TABLE IF NOT EXISTS products(
      id INT AUTO_INCREMENT PRIMARY KEY,
      seller_id INT NOT NULL,
      title VARCHAR(180) NOT NULL,
      category VARCHAR(80) NOT NULL,
      size VARCHAR(30) NOT NULL,
      condition_text VARCHAR(80) NOT NULL,
      price DECIMAL(10,2) NOT NULL,
      description TEXT,
      image_url VARCHAR(255),
      co2e_kg DECIMAL(8,2) DEFAULT 3,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      sold_at TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(seller_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await c.query(`CREATE TABLE IF NOT EXISTS orders(
      id INT AUTO_INCREMENT PRIMARY KEY,
      buyer_id INT NOT NULL,
      total_amount DECIMAL(10,2) NOT NULL,
      co2e_saved DECIMAL(10,2) DEFAULT 0,
      status VARCHAR(40) DEFAULT 'Placed',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(buyer_id) REFERENCES users(id) ON DELETE CASCADE
    )`);
    await c.query(`CREATE TABLE IF NOT EXISTS cart_items(
      id INT AUTO_INCREMENT PRIMARY KEY,
      buyer_id INT NOT NULL,
      product_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_buyer_product (buyer_id, product_id),
      FOREIGN KEY(buyer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
    )`);
    await c.query(`CREATE TABLE IF NOT EXISTS order_items(
      id INT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      product_id INT NOT NULL,
      quantity INT DEFAULT 1,
      price DECIMAL(10,2) NOT NULL,
      FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY(product_id) REFERENCES products(id)
    )`);

    // Safe migration for databases created by the first version of the project.
    if (!(await columnExists(c, 'products', 'status'))) await c.query(`ALTER TABLE products ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'active'`);
    if (!(await columnExists(c, 'products', 'sold_at'))) await c.query(`ALTER TABLE products ADD COLUMN sold_at TIMESTAMP NULL`);

    await c.query(`CREATE TABLE IF NOT EXISTS order_events(
      id INT AUTO_INCREMENT PRIMARY KEY, order_id INT NOT NULL, status VARCHAR(40) NOT NULL, note VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE)`);
    const add = async (t, col, def) => { if (!(await columnExists(c, t, col))) await c.query(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`); };
    await add('users','email_verified','TINYINT(1) NOT NULL DEFAULT 0');
    await add('users','verify_token','VARCHAR(64) NULL');
    await add('users','reset_token','VARCHAR(64) NULL');
    await add('users','reset_expires','DATETIME NULL');
    await add('orders','payment_method',"VARCHAR(20) NOT NULL DEFAULT 'COD'");
    await add('orders','payment_status',"VARCHAR(20) NOT NULL DEFAULT 'Pending'");
    await add('orders','payment_ref','VARCHAR(80) NULL');
    await add('orders','ship_name','VARCHAR(120) NULL');
    await add('orders','ship_phone','VARCHAR(20) NULL');
    await add('orders','ship_address','VARCHAR(400) NULL');
    await add('orders','ship_pincode','VARCHAR(10) NULL');
    await add('products','brand','VARCHAR(100) NULL');
    await add('products','original_price','DECIMAL(10,2) NULL');
    await add('products','times_worn','INT NULL');
    await add('products','seller_price','DECIMAL(10,2) NULL');
    await add('products','invoice_url','VARCHAR(255) NULL');
    await add('products','video_url','VARCHAR(255) NULL');
    await add('products','review_status',"VARCHAR(20) NOT NULL DEFAULT 'approved'"); // old rows stay live; new rows are inserted as 'pending'
    await add('products','admin_note','VARCHAR(500) NULL');
    await add('products','reviewed_at','TIMESTAMP NULL');
    await c.query(`CREATE TABLE IF NOT EXISTS otps(
      id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, channel VARCHAR(10) NOT NULL, code_hash VARCHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL, attempts INT NOT NULL DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_otp_user (user_id), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`);
    await add('users','phone','VARCHAR(15) NULL');
    await add('users','phone_verified','TINYINT(1) NOT NULL DEFAULT 0');
    await add('users','pickup_name','VARCHAR(120) NULL');
    await add('users','pickup_phone','VARCHAR(15) NULL');
    await add('users','pickup_address','VARCHAR(400) NULL');
    await add('users','pickup_pincode','VARCHAR(10) NULL');
    await add('orders','seller_id','INT NULL');
    await add('orders','payment_group','VARCHAR(40) NULL');
    await add('orders','payment_id','VARCHAR(80) NULL');
    await add('orders','courier','VARCHAR(40) NULL');
    await add('orders','tracking_no','VARCHAR(60) NULL');
    await add('orders','shipped_at','TIMESTAMP NULL');
    await add('orders','ship_photo','VARCHAR(120) NULL');
    await add('orders','delivered_photo','VARCHAR(120) NULL');
    await add('orders','delivered_at','TIMESTAMP NULL');
    await c.query(`CREATE TABLE IF NOT EXISTS signups(
      id INT AUTO_INCREMENT PRIMARY KEY, email VARCHAR(190) NOT NULL UNIQUE, name VARCHAR(100) NOT NULL, phone VARCHAR(15) NOT NULL,
      password_hash VARCHAR(100) NOT NULL, role VARCHAR(10) NOT NULL, channel VARCHAR(10) NOT NULL, code_hash VARCHAR(64) NOT NULL,
      expires_at DATETIME NOT NULL, attempts INT NOT NULL DEFAULT 0, resends INT NOT NULL DEFAULT 0,
      last_sent_at DATETIME NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
    await c.query(`CREATE TABLE IF NOT EXISTS notifications(
      id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, order_id INT NULL, message VARCHAR(255) NOT NULL,
      is_read TINYINT(1) NOT NULL DEFAULT 0, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_notif_user (user_id, is_read), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE)`);
    const [a] = await c.query(`SELECT id FROM users WHERE email=?`, [process.env.ADMIN_EMAIL||'admin@rewear.local']);
    if (!a.length) {
      const h = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'Admin@123', 10);
      if (IS_PROD && !process.env.ADMIN_PASSWORD) console.warn('WARNING: set ADMIN_PASSWORD before first production start');
      await c.query(`INSERT INTO users(name,email,password_hash,role,email_verified) VALUES(?,?,?,?,1)`, ['ReWear Admin',process.env.ADMIN_EMAIL||'admin@rewear.local',h,'admin']);
    }
  } finally { c.release(); }
}

const MAX_WEARS = 5;
const privateDir = path.join(__dirname, 'private'); // invoices live here, never served publicly
fs.mkdirSync(privateDir, { recursive: true });
const EXT = { 'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif','application/pdf':'.pdf','video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov' };
const ALLOWED = { image:['image/jpeg','image/png','image/webp','image/gif'], invoice:['image/jpeg','image/png','image/webp','application/pdf'], parcel:['image/jpeg','image/png','image/webp'], proof:['image/jpeg','image/png','image/webp'], video:['video/mp4','video/webm','video/quicktime'] };
const upload = multer({
  storage: multer.diskStorage({
    destination: (_r, f, cb) => cb(null, ['invoice','parcel','proof'].includes(f.fieldname) ? privateDir : uploads),
    filename: (_r, f, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${EXT[f.mimetype] || ''}`)
  }),
  limits: { fileSize: 30 * 1024 * 1024, files: 3 },
  fileFilter: (_r, f, cb) => cb(null, (ALLOWED[f.fieldname] || []).includes(f.mimetype))
});

const token = (u) => jwt.sign({ id:u.id, name:u.name, email:u.email, role:u.role }, JWT_SECRET, { expiresIn:'7d' });
function auth(req,res,next){ const t=(req.headers.authorization||'').replace('Bearer ',''); try{req.user=jwt.verify(t,JWT_SECRET);next();}catch{return res.status(401).json({message:'Login required'});} }
const role = (...r) => (req,res,next) => r.includes(req.user.role) ? next() : res.status(403).json({message:'Not allowed'});

app.get('/api/health', (_q,r) => r.json({ok:true}));

const strongPw = (p) => typeof p==='string' && p.length>=8 && /[A-Za-z]/.test(p) && /\d/.test(p);
const genOtp = () => String(crypto.randomInt(0,1000000)).padStart(6,'0');
const hashOtp = (key,code) => crypto.createHmac('sha256',JWT_SECRET).update(`${key}:${code}`).digest('hex');
const maskEmail = (e) => e.replace(/^(.).*(@.*)$/,'$1***$2');
const maskPhone = (p) => p.slice(0,2)+'******'+p.slice(-2);
async function sendSms(phone10, code){
  const r=await fetch('https://control.msg91.com/api/v5/flow',{method:'POST',headers:{authkey:process.env.MSG91_AUTH_KEY,'Content-Type':'application/json',accept:'application/json'},
    body:JSON.stringify({template_id:process.env.MSG91_FLOW_ID,short_url:'0',recipients:[{mobiles:'91'+phone10,[process.env.MSG91_OTP_VAR||'OTP']:code}]})});
  if(!r.ok) throw Error('SMS provider error '+r.status);
}
async function deliverOtp(channel,email,phone,code){
  try{
    if(channel==='phone'&&SMS_ON) await sendSms(phone,code);
    else if(channel==='email'&&SMTP_ON) await sendMail(email,'Your ReWear verification code',`<p>Your ReWear verification code is</p><p style="font-size:26px;letter-spacing:4px"><b>${code}</b></p><p>It expires in 10 minutes. If you didn't request it, ignore this email.</p>`);
    else if(!IS_PROD) console.log(`\n[DEV OTP] ${channel==='phone'?phone:email}  ->  ${code}\n`);
    else return false;
    return true;
  }catch(e){ console.error('OTP delivery failed:',e.message); return false; }
}
const safeUser = (x) => ({id:x.id,name:x.name,email:x.email,role:x.role});

// Step 1: nothing is created in `users` yet. The details wait in `signups` until the OTP is confirmed.
app.post('/api/auth/register', async(req,res)=>{try{
  let {name,email,password,role:r,phone,channel}=req.body;
  name=String(name||'').trim(); email=String(email||'').toLowerCase().trim(); phone=String(phone||'').trim(); channel=channel==='phone'?'phone':'email';
  if(name.length<2||name.length>100||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||!['buyer','seller'].includes(r)) return res.status(400).json({message:'Enter a valid name, email and account type'});
  if(!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({message:'Enter a valid 10-digit Indian mobile number'});
  if(!strongPw(password)) return res.status(400).json({message:'Password must be 8+ characters with letters and numbers'});
  if(channel==='phone'&&!OTP_PHONE) return res.status(400).json({message:'Mobile OTP is not available yet. Please verify by email.'});
  if(channel==='email'&&!OTP_EMAIL) return res.status(503).json({message:'Email verification is not set up on this server yet. Please contact support.'});
  const [x]=await pool.query(`SELECT id,email_verified FROM ${DB}.users WHERE email=?`,[email]);
  if(x.length&&x[0].email_verified) return res.status(409).json({message:'Email already registered'});
  if(x.length) await pool.query(`DELETE FROM ${DB}.users WHERE id=? AND email_verified=0`,[x[0].id]); // stale account from the old flow
  const [ph]=await pool.query(`SELECT id FROM ${DB}.users WHERE phone=? AND email_verified=1 LIMIT 1`,[phone]);
  if(ph.length) return res.status(409).json({message:'This mobile number is already registered'});
  const [old]=await pool.query(`SELECT TIMESTAMPDIFF(SECOND,last_sent_at,NOW()) age FROM ${DB}.signups WHERE email=?`,[email]);
  if(old.length&&old[0].age<60) return res.status(429).json({message:`Please wait ${60-old[0].age}s before requesting another code.`});
  const h=await bcrypt.hash(password,12), code=genOtp();
  await pool.query(`INSERT INTO ${DB}.signups(email,name,phone,password_hash,role,channel,code_hash,expires_at,attempts,resends,last_sent_at) VALUES(?,?,?,?,?,?,?,DATE_ADD(NOW(),INTERVAL 10 MINUTE),0,0,NOW())
    ON DUPLICATE KEY UPDATE name=VALUES(name),phone=VALUES(phone),password_hash=VALUES(password_hash),role=VALUES(role),channel=VALUES(channel),code_hash=VALUES(code_hash),expires_at=VALUES(expires_at),attempts=0,resends=0,last_sent_at=NOW()`,
    [email,name,phone,h,r,channel,hashOtp(email,code)]);
  if(!(await deliverOtp(channel,email,phone,code))){ await pool.query(`DELETE FROM ${DB}.signups WHERE email=?`,[email]); return res.status(503).json({message:'We could not send the code. Please check your details and try again.'}); }
  const to=channel==='phone'?maskPhone(phone):maskEmail(email);
  res.status(201).json({verify_required:true,email,channel,sent_to:to,message:`We sent a 6-digit code to ${to}. Your account is created after you enter it.`});
}catch(e){console.error(e);res.status(500).json({message:'Registration failed'});}});

// Step 2: correct code -> the account is created now and the user is logged in.
app.post('/api/auth/verify-otp', async(req,res)=>{try{
  const email=String(req.body.email||'').toLowerCase().trim(), otp=String(req.body.otp||'').trim();
  if(!/^\d{6}$/.test(otp)) return res.status(400).json({message:'Enter the 6-digit code'});
  const [q]=await pool.query(`SELECT *,(expires_at < NOW()) AS expired FROM ${DB}.signups WHERE email=?`,[email]);
  if(!q.length) return res.status(400).json({message:'No pending signup for this email. Please register again.'});
  const sg=q[0];
  if(sg.expired) return res.status(400).json({message:'This code has expired. Tap "Resend code".'});
  if(sg.attempts>=5) return res.status(429).json({message:'Too many wrong attempts. Tap "Resend code" for a new one.'});
  const a=Buffer.from(hashOtp(email,otp)), b=Buffer.from(sg.code_hash);
  if(a.length!==b.length||!crypto.timingSafeEqual(a,b)){ await pool.query(`UPDATE ${DB}.signups SET attempts=attempts+1 WHERE id=?`,[sg.id]); return res.status(400).json({message:`Incorrect code. ${Math.max(0,4-sg.attempts)} tries left.`}); }
  let uid; try{
    const [z]=await pool.query(`INSERT INTO ${DB}.users(name,email,password_hash,role,phone,email_verified,phone_verified) VALUES(?,?,?,?,?,1,?)`,[sg.name,sg.email,sg.password_hash,sg.role,sg.phone,sg.channel==='phone'?1:0]); uid=z.insertId;
  }catch(e){ if(e.code==='ER_DUP_ENTRY') return res.status(409).json({message:'This email is already registered. Please log in.'}); throw e; }
  await pool.query(`DELETE FROM ${DB}.signups WHERE id=?`,[sg.id]);
  const u={id:uid,name:sg.name,email:sg.email,role:sg.role}; res.status(201).json({token:token(u),user:u});
}catch(e){console.error(e);res.status(500).json({message:'Verification failed'});}});

app.post('/api/auth/resend-otp', async(req,res)=>{try{
  const email=String(req.body.email||'').toLowerCase().trim();
  const [q]=await pool.query(`SELECT *,TIMESTAMPDIFF(SECOND,last_sent_at,NOW()) age FROM ${DB}.signups WHERE email=?`,[email]);
  if(!q.length) return res.status(400).json({message:'Your signup has expired. Please register again.'});
  const sg=q[0];
  if(sg.age<60) return res.status(429).json({message:`Please wait ${60-sg.age}s before requesting another code.`});
  if(sg.resends>=5) return res.status(429).json({message:'Too many codes requested. Please register again later.'});
  const code=genOtp();
  await pool.query(`UPDATE ${DB}.signups SET code_hash=?,expires_at=DATE_ADD(NOW(),INTERVAL 10 MINUTE),attempts=0,resends=resends+1,last_sent_at=NOW() WHERE id=?`,[hashOtp(email,code),sg.id]);
  if(!(await deliverOtp(sg.channel,sg.email,sg.phone,code))) return res.status(503).json({message:'We could not send the code. Please try again.'});
  res.json({message:`A new code was sent to ${sg.channel==='phone'?maskPhone(sg.phone):maskEmail(sg.email)}.`});
}catch(e){res.status(500).json({message:'Could not resend code'});}});

app.post('/api/auth/login', async(req,res)=>{try{
  const [x]=await pool.query(`SELECT id,name,email,password_hash,role,email_verified FROM ${DB}.users WHERE email=?`,[String(req.body.email||'').toLowerCase().trim()]);
  if(!x.length||!(await bcrypt.compare(String(req.body.password||''),x[0].password_hash))) return res.status(401).json({message:'Invalid email or password'});
  if(!x[0].email_verified) return res.status(403).json({message:'This account was never verified. Please register again to verify it.'});
  res.json({token:token(x[0]),user:safeUser(x[0])});
}catch(e){res.status(500).json({message:'Login failed'});}});

app.post('/api/auth/forgot', async(req,res)=>{try{
  const email=String(req.body.email||'').toLowerCase().trim(); const t=crypto.randomBytes(32).toString('hex');
  const [u]=await pool.query(`UPDATE ${DB}.users SET reset_token=?, reset_expires=DATE_ADD(NOW(), INTERVAL 1 HOUR) WHERE email=?`,[t,email]);
  if(u.affectedRows) sendMail(email,'Reset your ReWear password',`<p>Reset link (valid 1 hour): <a href="${APP_URL}/reset?token=${t}">Reset password</a></p>`).catch(()=>{});
  res.json({message:'If that email exists, a reset link has been sent.'});
}catch(e){res.status(500).json({message:'Request failed'});}});

app.post('/api/auth/reset', async(req,res)=>{try{
  const {token:t,password}=req.body; if(!strongPw(password)) return res.status(400).json({message:'Password must be 8+ characters with letters and numbers'});
  const h=await bcrypt.hash(password,12);
  const [u]=await pool.query(`UPDATE ${DB}.users SET password_hash=?, reset_token=NULL, reset_expires=NULL WHERE reset_token=? AND reset_expires>NOW()`,[h,String(t||'')]);
  if(!u.affectedRows) return res.status(400).json({message:'Reset link is invalid or expired'}); res.json({message:'Password updated. Please log in.'});
}catch(e){res.status(500).json({message:'Reset failed'});}});

app.get('/api/cart',auth,role('buyer'),async(req,res)=>{try{
  const [items]=await pool.query(`SELECT ci.product_id,ci.created_at,p.title,p.price,p.co2e_kg,p.image_url,p.size,p.category,p.status,u.name seller_name FROM ${DB}.cart_items ci JOIN ${DB}.products p ON p.id=ci.product_id JOIN ${DB}.users u ON u.id=p.seller_id WHERE ci.buyer_id=? ORDER BY ci.created_at DESC`,[req.user.id]);
  res.json(items);
}catch(e){res.status(500).json({message:'Unable to load cart'});}});

app.post('/api/cart/items',auth,role('buyer'),async(req,res)=>{try{
  const productId=Number(req.body.product_id); if(!Number.isInteger(productId)||productId<1)return res.status(400).json({message:'Invalid product'});
  const [p]=await pool.query(`SELECT id,seller_id,status,review_status FROM ${DB}.products WHERE id=?`,[productId]);
  if(!p.length)return res.status(404).json({message:'Product not found'});
  if(p[0].seller_id===req.user.id)return res.status(400).json({message:'You cannot buy your own listing.'});
  if(p[0].status!=='active'||p[0].review_status!=='approved')return res.status(409).json({message:'This item is no longer available.'});
  await pool.query(`INSERT IGNORE INTO ${DB}.cart_items(buyer_id,product_id) VALUES(?,?)`,[req.user.id,productId]);
  res.status(201).json({message:'Added to cart'});
}catch(e){res.status(500).json({message:'Unable to update cart'});}});

app.delete('/api/cart/items/:productId',auth,role('buyer'),async(req,res)=>{try{
  await pool.query(`DELETE FROM ${DB}.cart_items WHERE buyer_id=? AND product_id=?`,[req.user.id,Number(req.params.productId)]); res.json({message:'Removed'});
}catch(e){res.status(500).json({message:'Unable to update cart'});}});

app.delete('/api/cart',auth,role('buyer'),async(req,res)=>{try{await pool.query(`DELETE FROM ${DB}.cart_items WHERE buyer_id=?`,[req.user.id]);res.json({message:'Cart cleared'});}catch(e){res.status(500).json({message:'Unable to clear cart'});}});

// Public marketplace: ONLY admin-approved listings, and only fields buyers should see (no invoice, no seller's asking price).
app.get('/api/products', async(_q,res)=>{try{
  const [x]=await pool.query(`SELECT p.id,p.seller_id,p.title,p.brand,p.category,p.size,p.condition_text,p.price,p.original_price,p.times_worn,p.description,p.image_url,p.video_url,p.co2e_kg,p.status,p.created_at,u.name seller_name FROM ${DB}.products p JOIN ${DB}.users u ON u.id=p.seller_id WHERE p.review_status='approved' ORDER BY p.created_at DESC`); res.json(x);
}catch(e){res.status(500).json({message:'Unable to load products'});}});

// Seller submits a listing -> goes to admin review (pending). It is NOT visible in the marketplace yet.
app.post('/api/products',auth,role('seller'),upload.fields([{name:'image',maxCount:1},{name:'invoice',maxCount:1},{name:'video',maxCount:1}]),async(req,res)=>{
  const F=req.files||{}; const all=Object.values(F).flat();
  const fail=(msg)=>{all.forEach(f=>fs.unlink(f.path,()=>{}));return res.status(400).json({message:msg});};
  try{
    const {title,brand,category,size,condition_text,description}=req.body;
    const orig=Number(req.body.original_price), ask=Number(req.body.price), worn=Number(req.body.times_worn), co2=co2Avoided(category); // computed server-side, never trusted from the browser
    if(!String(title||'').trim()||!String(brand||'').trim()||!category||!String(size||'').trim()||!['Like New','Good','Fair'].includes(condition_text)) return fail('Fill all required fields.');
    if(!(orig>0)||!(ask>0)) return fail('Enter the original price and your expected price.');
    if(ask>orig) return fail('Expected price cannot be higher than the original price.');
    if(!Number.isInteger(worn)||worn<0) return fail('Enter how many times the item has been worn (0 or more).');
    if(worn>MAX_WEARS) return fail(`Items worn more than ${MAX_WEARS} times cannot be listed on ReWear.`);
    const [pk]=await pool.query(`SELECT pickup_address,pickup_pincode,pickup_phone FROM ${DB}.users WHERE id=?`,[req.user.id]);
    if(!pk[0]?.pickup_address||!pk[0]?.pickup_pincode||!pk[0]?.pickup_phone) return fail('Add your pickup address first (top of your dashboard) so a courier can collect the item.');
    if(!F.image||!F.invoice||!F.video) return fail('Upload a photo, the purchase invoice (PDF/JPG/PNG) and a short video (MP4/WebM/MOV).');
    if(F.image[0].size>5*1024*1024||F.invoice[0].size>5*1024*1024) return fail('Photo and invoice must each be under 5 MB. Video must be under 30 MB.');
    const [z]=await pool.query(`INSERT INTO ${DB}.products(seller_id,title,brand,category,size,condition_text,price,seller_price,original_price,times_worn,description,image_url,invoice_url,video_url,co2e_kg,status,review_status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active','pending')`,
      [req.user.id,title.trim(),brand.trim(),category,size.trim(),condition_text,ask,ask,orig,worn,description||'','/uploads/'+F.image[0].filename,F.invoice[0].filename,'/uploads/'+F.video[0].filename,co2]);
    res.status(201).json({id:z.insertId,review_status:'pending',message:'Submitted for admin review. It will appear on the marketplace once approved.'});
  }catch(e){console.error(e);return fail('Unable to submit listing.');}
});

app.get('/api/seller/products',auth,role('seller'),async(req,res)=>{try{
  const [x]=await pool.query(`SELECT id,title,brand,category,size,condition_text,price,seller_price,original_price,times_worn,image_url,video_url,co2e_kg,status,review_status,admin_note,created_at FROM ${DB}.products WHERE seller_id=? ORDER BY created_at DESC`,[req.user.id]); res.json(x);
}catch(e){res.status(500).json({message:'Unable to load listings'});}});

app.get('/api/seller/stats',auth,role('seller'),async(req,res)=>{try{
  const [[stats]] = await pool.query(`SELECT
    SUM(CASE WHEN status='active' AND review_status='approved' THEN 1 ELSE 0 END) active_listings,
    SUM(CASE WHEN review_status='pending' THEN 1 ELSE 0 END) pending_review,
    SUM(CASE WHEN status='sold' THEN 1 ELSE 0 END) sold_items,
    COALESCE(SUM(CASE WHEN review_status='approved' THEN co2e_kg ELSE 0 END),0) potential_co2e,
    COALESCE(SUM(CASE WHEN status='sold' THEN co2e_kg ELSE 0 END),0) sold_co2e
    FROM ${DB}.products WHERE seller_id=?`,[req.user.id]);
  const [[sales]] = await pool.query(`SELECT COALESCE(SUM(oi.price*oi.quantity),0) revenue FROM ${DB}.order_items oi JOIN ${DB}.products p ON p.id=oi.product_id WHERE p.seller_id=?`,[req.user.id]);
  res.json({...stats,sales_revenue:sales.revenue});
}catch(e){res.status(500).json({message:'Unable to load stats'});}});

// ---- Admin review queue ----
app.get('/api/admin/products',auth,role('admin'),async(req,res)=>{try{
  const st=['pending','approved','rejected'].includes(req.query.status)?req.query.status:'pending';
  const [x]=await pool.query(`SELECT p.*,u.name seller_name,u.email seller_email FROM ${DB}.products p JOIN ${DB}.users u ON u.id=p.seller_id WHERE p.review_status=? ORDER BY p.created_at ASC`,[st]); res.json(x);
}catch(e){res.status(500).json({message:'Unable to load review queue'});}});

app.post('/api/admin/products/:id/review',auth,role('admin'),async(req,res)=>{try{
  const {decision,note,condition_text}=req.body; const [x]=await pool.query(`SELECT * FROM ${DB}.products WHERE id=?`,[req.params.id]);
  if(!x.length) return res.status(404).json({message:'Listing not found'}); const p=x[0];
  if(p.review_status!=='pending') return res.status(409).json({message:'This listing was already reviewed.'});
  if(decision==='reject'){
    if(!String(note||'').trim()) return res.status(400).json({message:'Write a short reason so the seller knows why.'});
    await pool.query(`UPDATE ${DB}.products SET review_status='rejected', admin_note=?, reviewed_at=NOW() WHERE id=? AND review_status='pending'`,[String(note).trim().slice(0,500),p.id]);
    return res.json({message:'Listing rejected'});
  }
  if(decision!=='approve') return res.status(400).json({message:'Invalid decision'});
  if(Number(p.times_worn)>MAX_WEARS) return res.status(400).json({message:`Worn more than ${MAX_WEARS} times — this item cannot be approved.`});
  const price=Number(req.body.price); if(!(price>0)) return res.status(400).json({message:'Set the final selling price.'});
  if(price>Number(p.original_price)) return res.status(400).json({message:'Selling price cannot be higher than the original price.'});
  const cond=['Like New','Good','Fair'].includes(condition_text)?condition_text:p.condition_text;
  await pool.query(`UPDATE ${DB}.products SET review_status='approved', price=?, condition_text=?, admin_note=?, reviewed_at=NOW() WHERE id=? AND review_status='pending'`,[price,cond,String(note||'').trim().slice(0,500)||null,p.id]);
  res.json({message:'Approved and now live on the marketplace'});
}catch(e){res.status(500).json({message:'Review failed'});}});

// Invoices are private: only admin or the seller who uploaded them.
app.get('/api/products/:id/invoice',auth,async(req,res)=>{try{
  const [x]=await pool.query(`SELECT seller_id,invoice_url FROM ${DB}.products WHERE id=?`,[req.params.id]);
  if(!x.length||!x[0].invoice_url) return res.status(404).json({message:'No invoice'});
  if(req.user.role!=='admin'&&x[0].seller_id!==req.user.id) return res.status(403).json({message:'Not allowed'});
  res.sendFile(path.join(privateDir,path.basename(x[0].invoice_url)));
}catch(e){res.status(500).json({message:'Unable to load invoice'});}});

app.delete('/api/products/:id',auth,role('seller','admin'),async(req,res)=>{try{
  const [x]=await pool.query(`SELECT * FROM ${DB}.products WHERE id=?`,[req.params.id]);
  if(!x.length)return res.status(404).json({message:'Not found'});
  if(req.user.role==='seller'&&x[0].seller_id!==req.user.id)return res.status(403).json({message:'Not your listing'});
  if(x[0].status==='sold')return res.status(400).json({message:'Sold listings cannot be deleted.'});
  await pool.query(`DELETE FROM ${DB}.products WHERE id=?`,[req.params.id]); res.json({message:'Deleted'});
}catch(e){res.status(500).json({message:e.message});}});

const FLOW=['Placed','Confirmed','Shipped','Delivered'];
const event=(c,id,status,note)=>c.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[id,status,note||null]);
const rzpAuth=()=>'Basic '+Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
async function createRzpOrder(totalRupees, receipt){
  const r=await fetch(`${RZP_API}/orders`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:rzpAuth()},body:JSON.stringify({amount:Math.round(totalRupees*100),currency:'INR',receipt})});
  const d=await r.json().catch(()=>({})); if(!r.ok||!d.id) throw Error('Payment gateway unavailable. Please try again or choose Cash on Delivery.'); return d;
}
const notify=(db,userId,orderId,msg)=>userId?db.query(`INSERT INTO ${DB}.notifications(user_id,order_id,message) VALUES(?,?,?)`,[userId,orderId||null,String(msg).slice(0,250)]):Promise.resolve();
const hmac=(secret,data)=>crypto.createHmac('sha256',secret).update(data).digest('hex');
const sameSig=(a,b)=>{const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&crypto.timingSafeEqual(x,y);};

app.get('/api/config',(_q,r)=>r.json({razorpay_key:RZP_ON?process.env.RAZORPAY_KEY_ID:null,methods:['COD',...(RZP_ON?['ONLINE']:[])],cod_max:COD_MAX,otp_email:OTP_EMAIL,otp_phone:OTP_PHONE,couriers:COURIERS,payment_window_min:PAY_WINDOW_MIN}));

// Place order(s). Items are split per seller (each seller ships their own parcel), all sharing one payment group.
app.post('/api/orders',auth,role('buyer'),async(req,res)=>{const c=await pool.getConnection();try{
  const {name,phone,address,pincode,method}=req.body;
  if(!['COD','ONLINE'].includes(method)||(method==='ONLINE'&&!RZP_ON)) throw Error('Choose a valid payment method.');
  if(String(name||'').trim().length<2||!/^[6-9]\d{9}$/.test(String(phone||''))||String(address||'').trim().length<10||!/^\d{6}$/.test(String(pincode||''))) throw Error('Enter a valid name, 10-digit mobile, full address and 6-digit pincode.');
  await c.beginTransaction();
  const [items]=await c.query(`SELECT ci.product_id,p.title,p.price,p.co2e_kg,p.status,p.review_status,p.seller_id FROM ${DB}.cart_items ci JOIN ${DB}.products p ON p.id=ci.product_id WHERE ci.buyer_id=? FOR UPDATE`,[req.user.id]);
  if(!items.length)throw Error('Your cart is empty.');
  if(items.some(p=>p.seller_id===req.user.id))throw Error('You cannot purchase your own listing.');
  if(items.some(p=>p.status!=='active'||p.review_status!=='approved'))throw Error('One or more items in your cart are no longer available. Please review your cart.');
  const total=items.reduce((a,p)=>a+Number(p.price),0); const co2=items.reduce((a,p)=>a+Number(p.co2e_kg),0);
  if(method==='COD'&&total>COD_MAX) throw Error(`Cash on Delivery is available up to ₹${COD_MAX}. Please pay online for this order.`);
  const group=crypto.randomUUID(); const st=method==='COD'?'Confirmed':'Awaiting Payment'; const orderIds=[];
  const bySeller=new Map(); items.forEach(p=>{if(!bySeller.has(p.seller_id))bySeller.set(p.seller_id,[]);bySeller.get(p.seller_id).push(p);});
  for(const [sellerId,list] of bySeller){
    const t=list.reduce((a,p)=>a+Number(p.price),0), k=list.reduce((a,p)=>a+Number(p.co2e_kg),0);
    const [o]=await c.query(`INSERT INTO ${DB}.orders(buyer_id,seller_id,payment_group,total_amount,co2e_saved,status,payment_method,payment_status,ship_name,ship_phone,ship_address,ship_pincode) VALUES(?,?,?,?,?,?,?,'Pending',?,?,?,?)`,[req.user.id,sellerId,group,t,k,st,method,name.trim(),phone,address.trim(),pincode]);
    orderIds.push(o.insertId);
    for(const p of list){await c.query(`INSERT INTO ${DB}.order_items(order_id,product_id,quantity,price) VALUES(?,?,1,?)`,[o.insertId,p.product_id,Number(p.price)]);const [u]=await c.query(`UPDATE ${DB}.products SET status='sold', sold_at=CURRENT_TIMESTAMP WHERE id=? AND status='active'`,[p.product_id]);if(u.affectedRows!==1)throw Error('A product became unavailable during checkout. Please try again.');}
    await event(c,o.insertId,'Placed','Order placed'); if(method==='COD'){ await event(c,o.insertId,'Confirmed','Cash on delivery selected'); await notify(c,sellerId,o.insertId,`New order #${o.insertId}: ${list.map(p=>p.title).join(', ')}. Pack it and hand it to a courier.`); }
  }
  await c.query(`DELETE FROM ${DB}.cart_items WHERE buyer_id=?`,[req.user.id]);
  let rzp=null;
  if(method==='ONLINE'){
    const d=await createRzpOrder(total,group);
    await c.query(`UPDATE ${DB}.orders SET payment_ref=? WHERE payment_group=?`,[d.id,group]); rzp={razorpay_order_id:d.id,amount:d.amount};
  }
  await c.commit(); res.status(201).json({order_ids:orderIds,total,co2e_saved:co2,...rzp});
}catch(e){await c.rollback();res.status(400).json({message:e.message});}finally{c.release();}});

async function markGroupPaid(razorpayOrderId, paymentId){
  const [rows]=await pool.query(`SELECT id,status,seller_id FROM ${DB}.orders WHERE payment_ref=? AND payment_method='ONLINE' AND payment_status IN ('Pending','Failed')`,[razorpayOrderId]);
  for(const o of rows){
    if(o.status==='Cancelled'){ // paid after we already cancelled -> needs a refund
      await pool.query(`UPDATE ${DB}.orders SET payment_status='Refund Due', payment_id=? WHERE id=?`,[paymentId,o.id]);
      await pool.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[o.id,'Cancelled','Payment arrived after cancellation - refund due']);
    } else {
      await pool.query(`UPDATE ${DB}.orders SET payment_status='Paid', status='Confirmed', payment_id=? WHERE id=?`,[paymentId,o.id]);
      await pool.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[o.id,'Confirmed','Payment received']);
      await notify(pool,o.seller_id,o.id,`Order #${o.id} is paid. Pack it and hand it to a courier.`);
    }
  }
  return rows.length;
}

// Browser callback after Razorpay checkout. Signature is verified on the server - "paid" is never trusted from the browser.
app.post('/api/payments/verify',auth,role('buyer'),async(req,res)=>{try{
  const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body;
  const [o]=await pool.query(`SELECT id FROM ${DB}.orders WHERE payment_ref=? AND buyer_id=? AND payment_method='ONLINE' LIMIT 1`,[String(razorpay_order_id||''),req.user.id]);
  if(!o.length) return res.status(404).json({message:'Order not found'});
  if(!sameSig(hmac(process.env.RAZORPAY_KEY_SECRET||'',`${razorpay_order_id}|${razorpay_payment_id}`),razorpay_signature)){
    await pool.query(`UPDATE ${DB}.orders SET payment_status='Failed' WHERE payment_ref=? AND payment_status='Pending'`,[razorpay_order_id]);
    return res.status(400).json({message:'Payment verification failed'});
  }
  await markGroupPaid(razorpay_order_id,razorpay_payment_id); res.json({message:'Payment successful'});
}catch(e){console.error(e);res.status(500).json({message:'Verification error'});}});

// Razorpay -> server webhook: confirms payments even if the buyer closes the tab. Set the same secret in the Razorpay dashboard.
app.post('/api/payments/webhook',async(req,res)=>{try{
  const secret=process.env.RAZORPAY_WEBHOOK_SECRET; if(!secret||!req.rawBody) return res.status(503).end();
  if(!sameSig(hmac(secret,req.rawBody),req.headers['x-razorpay-signature'])) return res.status(400).end();
  const ev=req.body?.event; const pay=req.body?.payload?.payment?.entity;
  if((ev==='payment.captured'||ev==='order.paid')&&pay?.order_id) await markGroupPaid(pay.order_id,pay.id);
  res.json({ok:true});
}catch(e){console.error(e);res.status(500).end();}});

// Retry payment for an order still awaiting payment (new Razorpay order for the whole group).
app.post('/api/orders/:id/pay',auth,role('buyer'),async(req,res)=>{try{
  if(!RZP_ON) return res.status(400).json({message:'Online payment is not enabled.'});
  const [o]=await pool.query(`SELECT * FROM ${DB}.orders WHERE id=? AND buyer_id=? AND payment_method='ONLINE' AND status='Awaiting Payment'`,[req.params.id,req.user.id]);
  if(!o.length) return res.status(400).json({message:'This order is not waiting for payment.'});
  const [[g]]=await pool.query(`SELECT SUM(total_amount) t FROM ${DB}.orders WHERE payment_group=? AND status='Awaiting Payment'`,[o[0].payment_group]);
  const d=await createRzpOrder(Number(g.t),o[0].payment_group);
  await pool.query(`UPDATE ${DB}.orders SET payment_ref=? WHERE payment_group=? AND status='Awaiting Payment'`,[d.id,o[0].payment_group]);
  res.json({razorpay_order_id:d.id,amount:d.amount});
}catch(e){res.status(400).json({message:e.message});}});

// Buyer cancels before it ships. Paid online orders are flagged "Refund Due" for the admin to refund.
app.post('/api/orders/:id/cancel',auth,role('buyer'),async(req,res)=>{const c=await pool.getConnection();try{
  await c.beginTransaction();
  const [o]=await c.query(`SELECT * FROM ${DB}.orders WHERE id=? AND buyer_id=? FOR UPDATE`,[req.params.id,req.user.id]);
  if(!o.length) throw Error('Order not found');
  if(!['Awaiting Payment','Placed','Confirmed'].includes(o[0].status)) throw Error('This order can no longer be cancelled.');
  const pay=o[0].payment_status==='Paid'?'Refund Due':'Cancelled';
  await c.query(`UPDATE ${DB}.orders SET status='Cancelled', payment_status=? WHERE id=?`,[pay,o[0].id]);
  await c.query(`UPDATE ${DB}.products SET status='active', sold_at=NULL WHERE id IN (SELECT product_id FROM ${DB}.order_items WHERE order_id=?)`,[o[0].id]);
  await event(c,o[0].id,'Cancelled','Cancelled by buyer'); await notify(c,o[0].seller_id,o[0].id,`Order #${o[0].id} was cancelled by the buyer.`); await c.commit(); res.json({message:'Order cancelled',payment_status:pay});
}catch(e){await c.rollback();res.status(400).json({message:e.message});}finally{c.release();}});

app.get('/api/orders',auth,role('buyer','admin'),async(req,res)=>{try{
  const base=`SELECT o.*,u.name buyer_name,s.name seller_name,(SELECT GROUP_CONCAT(p.title SEPARATOR ', ') FROM ${DB}.order_items oi JOIN ${DB}.products p ON p.id=oi.product_id WHERE oi.order_id=o.id) items FROM ${DB}.orders o JOIN ${DB}.users u ON u.id=o.buyer_id LEFT JOIN ${DB}.users s ON s.id=o.seller_id`;
  const [x]=req.user.role==='admin'?await pool.query(`${base} ORDER BY o.created_at DESC`):await pool.query(`${base} WHERE o.buyer_id=? ORDER BY o.created_at DESC`,[req.user.id]);
  if(x.length){const [ev]=await pool.query(`SELECT order_id,status,note,created_at FROM ${DB}.order_events WHERE order_id IN (?) ORDER BY id`,[x.map(o=>o.id)]); x.forEach(o=>o.events=ev.filter(e=>e.order_id===o.id));}
  x.forEach(o=>{o.has_ship_photo=!!o.ship_photo;o.has_proof=!!o.delivered_photo;delete o.ship_photo;delete o.delivered_photo;});
  res.json(x);
}catch(e){console.error(e);res.status(500).json({message:'Unable to load orders'});}});

// ---- Seller: pickup address (where the courier collects the parcel) ----
app.get('/api/seller/pickup',auth,role('seller'),async(req,res)=>{try{
  const [x]=await pool.query(`SELECT pickup_name,pickup_phone,pickup_address,pickup_pincode FROM ${DB}.users WHERE id=?`,[req.user.id]); res.json(x[0]||{});
}catch(e){res.status(500).json({message:'Unable to load pickup address'});}});
app.put('/api/seller/pickup',auth,role('seller'),async(req,res)=>{try{
  const {pickup_name,pickup_phone,pickup_address,pickup_pincode}=req.body;
  if(String(pickup_name||'').trim().length<2||!/^[6-9]\d{9}$/.test(String(pickup_phone||''))||String(pickup_address||'').trim().length<10||!/^\d{6}$/.test(String(pickup_pincode||''))) return res.status(400).json({message:'Enter name, 10-digit mobile, full address and 6-digit pincode.'});
  await pool.query(`UPDATE ${DB}.users SET pickup_name=?,pickup_phone=?,pickup_address=?,pickup_pincode=? WHERE id=?`,[pickup_name.trim(),pickup_phone,pickup_address.trim(),pickup_pincode,req.user.id]); res.json({message:'Pickup address saved'});
}catch(e){res.status(500).json({message:'Unable to save pickup address'});}});

// Seller: orders containing my items
app.get('/api/seller/orders',auth,role('seller'),async(req,res)=>{try{
  const [x]=await pool.query(`SELECT DISTINCT o.id,o.status,o.payment_method,o.payment_status,o.ship_name,o.ship_phone,o.ship_address,o.ship_pincode,o.courier,o.tracking_no,o.created_at,o.delivered_at,(o.ship_photo IS NOT NULL) has_ship_photo,(o.delivered_photo IS NOT NULL) has_proof,(SELECT GROUP_CONCAT(p2.title SEPARATOR ', ') FROM ${DB}.order_items oi2 JOIN ${DB}.products p2 ON p2.id=oi2.product_id WHERE oi2.order_id=o.id AND p2.seller_id=?) items FROM ${DB}.orders o JOIN ${DB}.order_items oi ON oi.order_id=o.id JOIN ${DB}.products p ON p.id=oi.product_id WHERE p.seller_id=? ORDER BY o.created_at DESC`,[req.user.id,req.user.id]); res.json(x);
}catch(e){res.status(500).json({message:'Unable to load orders'});}});

const ownsOrder=async(orderId,sellerId)=>{const [m]=await pool.query(`SELECT 1 FROM ${DB}.order_items oi JOIN ${DB}.products p ON p.id=oi.product_id WHERE oi.order_id=? AND p.seller_id=? LIMIT 1`,[orderId,sellerId]);return m.length>0;};
const uploadedImg=(f,label)=>{ if(!f) return `Upload ${label} (JPG, PNG or WebP).`; if(f.size>5*1024*1024) return 'The photo must be under 5 MB.'; return null; };

// Seller/admin: Placed -> Confirmed, or Cancelled. Shipping has its own form (courier + tracking + parcel photo); Delivered is confirmed by the buyer.
app.patch('/api/orders/:id/status',auth,role('seller','admin'),async(req,res)=>{try{
  const next=req.body.status; const [o]=await pool.query(`SELECT * FROM ${DB}.orders WHERE id=?`,[req.params.id]); if(!o.length) return res.status(404).json({message:'Not found'});
  if(req.user.role==='seller'&&!(await ownsOrder(o[0].id,req.user.id))) return res.status(403).json({message:'Not your order'});
  if(next==='Shipped') return res.status(400).json({message:'Use the "Mark as shipped" form: it needs the courier, tracking number and a parcel photo.'});
  if(next==='Delivered'&&req.user.role!=='admin') return res.status(400).json({message:'Only the buyer can confirm delivery.'});
  if(o[0].status==='Awaiting Payment') return res.status(400).json({message:'Waiting for online payment'});
  if(next!=='Cancelled'&&FLOW.indexOf(next)!==FLOW.indexOf(o[0].status)+1) return res.status(400).json({message:`Order must go ${o[0].status} → ${FLOW[FLOW.indexOf(o[0].status)+1]||'(final)'}`});
  if(next==='Cancelled'&&['Shipped','Delivered','Cancelled'].includes(o[0].status)) return res.status(400).json({message:'Order can no longer be cancelled'});
  let pay=o[0].payment_status; if(next==='Delivered'&&o[0].payment_method==='COD') pay='Paid'; if(next==='Cancelled') pay=o[0].payment_status==='Paid'?'Refund Due':'Cancelled';
  await pool.query(`UPDATE ${DB}.orders SET status=?, payment_status=?, delivered_at=IF(?='Delivered',NOW(),delivered_at) WHERE id=?`,[next,pay,next,o[0].id]);
  if(next==='Cancelled') await pool.query(`UPDATE ${DB}.products SET status='active', sold_at=NULL WHERE id IN (SELECT product_id FROM ${DB}.order_items WHERE order_id=?)`,[o[0].id]);
  await pool.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[o[0].id,next,`Updated by ${req.user.role}`]);
  if(next==='Confirmed') await notify(pool,o[0].buyer_id,o[0].id,`Order #${o[0].id} is confirmed. The seller will ship it soon.`);
  if(next==='Cancelled') await notify(pool,o[0].buyer_id,o[0].id,`Order #${o[0].id} was cancelled by the ${req.user.role}.`);
  res.json({message:'Updated',status:next,payment_status:pay});
}catch(e){console.error(e);res.status(500).json({message:'Update failed'});}});

// Seller hands the parcel to a courier -> marks it shipped with courier, tracking number and a PHOTO OF THE PARCEL. Buyer is notified and sees the photo.
app.post('/api/orders/:id/ship',auth,role('seller','admin'),upload.fields([{name:'parcel',maxCount:1}]),async(req,res)=>{
  const f=req.files?.parcel?.[0]; const fail=(code,msg)=>{ if(f) fs.unlink(f.path,()=>{}); return res.status(code).json({message:msg}); };
  try{
    const [o]=await pool.query(`SELECT * FROM ${DB}.orders WHERE id=?`,[req.params.id]); if(!o.length) return fail(404,'Not found');
    if(req.user.role==='seller'&&!(await ownsOrder(o[0].id,req.user.id))) return fail(403,'Not your order');
    if(o[0].status!=='Confirmed') return fail(400,o[0].status==='Placed'?'Confirm the order first.':`This order is ${o[0].status}, so it cannot be marked as shipped.`);
    const courier=String(req.body.courier||'').trim(), awb=String(req.body.tracking_no||'').trim();
    if(!COURIERS.includes(courier)) return fail(400,'Choose the courier partner.');
    if(!/^[A-Za-z0-9\-]{5,40}$/.test(awb)) return fail(400,'Enter the tracking / AWB number (5-40 letters or digits).');
    const bad=uploadedImg(f,'a photo of the packed parcel'); if(bad) return fail(400,bad);
    const [u]=await pool.query(`UPDATE ${DB}.orders SET status='Shipped',courier=?,tracking_no=?,ship_photo=?,shipped_at=NOW() WHERE id=? AND status='Confirmed'`,[courier,awb,f.filename,o[0].id]);
    if(!u.affectedRows) return fail(409,'This order was just updated. Refresh and try again.');
    await pool.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[o[0].id,'Shipped',`Handed to ${courier}, tracking ${awb}, parcel photo attached`]);
    await notify(pool,o[0].buyer_id,o[0].id,`Order #${o[0].id} has been shipped via ${courier} (tracking ${awb}). Check the parcel photo in your orders.`);
    res.json({message:'Marked as shipped. The buyer has been notified.'});
  }catch(e){console.error(e);return fail(500,'Could not mark as shipped');}
});

// Buyer confirms the parcel arrived, with a PHOTO OF THE RECEIVED PARCEL. Order becomes Delivered and the seller is notified.
app.post('/api/orders/:id/delivered',auth,role('buyer'),upload.fields([{name:'proof',maxCount:1}]),async(req,res)=>{
  const f=req.files?.proof?.[0]; const fail=(code,msg)=>{ if(f) fs.unlink(f.path,()=>{}); return res.status(code).json({message:msg}); };
  try{
    const [o]=await pool.query(`SELECT * FROM ${DB}.orders WHERE id=? AND buyer_id=?`,[req.params.id,req.user.id]); if(!o.length) return fail(404,'Order not found');
    if(o[0].status!=='Shipped') return fail(400,o[0].status==='Delivered'?'You already confirmed this delivery.':'You can confirm delivery only after the seller has shipped the order.');
    const bad=uploadedImg(f,'a photo of the parcel you received'); if(bad) return fail(400,bad);
    const [u]=await pool.query(`UPDATE ${DB}.orders SET status='Delivered',delivered_photo=?,delivered_at=NOW(),payment_status=IF(payment_method='COD','Paid',payment_status) WHERE id=? AND status='Shipped'`,[f.filename,o[0].id]);
    if(!u.affectedRows) return fail(409,'This order was just updated. Refresh and try again.');
    await pool.query(`INSERT INTO ${DB}.order_events(order_id,status,note) VALUES(?,?,?)`,[o[0].id,'Delivered','Buyer confirmed delivery with a photo']);
    await notify(pool,o[0].seller_id,o[0].id,`Order #${o[0].id} was delivered. The buyer confirmed receipt and sent a photo.`);
    res.json({message:'Thanks! Delivery confirmed and the seller has been notified.'});
  }catch(e){console.error(e);return fail(500,'Could not confirm delivery');}
});

// Private parcel photos: only the buyer, the seller of that order, or an admin can open them.
app.get('/api/orders/:id/photo/:kind',auth,async(req,res)=>{try{
  const col={parcel:'ship_photo',proof:'delivered_photo'}[req.params.kind]; if(!col) return res.status(404).json({message:'Not found'});
  const [o]=await pool.query(`SELECT buyer_id,${col} f FROM ${DB}.orders WHERE id=?`,[req.params.id]);
  if(!o.length||!o[0].f) return res.status(404).json({message:'No photo'});
  const allowed=req.user.role==='admin'||o[0].buyer_id===req.user.id||(req.user.role==='seller'&&await ownsOrder(req.params.id,req.user.id));
  if(!allowed) return res.status(403).json({message:'Not allowed'});
  res.sendFile(path.join(privateDir,path.basename(o[0].f)));
}catch(e){res.status(500).json({message:'Unable to load photo'});}});

// ---- In-app notifications ----
app.get('/api/notifications',auth,async(req,res)=>{try{
  const [x]=await pool.query(`SELECT id,order_id,message,is_read,created_at FROM ${DB}.notifications WHERE user_id=? ORDER BY id DESC LIMIT 20`,[req.user.id]);
  const [[u]]=await pool.query(`SELECT COUNT(*) n FROM ${DB}.notifications WHERE user_id=? AND is_read=0`,[req.user.id]); res.json({items:x,unread:u.n});
}catch(e){res.status(500).json({message:'Unable to load notifications'});}});
app.post('/api/notifications/read',auth,async(req,res)=>{try{await pool.query(`UPDATE ${DB}.notifications SET is_read=1 WHERE user_id=?`,[req.user.id]);res.json({ok:true});}catch(e){res.status(500).json({message:'Failed'});}});

// ---- Impact (CO2e) ----
app.get('/api/impact/methodology',(_q,r)=>r.json(methodology()));
app.get('/api/impact/summary',async(_q,res)=>{try{
  const [[x]]=await pool.query(`SELECT COALESCE(SUM(co2e_saved),0) total_kg, COUNT(*) orders FROM ${DB}.orders WHERE status<>'Cancelled' AND (payment_method='COD' OR payment_status IN ('Paid','Pending'))`);
  res.json({total_kg:Number(x.total_kg),orders:x.orders});
}catch(e){res.status(500).json({message:'Unable to load'});}});

// ---- Housekeeping: release items held by unpaid online orders ----
async function expireUnpaid(){
  const c=await pool.getConnection();
  try{
    await c.beginTransaction();
    const [o]=await c.query(`SELECT id FROM ${DB}.orders WHERE status='Awaiting Payment' AND created_at < (NOW() - INTERVAL ${PAY_WINDOW_MIN} MINUTE) FOR UPDATE`);
    for(const r of o){
      await c.query(`UPDATE ${DB}.orders SET status='Cancelled', payment_status='Cancelled' WHERE id=?`,[r.id]);
      await c.query(`UPDATE ${DB}.products SET status='active', sold_at=NULL WHERE id IN (SELECT product_id FROM ${DB}.order_items WHERE order_id=?)`,[r.id]);
      await event(c,r.id,'Cancelled','Payment not completed in time');
    }
    await c.query(`DELETE FROM ${DB}.signups WHERE created_at < (NOW() - INTERVAL 1 DAY)`);
    await c.commit();
  }catch(e){await c.rollback();console.error('housekeeping failed:',e.message);}finally{c.release();}
}

app.get('/api/admin/stats',auth,role('admin'),async(_q,res)=>{try{
  const [[u]] = await pool.query(`SELECT COUNT(*) n FROM ${DB}.users`); const [[p]]=await pool.query(`SELECT COUNT(*) n FROM ${DB}.products`); const [[o]]=await pool.query(`SELECT COUNT(*) n FROM ${DB}.orders`); const [[c]]=await pool.query(`SELECT COALESCE(SUM(co2e_saved),0) n FROM ${DB}.orders WHERE status<>'Cancelled'`); const [[s]]=await pool.query(`SELECT COALESCE(SUM(oi.price*oi.quantity),0) n FROM ${DB}.order_items oi`);
  const [[pr]]=await pool.query(`SELECT COUNT(*) n FROM ${DB}.products WHERE review_status='pending'`); res.json({users:u.n,products:p.n,orders:o.n,co2e:c.n,sales:s.n,pending:pr.n});
}catch(e){res.status(500).json({message:e.message});}});

const dist=path.join(__dirname,'..','dist');
if(fs.existsSync(dist)){ app.use(express.static(dist)); app.get(/^\/(?!api|uploads).*/,(_q,r)=>r.sendFile(path.join(dist,'index.html'))); }
app.use((e,_q,res,_n)=>res.status(400).json({message:e.message||'Request failed'}));
if(IS_PROD&&!SMTP_ON&&!SMS_ON) console.error('WARNING: no SMTP/SMS configured - nobody can register in production until you set SMTP_* (email OTP).');
init().then(()=>app.listen(PORT,()=>{console.log(`ReWear backend running at http://localhost:${PORT}`);setInterval(expireUnpaid,60*1000);})).catch(e=>{console.error('MySQL connection/setup failed:',e.message);process.exit(1);});
