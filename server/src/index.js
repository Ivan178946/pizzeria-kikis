import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import path from 'path';
import {fileURLToPath} from 'url';

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const db=new Database(path.join(__dirname,'../pizzeria.db'));
const JWT_SECRET=process.env.JWT_SECRET||'CHANGE_THIS_SECRET_IN_PRODUCTION';
const app=express(); app.use(cors()); app.use(express.json());

db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'cajero', active INTEGER NOT NULL DEFAULT 1, session_token TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,kind TEXT NOT NULL,price REAL NOT NULL,description TEXT DEFAULT '',active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS flavors(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS beverages(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE NOT NULL,price REAL NOT NULL,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT,order_no TEXT UNIQUE NOT NULL,user_id INTEGER,total REAL NOT NULL,cash REAL NOT NULL,qr REAL NOT NULL,change_amount REAL NOT NULL,items_json TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,closed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS shifts(id INTEGER PRIMARY KEY AUTOINCREMENT,shift_date TEXT UNIQUE NOT NULL,total REAL NOT NULL,cash_sales REAL NOT NULL,qr_sales REAL NOT NULL,cash_expected REAL NOT NULL,cash_counted REAL,notes TEXT DEFAULT '',staff_json TEXT NOT NULL,closed_by INTEGER,closed_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER,action TEXT,details TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);

const count=db.prepare('SELECT COUNT(*) c FROM users').get().c;
if(!count){db.prepare('INSERT INTO users(name,username,password_hash,role) VALUES(?,?,?,?)').run('Administrador','admin',bcrypt.hashSync('Admin123!',10),'admin');}
if(!db.prepare('SELECT COUNT(*) c FROM products').get().c){
 const p=db.prepare('INSERT INTO products(name,kind,price,description) VALUES(?,?,?,?)');
 p.run('Pizza Individual','individual',40,'1 sabor o 2 sabores'); p.run('Promo 2 Pizzas','double',70,'2 pizzas, 1 sabor por pizza'); p.run('Pizza + Gaseosa','combo',50,'1 pizza de 1 sabor + gaseosa');
}
if(!db.prepare('SELECT COUNT(*) c FROM flavors').get().c){for(const f of ['Pepperoni','Hawaiana','Margarita','Americana','Cuatro Quesos','Carnívora']) db.prepare('INSERT INTO flavors(name) VALUES(?)').run(f);}
if(!db.prepare('SELECT COUNT(*) c FROM beverages').get().c){for(const [n,p] of [['Coca-Cola 500 ml',10],['Fanta 500 ml',10],['Sprite 500 ml',10]]) db.prepare('INSERT INTO beverages(name,price) VALUES(?,?)').run(n,p);}

function auth(req,res,next){try{const h=req.headers.authorization||'';const t=h.replace('Bearer ','');const payload=jwt.verify(t,JWT_SECRET);const u=db.prepare('SELECT id,name,username,role,active,session_token FROM users WHERE id=?').get(payload.id);if(!u||!u.active||u.session_token!==payload.session_token) return res.status(401).json({error:'Sesión inválida o reemplazada por otro inicio de sesión'});req.user=u;next();}catch(e){res.status(401).json({error:'No autorizado'});}}
function admin(req,res,next){if(req.user.role!=='admin')return res.status(403).json({error:'Solo el administrador puede realizar esta acción'});next();}
function log(user,action,details){db.prepare('INSERT INTO audit(user_id,action,details) VALUES(?,?,?)').run(user,action,details||'');}

app.get('/api/health',(req,res)=>res.json({ok:true}));
app.post('/api/login',(req,res)=>{const {username,password}=req.body;const u=db.prepare('SELECT * FROM users WHERE username=?').get(username);if(!u||!u.active||!bcrypt.compareSync(password,u.password_hash))return res.status(401).json({error:'Usuario o contraseña incorrectos'});const tokenId=crypto.randomUUID();db.prepare('UPDATE users SET session_token=? WHERE id=?').run(tokenId,u.id);const token=jwt.sign({id:u.id,session_token:tokenId},JWT_SECRET,{expiresIn:'12h'});log(u.id,'LOGIN',`Inicio de sesión: ${u.username}`);res.json({token,user:{id:u.id,name:u.name,username:u.username,role:u.role}});});
app.post('/api/logout',auth,(req,res)=>{db.prepare('UPDATE users SET session_token=NULL WHERE id=?').run(req.user.id);log(req.user.id,'LOGOUT','Cierre de sesión');res.json({ok:true});});
app.get('/api/me',auth,(req,res)=>res.json({user:{id:req.user.id,name:req.user.name,username:req.user.username,role:req.user.role}}));
app.get('/api/menu',auth,(req,res)=>res.json({products:db.prepare('SELECT * FROM products WHERE active=1').all(),flavors:db.prepare('SELECT * FROM flavors WHERE active=1').all(),beverages:db.prepare('SELECT * FROM beverages WHERE active=1').all()}));
app.get('/api/admin/users',auth,admin,(req,res)=>res.json(db.prepare('SELECT id,name,username,role,active,session_token IS NOT NULL AS online FROM users ORDER BY id DESC').all()));
app.post('/api/admin/users',auth,admin,(req,res)=>{const {name,username,password,role='cajero'}=req.body;try{const r=db.prepare('INSERT INTO users(name,username,password_hash,role) VALUES(?,?,?,?)').run(name,username,bcrypt.hashSync(password,10),role);log(req.user.id,'CREATE_USER',username);res.json({id:r.lastInsertRowid});}catch(e){res.status(400).json({error:'El usuario ya existe o los datos son inválidos'});}});
app.patch('/api/admin/users/:id',auth,admin,(req,res)=>{const {active,name,password}=req.body;const u=db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);if(!u)return res.status(404).json({error:'Usuario no encontrado'});if(u.role==='admin'&&Number(req.params.id)!==req.user.id)return res.status(400).json({error:'No se puede modificar otro administrador'});db.prepare('UPDATE users SET name=COALESCE(?,name),active=COALESCE(?,active),password_hash=COALESCE(?,password_hash),session_token=CASE WHEN ?=0 THEN NULL ELSE session_token END WHERE id=?').run(name,active,password?bcrypt.hashSync(password,10):null,active??1,req.params.id);res.json({ok:true});});
app.get('/api/admin/products',auth,admin,(req,res)=>res.json(db.prepare('SELECT * FROM products ORDER BY id').all()));
app.patch('/api/admin/products/:id',auth,admin,(req,res)=>{const {name,price,description,active}=req.body;db.prepare('UPDATE products SET name=COALESCE(?,name),price=COALESCE(?,price),description=COALESCE(?,description),active=COALESCE(?,active) WHERE id=?').run(name,price,description,active,req.params.id);log(req.user.id,'UPDATE_PRODUCT',String(req.params.id));res.json({ok:true});});
app.post('/api/admin/flavors',auth,admin,(req,res)=>{try{const r=db.prepare('INSERT INTO flavors(name) VALUES(?)').run(req.body.name);res.json({id:r.lastInsertRowid});}catch(e){res.status(400).json({error:'Ese sabor ya existe'});}});
app.patch('/api/admin/flavors/:id',auth,admin,(req,res)=>{db.prepare('UPDATE flavors SET name=COALESCE(?,name),active=COALESCE(?,active) WHERE id=?').run(req.body.name,req.body.active,req.params.id);res.json({ok:true});});
app.post('/api/orders',auth,(req,res)=>{const {items,total,cash=0,qr=0}=req.body;const c=Number(cash),q=Number(qr),t=Number(total);if(Math.abs(c+q-t)>0.001)return res.status(400).json({error:'El efectivo + QR debe ser igual al total'});const change=Math.max(0,c-t);const no='P-'+Date.now().toString().slice(-8);const r=db.prepare('INSERT INTO orders(order_no,user_id,total,cash,qr,change_amount,items_json) VALUES(?,?,?,?,?,?,?)').run(no,req.user.id,t,c,q,change,JSON.stringify(items));log(req.user.id,'ORDER',`${no} Bs ${t}`);res.json({id:r.lastInsertRowid,orderNo:no,change});});
app.get('/api/orders/today',auth,(req,res)=>{res.json(db.prepare("SELECT o.*,u.name user_name FROM orders o JOIN users u ON u.id=o.user_id WHERE date(o.created_at,'localtime')=date('now','localtime') ORDER BY o.id DESC").all());});
app.get('/api/admin/shifts',auth,admin,(req,res)=>res.json(db.prepare('SELECT * FROM shifts ORDER BY shift_date DESC,id DESC').all()));
app.post('/api/admin/shifts/close',auth,admin,(req,res)=>{const {date,staff,cashCounted,notes}=req.body;const exists=db.prepare('SELECT id FROM shifts WHERE shift_date=?').get(date);if(exists)return res.status(400).json({error:'La jornada de esa fecha ya está cerrada'});const s=db.prepare("SELECT COALESCE(SUM(total),0) total,COALESCE(SUM(cash),0) cash,COALESCE(SUM(qr),0) qr FROM orders WHERE date(created_at,'localtime')=?").get(date);const initial=0;const r=db.prepare('INSERT INTO shifts(shift_date,total,cash_sales,qr_sales,cash_expected,cash_counted,notes,staff_json,closed_by,closed_at) VALUES(?,?,?,?,?,?,?,?,?,datetime(\'now\'))').run(date,s.total,s.cash,s.qr,s.cash+initial,cashCounted??null,notes||'',JSON.stringify(staff||[]),req.user.id);log(req.user.id,'CLOSE_SHIFT',`${date} Bs ${s.total}`);res.json({id:r.lastInsertRowid,...s,cashExpected:s.cash+initial});});
app.get('/api/admin/summary',auth,admin,(req,res)=>{const s=db.prepare("SELECT COUNT(*) orders,COALESCE(SUM(total),0) total,COALESCE(SUM(cash),0) cash,COALESCE(SUM(qr),0) qr FROM orders WHERE date(created_at,'localtime')=date('now','localtime')").get();const users=db.prepare('SELECT COUNT(*) c FROM users WHERE active=1').get().c;res.json({...s,users});});
app.use((err,req,res,next)=>res.status(500).json({error:err.message}));
app.listen(process.env.PORT||3001,()=>console.log('Pizzeria POS API on http://localhost:3001'));
