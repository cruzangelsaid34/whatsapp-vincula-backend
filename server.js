const express=require('express'),cors=require('cors'),path=require('path'),fs=require('fs');
const {default:makeWASocket,useMultiFileAuthState,fetchLatestBaileysVersion}=require('@whiskeysockets/baileys');
const {HttpsProxyAgent}=require('https-proxy-agent');
const QRCode=require('qrcode');
const proxyAgent=process.env.https_proxy?new HttpsProxyAgent(process.env.https_proxy):undefined;
const app=express();app.use(cors());app.use(express.json());
const sessions=new Map();
let cachedVersion=null;
async function getVersion(){if(!cachedVersion){const v=await fetchLatestBaileysVersion();cachedVersion=v.version;}return cachedVersion;}
function normalize(p){p=String(p||'').replace(/\D/g,'');if(p.length===10)p='521'+p;else if(p.startsWith('52')&&p.length===12)p='521'+p.slice(2);return p;}
app.get('/health',(r,s)=>s.json({ok:true,name:'VinculaYa'}));
app.post('/qr',async(req,res)=>{
  const id=Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const dir=path.join(__dirname,'sessions',id);fs.mkdirSync(dir,{recursive:true});
  const {state,saveCreds}=await useMultiFileAuthState(dir);
  const version=await getVersion();
  const sock=makeWASocket({version,auth:state,printQRInTerminal:false,agent:proxyAgent,fetchAgent:proxyAgent,browser:['VinculaYa','Chrome','1.0']});
  sock.ev.on('creds.update',saveCreds);
  let qrData=null,linked=false;
  sock.ev.on('connection.update',async u=>{
    if(u.qr){qrData=await QRCode.toDataURL(u.qr);}
    if(u.connection==='open'){linked=true;console.log('LINKED QR',id);}
  });
  sessions.set(id,{sock,qr:()=>qrData,linked:()=>linked,dir});
  setTimeout(()=>{try{sock.end();sessions.delete(id);fs.rmSync(dir,{recursive:true,force:true});}catch(e){}},180000);
  for(let i=0;i<40&&!qrData;i++)await new Promise(r=>setTimeout(r,250));
  if(!qrData)return res.status(500).json({ok:false,error:'No se pudo generar QR'});
  res.json({ok:true,id,qr:qrData});
});
app.post('/pairing',async(req,res)=>{
  let phone=normalize(req.body.phone);
  if(!phone||phone.length<10)return res.status(400).json({ok:false,error:'Número inválido'});
  const id=phone+'_'+Date.now();
  const dir=path.join(__dirname,'sessions',id);fs.mkdirSync(dir,{recursive:true});
  const {state,saveCreds}=await useMultiFileAuthState(dir);
  const version=await getVersion();
  const sock=makeWASocket({version,auth:state,printQRInTerminal:false,agent:proxyAgent,fetchAgent:proxyAgent,browser:['VinculaYa','Chrome','1.0']});
  sock.ev.on('creds.update',saveCreds);
  let code=null,linked=false;
  sock.ev.on('connection.update',async u=>{
    if(u.qr){try{code=await sock.requestPairingCode(phone);console.log('CODE',phone,code);}catch(e){console.error(e);}}
    if(u.connection==='open'){linked=true;console.log('LINKED',phone);}
  });
  sessions.set(id,{sock,code:()=>code,linked:()=>linked});
  setTimeout(()=>{try{sock.end();sessions.delete(id);}catch(e){}},180000);
  for(let i=0;i<120&&!code;i++)await new Promise(r=>setTimeout(r,250));
  if(!code)return res.status(500).json({ok:false,error:'No se pudo generar el código, intenta de nuevo'});
  res.json({ok:true,code,phone,id});
});
app.get('/status/:id',(r,s)=>{const x=sessions.get(r.params.id);if(!x)return s.json({ok:false,linked:false});s.json({ok:true,linked:x.linked(),qr:x.qr?x.qr():null,code:x.code?x.code():null});});
const PORT=process.env.PORT||3000;
app.listen(PORT,()=>console.log('VinculaYa on '+PORT));
setInterval(()=>{const u=process.env.RENDER_EXTERNAL_URL;if(u)fetch(u+'/health').catch(()=>{});},600000);
