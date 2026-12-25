import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import * as pty from 'node-pty';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const base = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const origin = process.env.APP_ORIGIN || `http://localhost:${port}`;
const secure = new URL(origin).protocol === 'https:';
const password = process.env.APP_PASSWORD;
if (!password || password.length < 16) throw new Error('APP_PASSWORD mesti sekurang-kurangnya 16 aksara.');
if (process.getuid?.() === 0) throw new Error('Jalankan sebagai pengguna biasa, bukan root.');
const root = await fs.realpath(process.env.WORKSPACE_ROOT || os.homedir());
const app = express();
app.disable('x-powered-by');
app.use((req,res,next) => {
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});
  if (req.headers.host !== new URL(origin).host) return res.status(403).json({error:'Host tidak dibenarkan.'});
  if (!['GET','HEAD'].includes(req.method) && req.headers.origin !== origin) return res.status(403).json({error:'Origin tidak dibenarkan.'});
  next();
});
app.use(express.json({limit:'2mb'}));
const sessions = new Map();
let attempts = [];
const cookieName = secure ? '__Host-ambiyat' : 'ambiyat';
const cookie = (id, age) => `${cookieName}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${secure?'; Secure':''}`;
function sessionFor(req) {
  const id = (req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  const session = sessions.get(id);
  if (!session || session.expires < Date.now()) { if (session) destroy(id); return null; }
  return {id,...session};
}
function destroy(id) { const s=sessions.get(id); s?.sockets.forEach(ws=>ws.close(1000,'Logged out')); sessions.delete(id); }
setInterval(()=>{ for(const [id,s] of sessions) if(s.expires<Date.now()) destroy(id); },60000).unref();
app.post('/api/login',(req,res)=>{
  attempts=attempts.filter(t=>t>Date.now()-60000);
  if(attempts.length>=10) return res.status(429).json({error:'Terlalu banyak percubaan. Tunggu satu minit.'});
  attempts.push(Date.now());
  const given=Buffer.from(typeof req.body.password==='string'?req.body.password:'');
  const expected=Buffer.from(password);
  if(given.length!==expected.length || !timingSafeEqual(given,expected)) return res.status(401).json({error:'Kata laluan salah.'});
  const previous=sessionFor(req); if(previous) destroy(previous.id);
  const id=randomBytes(32).toString('hex');
  sessions.set(id,{expires:Date.now()+8*3600000,sockets:new Set()});
  res.setHeader('Set-Cookie',cookie(id,8*3600)); res.json({ok:true});
});
app.use('/api',(req,res,next)=>{const s=sessionFor(req); if(!s)return res.status(401).json({error:'Sila login.'}); req.session=s; next();});
app.post('/api/logout',(req,res)=>{destroy(req.session.id);res.setHeader('Set-Cookie',cookie('',0));res.json({ok:true});});
app.get('/api/session',(req,res)=>res.json({user:os.userInfo().username,root,platform:os.platform()}));
// File panel boundaries are convenience boundaries, NOT shell isolation.
function inside(p) {return p===root || p.startsWith(root+path.sep);}
async function resolveFile(relative='.',create=false) {
  if(typeof relative!=='string' || relative.includes('\0') || path.isAbsolute(relative)) throw new Error('Laluan tidak sah.');
  const candidate=path.resolve(root,relative);
  if(!inside(candidate)) throw new Error('Laluan di luar folder kerja.');
  try { const real=await fs.realpath(candidate); if(!inside(real))throw new Error('Pautan di luar folder kerja.'); return real; }
  catch(e) { if(!create || e.code!=='ENOENT') throw e; const parent=await fs.realpath(path.dirname(candidate)); if(!inside(parent))throw new Error('Folder di luar ruang kerja.'); return path.join(parent,path.basename(candidate)); }
}
app.get('/api/files',async(req,res)=>{
  const dir=await resolveFile(req.query.path || '.');
  const entries=await fs.readdir(dir,{withFileTypes:true});
  res.json({entries:entries.map(e=>({name:e.name,directory:e.isDirectory(),symlink:e.isSymbolicLink()})).sort((a,b)=>Number(b.directory)-Number(a.directory)||a.name.localeCompare(b.name))});
});
app.get('/api/file',async(req,res)=>{
  const file=await resolveFile(req.query.path); const stat=await fs.stat(file);
  if(!stat.isFile() || stat.size>1024*1024) return res.status(400).json({error:'Editor menyokong fail teks sehingga 1 MB.'});
  const data=await fs.readFile(file); if(data.includes(0)) return res.status(400).json({error:'Fail binari tidak disokong.'});
  res.json({content:data.toString('utf8')});
});
app.put('/api/file',async(req,res)=>{
  if(typeof req.body.content!=='string' || Buffer.byteLength(req.body.content)>1024*1024) return res.status(400).json({error:'Teks maksimum 1 MB.'});
  const file=await resolveFile(req.body.path);
  const old=await fs.readFile(file,'utf8');
  if(old!==req.body.original) return res.status(409).json({error:'Fail sudah berubah pada server. Buka semula sebelum menyimpan.'});
  await fs.writeFile(file,req.body.content);res.json({ok:true});
});
app.post('/api/entry',async(req,res)=>{
  const file=await resolveFile(req.body.path,true);
  if(req.body.directory) await fs.mkdir(file); else await fs.writeFile(file,'',{flag:'wx',mode:0o600});
  res.json({ok:true});
});
app.use('/vendor/xterm',express.static(path.join(base,'node_modules/@xterm/xterm')));
app.use('/vendor/fit',express.static(path.join(base,'node_modules/@xterm/addon-fit')));
app.use(express.static(path.join(base,'public')));
app.use((err,req,res,next)=>{res.status(400).json({error:err.code==='ENOENT'?'Fail tidak ditemui.':err.code==='EACCES'?'Tiada kebenaran mengakses fail.':err.message});});
const server=createServer(app);
const wss=new WebSocketServer({noServer:true,maxPayload:65536});
server.on('upgrade',(req,socket,head)=>{
  const session=sessionFor(req);
  if(req.url!=='/terminal' || req.headers.origin!==origin || req.headers.host!==new URL(origin).host || !session || session.sockets.size>=4) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;
  }
  wss.handleUpgrade(req,socket,head,ws=>{session.sockets.add(ws);wss.emit('connection',ws,session);});
});
wss.on('connection',(ws,session)=>{
  // Do not expose app login password to child processes through the environment.
  const env={...process.env,TERM:'xterm-256color',COLORTERM:'truecolor'};
  delete env.APP_PASSWORD;
  let shell;
  try { shell=pty.spawn('/bin/bash',['-l'],{name:'xterm-256color',cols:80,rows:24,cwd:root,env}); }
  catch {ws.close(1011,'Cannot start Bash');return;}
  const output=shell.onData(data=>{if(ws.readyState===WebSocket.OPEN){ if(ws.bufferedAmount>4*1024*1024){ws.close(1013,'Output too fast');return;} ws.send(JSON.stringify({type:'output',data})); }});
  shell.onExit(()=>{if(ws.readyState===WebSocket.OPEN)ws.close(1000,'Shell exited');});
  ws.on('message',raw=>{try{
    const msg=JSON.parse(raw.toString());
    if(msg.type==='input' && typeof msg.data==='string') shell.write(msg.data);
    else if(msg.type==='resize' && Number.isInteger(msg.cols) && Number.isInteger(msg.rows)) shell.resize(Math.max(2,Math.min(500,msg.cols)),Math.max(2,Math.min(300,msg.rows)));
  }catch{ws.close(1003,'Invalid input');}});
  ws.on('close',()=>{output.dispose();shell.kill();sessions.get(session.id)?.sockets.delete(ws);});
});
server.listen(port,'127.0.0.1',()=>console.log(`Ambiyat Terminal: ${origin} | folder: ${root}`));
