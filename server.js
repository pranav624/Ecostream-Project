const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MongoClient, ObjectId } = require('mongodb');
const root = path.join(__dirname, 'public');
const catalog = JSON.parse(fs.readFileSync(path.join(root,'catalog.json'),'utf8'));
const actionMap = new Map(catalog.actions.map(a=>[a.id,a]));
const videoMap = new Map(catalog.videos.map(v=>[v.id,v]));
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.jpg':'image/jpeg','.ico':'image/x-icon'};
const port = Number(process.env.PORT || 3000);
if (!process.env.MONGODB_URI) { console.error('Missing MONGODB_URI. Copy .env.example to .env and fill in your Atlas URI.'); process.exit(1); }
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
const dbName = process.env.MONGODB_DB || 'ecostream';
let db;
function json(res,status,obj,headers={}) { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(obj)); }
function fail(status,message){return Object.assign(new Error(message),{status})}
function hashPassword(password,salt=crypto.randomBytes(16).toString('hex')){return {salt,hash:crypto.scryptSync(password,salt,64).toString('hex')}}
function verifyPassword(password,user){const check=Buffer.from(hashPassword(password,user.salt).hash,'hex'),actual=Buffer.from(user.passwordHash,'hex');return check.length===actual.length&&crypto.timingSafeEqual(check,actual)}
function cookie(req,name){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)}
function tokenHash(token){return crypto.createHash('sha256').update(token).digest('hex')}
function sessionCookie(req,token,expire=false){const secure=process.env.NODE_ENV==='production'||req.socket.encrypted;return `ecostream_session=${expire?'':token}; HttpOnly; SameSite=Lax; Path=/; ${secure?'Secure; ':''}Max-Age=${expire?0:60*60*24*30}`}
async function getUser(req){const token=cookie(req,'ecostream_session');if(!token||!/^[0-9a-f]{64}$/.test(token))return null;const session=await db.collection('sessions').findOne({tokenHash:tokenHash(token),expiresAt:{$gt:new Date()}});if(!session)return null;return db.collection('users').findOne({_id:session.userId})}
async function getState(user){const [logs,watches]=await Promise.all([db.collection('action_logs').find({userId:user._id}).sort({loggedAt:-1}).limit(5000).toArray(),db.collection('video_watches').find({userId:user._id}).sort({watchedAt:1}).toArray()]);return {name:user.name,logs:logs.map(x=>({...actionMap.get(x.actionId),when:x.loggedAt})).filter(x=>x.id),watches:watches.map(x=>({...videoMap.get(x.videoId),when:x.watchedAt})).filter(x=>x.id)}}

