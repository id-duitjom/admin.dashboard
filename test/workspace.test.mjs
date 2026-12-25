import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {WebSocket} from 'ws';

test('authenticated real shell, file operations, boundaries and logout',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ambiyat-test-'));
 const origin='http://localhost:3198';
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,APP_PASSWORD:'test-password-only-12345',APP_ORIGIN:origin,PORT:'3198',WORKSPACE_ROOT:root},stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',d=>stderr+=d);
 try {
  await Promise.race([once(child.stdout,'data'),new Promise((_,reject)=>setTimeout(()=>reject(Error(stderr||'Startup timeout')),8000).unref())]);
  let cookie='';
  async function request(url,method='GET',body,customOrigin=origin){return fetch(origin+url,{method,headers:{Cookie:cookie,Origin:customOrigin,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});}
  assert.equal((await request('/api/files')).status,401);
  assert.equal((await request('/api/login','POST',{password:'test-password-only-12345'},'https://evil.invalid')).status,403);
  assert.equal((await request('/api/login','POST',{password:'wrong'})).status,401);
  const login=await request('/api/login','POST',{password:'test-password-only-12345'});
  assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('/api/entry','POST',{path:'hello.txt'})).status,200);
  assert.equal((await request('/api/file','PUT',{path:'hello.txt',original:'',content:'hello real file'})).status,200);
  assert.equal(await fs.readFile(path.join(root,'hello.txt'),'utf8'),'hello real file');
  assert.equal((await request('/api/file','PUT',{path:'hello.txt',original:'',content:'overwrite'})).status,409);
  assert.equal((await request('/api/file?path=../outside')).status,400);
  await fs.symlink('/etc/passwd',path.join(root,'outside-link'));
  assert.equal((await request('/api/file?path=outside-link')).status,400);
  assert.equal((await request('/api/entry','POST',{path:'hello.txt'})).status,400);
  const denied=new WebSocket(origin.replace('http','ws')+'/terminal',{headers:{Origin:'https://evil.invalid',Cookie:cookie}});
  await new Promise((resolve,reject)=>{denied.on('unexpected-response',(_,res)=>{try{assert.equal(res.statusCode,403);resolve();}catch(e){reject(e);}denied.terminate();});denied.on('error',()=>{});});
  const ws=new WebSocket(origin.replace('http','ws')+'/terminal',{headers:{Origin:origin,Cookie:cookie}});
  await once(ws,'open');
  const completed=new Promise((resolve,reject)=>{
   let output='';const timer=setTimeout(()=>reject(Error('PTY output timeout: '+output)),8000);
   ws.on('message',data=>{output+=JSON.parse(data).data||'';if(output.includes('\r\nREAL_PTY_42\r\n')){clearTimeout(timer);resolve();}});
  });
  ws.send(JSON.stringify({type:'resize',cols:60,rows:20}));
  ws.send(JSON.stringify({type:'input',data:"printf '\\nREAL_PTY_%s\\n' 42; printf shell-file > shell.txt\r"}));
  await completed;
  // Verify shell and web file explorer use the same actual directory.
  for(let i=0;i<20;i++){try{await fs.access(path.join(root,'shell.txt'));break;}catch{await new Promise(r=>setTimeout(r,30));}}
  const file=await (await request('/api/file?path=shell.txt')).json();assert.equal(file.content,'shell-file');
  const closed=once(ws,'close');
  assert.equal((await request('/api/logout','POST',{})).status,200);await closed;
  assert.equal((await request('/api/files')).status,401);
 } finally {child.kill();await fs.rm(root,{recursive:true,force:true});}
});