// Explainable, content-based personalized ranking; no external AI provider or API key required.
function recommendFor(state){
 const actions=state.logs||[],watches=state.watches||[];
 const categories={},sdgs={},topics={};
 const now=Date.now();
 const add=(obj,k,n)=>{obj[k]=(obj[k]||0)+n};
 for(const a of actions){const age=Math.max(0,(now-new Date(a.when).getTime())/86400000);const weight=Number.isFinite(age)?1+2*Math.exp(-age/30):1;add(categories,a.category,weight);add(sdgs,a.sdg,weight)}
 for(const v of watches){add(sdgs,v.sdg,3);add(topics,v.topic,3)}
 const seenActions=new Map(),watched=new Set(watches.map(v=>v.id));
 for(const a of actions)seenActions.set(a.id,(seenActions.get(a.id)||0)+1);
 const categoryToTopics={transport:['individual action','energy & cities'],energy:['energy & cities','solutions'],food:['individual action','consumption'],waste:['waste','circular economy','consumption'],water:['individual action'],nature:['solutions']};
 const reason=(sdg,cat,topic)=>{if(cat&&categories[cat])return `Matches your ${cat} activities`;if(topic&&topics[topic])return `You watched ${topic} videos`;if(sdgs[sdg])return `Related to SDG ${sdg}, which you explore`;return 'Discover a new sustainable habit'};
 const rankedActions=catalog.actions.map(a=>({id:a.id,label:a.label,emoji:a.emoji,sdg:a.sdg,points:a.points,category:a.category,reason:reason(a.sdg,a.category),score:4*Math.log1p(categories[a.category]||0)+1.5*Math.log1p(sdgs[a.sdg]||0)+3/(1+(seenActions.get(a.id)||0))-Math.min(seenActions.get(a.id)||0,20)*1.8})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,3);
 const rankedVideos=catalog.videos.filter(v=>!watched.has(v.id)).map(v=>{const related=Object.entries(categories).reduce((sum,[cat,val])=>sum+((categoryToTopics[cat]||[]).some(t=>v.topic.toLowerCase().includes(t))?val:0),0);return {id:v.id,title:v.title,source:v.source,sdg:v.sdg,topic:v.topic,reason:reason(v.sdg,null,v.topic),score:3*Math.log1p(sdgs[v.sdg]||0)+4*Math.log1p(topics[v.topic]||0)+2*Math.log1p(related)+(v.topic==='basics'&&!watches.length?2:0)}}).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,3);
 return {method:'content-based ranking',personalized:actions.length+watches.length>0,actions:rankedActions.map(({score,...a})=>a),videos:rankedVideos.map(({score,...v})=>v)};
}

function readBody(req){return new Promise((resolve,reject)=>{let body='',bytes=0;req.on('data',chunk=>{bytes+=chunk.length;if(bytes>300000){reject(fail(413,'Request too large'));req.destroy();return}body+=chunk});req.on('end',()=>{try{resolve(JSON.parse(body||'{}'))}catch{reject(fail(400,'Invalid JSON'))}});req.on('error',reject)})}
function validDate(s){return typeof s==='string'&&s.length<40&&!Number.isNaN(Date.parse(s))}
// System prompt guiding the EcoStream AI Assistant
const CHAT_SYSTEM_PROMPT = [
  'You are the EcoStream AI Assistant, a friendly and practical',
  'sustainability guide built into the EcoStream web app. Help users',
  'with everyday eco-actions, sustainability tips, UN Sustainable',
  'Development Goals (SDG 13 Climate Action, SDG 12 Responsible',
  'Consumption, SDG 11 Sustainable Cities), and using EcoStream',
  'features: logging 13 eco-actions on the Tracker, watching 12 curated',
  'climate videos (+15 pts each), maintaining daily streaks, leveling',
  'up (every 200 XP), unlocking 12 achievement badges, checking weekly',
  'goals, and exploring personalized recommendations. Mention when',
  'relevant that EcoStream CO2 numbers are illustrative educational',
  'estimates. Keep replies concise, encouraging, and easy to read',
  '(2 to 4 short sentences or a brief list).'
].join(' ');

async function handleChat(b) {
  // 1. Input validation
  const message = typeof b?.message === 'string' ? b.message.trim() : '';
  if (!message) {
    throw fail(400, 'Please enter a message');
  }
  if (message.length > 1000) {
    throw fail(400, 'Message must be 1000 characters or fewer');
  }

  // 2. Gemini API configuration
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw fail(503, 'AI assistant is currently unavailable');
  }
  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();

  // 3. Build conversation payload (last 6 turns + current user message)
  const contents = [];
  if (Array.isArray(b.history)) {
    for (const turn of b.history.slice(-6)) {
      const role =
        turn?.role === 'model'
          ? 'model'
          : turn?.role === 'user'
            ? 'user'
            : null;
      const text =
        typeof turn?.text === 'string' ? turn.text.trim().slice(0, 1000) : '';
      if (role && text) {
        contents.push({ role, parts: [{ text }] });
      }
    }
  }
  contents.push({ role: 'user', parts: [{ text: message }] });

  // 4. Gemini API call and error handling
  try {
    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        `${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: CHAT_SYSTEM_PROMPT }] },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 400
          }
        }),
        signal: AbortSignal.timeout(15000)
      }
    );

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      console.error(
        'Gemini API error:',
        response.status,
        data?.error?.message || 'Request failed'
      );
      throw fail(
        response.status === 429 ? 429 : 502,
        'AI assistant could not respond right now'
      );
    }

    // 5. Extract and return assistant reply
    const reply = (data?.candidates?.[0]?.content?.parts || [])
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!reply) {
      throw fail(502, 'AI assistant returned an empty response');
    }

    return { reply };
  } catch (err) {
    if (err?.status) {
      throw err;
    }
    console.error(
      'Chat request failed:',
      err?.name || '',
      err?.message || 'Unknown error'
    );
    throw fail(
      err?.name === 'TimeoutError' ? 504 : 502,
      'AI assistant is temporarily unreachable'
    );
  }
}
async function api(req,res,pathname){
 if(req.method==='GET'&&pathname==='/api/health'){await db.command({ping:1});return json(res,200,{status:'ok',database:'mongodb'})}
 if(req.method==='GET'&&pathname==='/api/me'){const user=await getUser(req);return json(res,200,{authenticated:!!user,name:user?.name||null,email:user?.email||null})}
 if(!['GET','POST','PATCH'].includes(req.method))return json(res,405,{error:'Method not allowed'});
 if(req.method!=='GET'){
   const origin=req.headers.origin;
   if(origin){try{if(new URL(origin).host!==req.headers.host)return json(res,403,{error:'Cross-origin requests are blocked'})}catch{return json(res,403,{error:'Invalid origin'})}}
 }
 const b=req.method==='GET'?{}:await readBody(req);
 if(pathname==='/api/register'&&req.method==='POST'){
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
   const name=typeof b.name==='string'?b.name.trim():'';
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw fail(400,'Enter a valid email');
   if(!name||name.length>50)throw fail(400,'Name must be 1–50 characters');
   if(typeof b.password!=='string'||b.password.length<10||b.password.length>128)throw fail(400,'Password must be 10–128 characters');
   const pw=hashPassword(b.password);let user;
   try{const result=await db.collection('users').insertOne({email,name,salt:pw.salt,passwordHash:pw.hash,createdAt:new Date()});user={_id:result.insertedId,name,email}}catch(e){if(e.code===11000)throw fail(409,'An account with this email already exists');throw e}
   return createSession(req,res,user);
 }
 if(pathname==='/api/login'&&req.method==='POST'){
   const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
   const user=await db.collection('users').findOne({email});
   if(!user||typeof b.password!=='string'||!verifyPassword(b.password,user))throw fail(401,'Invalid email or password');
   return createSession(req,res,user);
 }
 if(pathname==='/api/logout'&&req.method==='POST'){
   const token=cookie(req,'ecostream_session');if(token)await db.collection('sessions').deleteOne({tokenHash:tokenHash(token)});
   return json(res,200,{ok:true},{'Set-Cookie':sessionCookie(req,'',true)});
 }
  // AI Chatbot route (POST /api/chat)
  if (pathname === '/api/chat' && req.method === 'POST') {
    return json(res, 200, await handleChat(b));
  }
 const user=await getUser(req);
 if(!user)throw fail(401,'Please sign in to continue');
 if(pathname==='/api/state'&&req.method==='GET')return json(res,200,await getState(user));
 if(pathname==='/api/recommendations'&&req.method==='GET')return json(res,200,recommendFor(await getState(user)));
 if(pathname==='/api/log'&&req.method==='POST'){
   if(typeof b.id!=='string'||!actionMap.has(b.id))throw fail(400,'Unknown action');
   await db.collection('action_logs').insertOne({userId:user._id,actionId:b.id,loggedAt:new Date().toISOString()});
   return json(res,200,await getState(user));
 }
 if(pathname==='/api/watch'&&req.method==='POST'){
   if(typeof b.id!=='string'||!videoMap.has(b.id))throw fail(400,'Unknown video');
   await db.collection('video_watches').updateOne({userId:user._id,videoId:b.id},{$setOnInsert:{watchedAt:new Date().toISOString()}},{upsert:true});
   return json(res,200,await getState(user));
 }
 if(pathname==='/api/profile'&&req.method==='PATCH'){
   if(typeof b.name!=='string'||!b.name.trim()||b.name.length>50)throw fail(400,'Name must be 1–50 characters');
   await db.collection('users').updateOne({_id:user._id},{$set:{name:b.name.trim()}});
   return json(res,200,await getState({...user,name:b.name.trim()}));
 }
 if(pathname==='/api/reset'&&req.method==='POST'){
   await Promise.all([db.collection('action_logs').deleteMany({userId:user._id}),db.collection('video_watches').deleteMany({userId:user._id})]);
   return json(res,200,await getState(user));
 }
 if(pathname==='/api/import'&&req.method==='POST'){
   if(!b||!Array.isArray(b.logs)||!Array.isArray(b.watches)||b.logs.length>2000||b.watches.length>500)throw fail(400,'Invalid import data');
   const existing=await Promise.all([db.collection('action_logs').countDocuments({userId:user._id}),db.collection('video_watches').countDocuments({userId:user._id})]);
   if(existing[0]+existing[1])throw fail(409,'Account already has progress; import skipped');
   const logs=b.logs.filter(l=>l&&actionMap.has(l.id)&&validDate(l.when)).map(l=>({userId:user._id,actionId:l.id,loggedAt:l.when}));
   const watches=[...new Map(b.watches.filter(w=>w&&videoMap.has(w.id)&&validDate(w.when)).map(w=>[w.id,{userId:user._id,videoId:w.id,watchedAt:w.when}])).values()];
   if(logs.length)await db.collection('action_logs').insertMany(logs);
   if(watches.length)await db.collection('video_watches').insertMany(watches,{ordered:false});
   return json(res,200,await getState(user));
 }
 return json(res,404,{error:'API endpoint not found'});
}
async function createSession(req,res,user){
 const token=crypto.randomBytes(32).toString('hex');
 await db.collection('sessions').insertOne({userId:user._id,tokenHash:tokenHash(token),expiresAt:new Date(Date.now()+30*86400000)});
 return json(res,200,{authenticated:true,name:user.name,email:user.email},{'Set-Cookie':sessionCookie(req,token)});
}
async function start(){
 await client.connect();db=client.db(dbName);
 await Promise.all([
 db.collection('users').createIndex({email:1},{unique:true}),
 db.collection('sessions').createIndex({tokenHash:1},{unique:true}),
 db.collection('sessions').createIndex({expiresAt:1},{expireAfterSeconds:0}),
 db.collection('action_logs').createIndex({userId:1,loggedAt:-1}),
 db.collection('video_watches').createIndex({userId:1,videoId:1},{unique:true})
 ]);
 http.createServer(async(req,res)=>{
   let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)}catch{return json(res,400,{error:'Invalid URL'})}
   if(pathname.startsWith('/api/')){try{return await api(req,res,pathname)}catch(e){console.error(e);if(!res.headersSent)return json(res,e.status||500,{error:e.status?e.message:'Server error'})}return}
   if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end('Method not allowed')}
   let file=path.resolve(root,'.'+pathname);
   if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403);return res.end('Forbidden')}
   if(!path.extname(file))file=path.join(root,'index.html');
   fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end('Not found')};res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(req.method==='HEAD'?'':data)})
 }).listen(port,'0.0.0.0',()=>console.log(`EcoStream + MongoDB running at http://localhost:${port}`));
}
start().catch(e=>{console.error('MongoDB startup failed:',e.message);process.exit(1)});
