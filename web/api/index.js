const crypto=require('node:crypto');
const { get, head, put, BlobNotFoundError, BlobPreconditionFailedError }=require('@vercel/blob');
const { Dex }=require('@pkmn/sim');
const engine=require('../data/engine');
const world=require('../data/world.json');
const REPO='jogosdriveparreiras-a11y/Pokemon-RPG',PR=2,PATH='campaign-v1.json';
const USERS=['jogador1','jogador2'];
const key=()=>process.env.SESSION_SECRET;
const bridge=()=>!!process.env.GITHUB_TOKEN;
const clone=o=>JSON.parse(JSON.stringify(o));
function initial(){return {version:1,players:clone(world.players),scene:clone(world.opening),history:[],actions:{},pending:null,battle:null,battleLogs:[],updated:Date.now()};}
let memory=null;
async function load(){
  if(process.env.LOCAL_TEST==='1')return {state:clone(memory||initial()),etag:String(memory?.version||0)};
  try{const meta=await head(PATH);const b=await get(PATH,{access:'private',useCache:false});if(b?.statusCode===200){const etag=meta.etag||b.blob.etag;if(!etag)throw Error('Armazenamento não retornou ETag.');return {state:JSON.parse(await new Response(b.stream).text()),etag};}}
  catch(e){if(!(e instanceof BlobNotFoundError))throw e;}
  return {state:initial(),etag:null};
}
async function save(state,etag){
  state.updated=Date.now();state.version++;
  if(process.env.LOCAL_TEST==='1'){if(String(memory?.version||0)!==etag)throw new BlobPreconditionFailedError();memory=clone(state);return;}
  await put(PATH,JSON.stringify(state),{access:'private',addRandomSuffix:false,allowOverwrite:!!etag,...(etag?{ifMatch:etag}:{}),contentType:'application/json',cacheControlMaxAge:0});
}
async function mutate(fn){for(let i=0;i<5;i++){const {state,etag}=await load();const changed=await fn(state);if(!changed)return state;try{await save(state,etag);return state;}catch(e){if(!(e instanceof BlobPreconditionFailedError)&&!(String(e.message).includes('already exists')))throw e;console.warn('State write conflict:',e.message,'etag present:',!!etag);}}throw Error('Conflito de atualização. Tente novamente.');}
function sign(u){const p=Buffer.from(JSON.stringify({u,e:Date.now()+7*864e5})).toString('base64url');return p+'.'+crypto.createHmac('sha256',key()).update(p).digest('base64url');}
function eq(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&crypto.timingSafeEqual(x,y);}
function auth(req){try{const t=(req.headers.cookie||'').match(/(?:^|;\s*)rpg_session=([^;]+)/)?.[1]||'';const [p,s]=t.split('.');if(!key()||!eq(s,crypto.createHmac('sha256',key()).update(p).digest('base64url')))return null;const o=JSON.parse(Buffer.from(p,'base64url'));return o.e>Date.now()&&USERS.includes(o.u)?o.u:null;}catch{return null;}}
function verify(u,p){const h=JSON.parse(process.env.USER_HASHES||'{}')[u];if(!h||typeof p!=='string'||p.length>128)return false;const [salt,want]=h.split(':');return eq(crypto.scryptSync(p,salt,32).toString('hex'),want);}
function publicState(s,u){
  return {user:u,scene:s.scene,history:s.history.map(h=>({...h,scene:{...h.scene,image:undefined}})),actions:{jogador1:!!s.actions.jogador1,jogador2:!!s.actions.jogador2},ownAction:s.actions[u]||'',players:Object.fromEntries(USERS.map(x=>[x,x===u?clone(s.players[x]):{name:s.players[x].name,teamSize:s.players[x].team.length}])),npcs:world.npcs,sources:world.sources,edition:world.edition,pending:s.pending?{id:s.pending.id,sent:s.pending.sent||false,error:s.pending.error||null,comment:u==='jogador1'?s.pending.comment:undefined}:null,bridge:bridge(),prUrl:'https://github.com/'+REPO+'/pull/'+PR,battle:s.battle?engine.view(s.battle,u):null,battleLogs:s.battleLogs,challenge:s.challenge,version:s.version};
}
function createRequest(s){
  const id=crypto.randomUUID(),req={id,actions:s.actions,previous:{...s.scene,image:undefined},history:s.history.slice(-12).map(h=>({id:h.scene.id,title:h.scene.title,location:h.scene.location,actions:h.actions,summary:h.scene.blocks.map(b=>b.text).join(' ').slice(0,500)})),players:s.players,battleLogs:s.battleLogs.slice(-5).map(b=>({id:b.id,players:b.players,winner:b.winner,log:b.log.slice(-35),practice:b.practice})),npcs:world.npcs,location:s.scene.location,edition:world.edition};while(JSON.stringify(req).length>55000&&req.history.length)req.history.shift();const comment='!cena-web '+id+'\n'+JSON.stringify(req);
  s.pending={id,comment,sent:false};return id;
}
async function gh(path,options={}){const r=await fetch('https://api.github.com/repos/'+REPO+path,{...options,headers:{Accept:'application/vnd.github+json','User-Agent':'rpg-web-prototype','X-GitHub-Api-Version':'2022-11-28',...(process.env.GITHUB_TOKEN?{Authorization:'Bearer '+process.env.GITHUB_TOKEN}:{}),...options.headers},signal:AbortSignal.timeout(8000)});return r;}
async function archiveToGit(s){
 if(!bridge())return;const path='/contents/ponte/estado.json';const safe={version:s.version,players:s.players,scene:{...s.scene,image:undefined},history:s.history.map(h=>({...h,scene:{...h.scene,image:undefined}})),battleLogs:s.battleLogs,actions:s.pending?s.actions:undefined,edition:world.edition};const data=Buffer.from(JSON.stringify(safe,null,2)).toString('base64');for(let i=0;i<3;i++){const prior=await gh(path+'?ref=main');if(!prior.ok&&prior.status!==404)throw Error('Backup GitHub: HTTP '+prior.status);const sha=prior.ok?(await prior.json()).sha:undefined;const r=await gh(path,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Atualiza diário da campanha',content:data,branch:'main',...(sha?{sha}:{})})});if(r.ok)return;if(r.status!==409&&r.status!==422)throw Error('Backup GitHub: HTTP '+r.status);}throw Error('Conflito no backup GitHub.');
}
async function dispatch(){
  if(!bridge())return;
  const {state:s}=await load();if(!s.pending||s.pending.sent||s.pending.dispatching)return;
  const id=s.pending.id,lock=crypto.randomUUID();
  const claimed=await mutate(t=>{if(t.pending?.id!==id||t.pending.sent||t.pending.dispatching)return false;t.pending.dispatching=lock;return true;});
  if(claimed.pending?.dispatching!==lock)return;
  try{await archiveToGit(claimed);const r=await gh('/issues/'+PR+'/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body:s.pending.comment})});if(!r.ok)throw Error('GitHub: HTTP '+r.status);await mutate(t=>{if(t.pending?.id!==id)return false;t.pending.sent=true;delete t.pending.dispatching;delete t.pending.error;return true;});}
  catch(e){await mutate(t=>{if(t.pending?.id!==id)return false;delete t.pending.dispatching;t.pending.error='Falha no envio: '+e.message;return true;});}
}
async function poll(){
  const {state:s}=await load();const id=s.pending?.id;if(!id)return s;
  try{const r=bridge()?await gh('/contents/ponte/respostas/'+id+'.json?ref=main'):await fetch('https://raw.githubusercontent.com/'+REPO+'/main/ponte/respostas/'+id+'.json',{signal:AbortSignal.timeout(8000),cache:'no-store'});if(r.status===404)return s;if(!r.ok)throw Error('GitHub HTTP '+r.status);const f=await r.json();const response=bridge()?JSON.parse(Buffer.from(f.content,'base64').toString('utf8')):f;if(response.id!==id||!Array.isArray(response.blocks)||!response.blocks.length||response.blocks.some(x=>!['narrator',...Object.keys(world.npcs)].includes(x.speaker)||typeof x.text!=='string')||typeof response.question!=='string'||typeof response.location!=='string'||typeof response.title!=='string')throw Error('Resposta narrativa fora do formato.');
    const picture=typeof response.image==='string'&&/^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(response.image)&&response.image.length<350000?response.image:undefined;delete response.image;const updated=await mutate(t=>{if(t.pending?.id!==id)return false;t.history.push({scene:t.scene,actions:t.actions,battleLogs:t.battleLogs.slice(-3)});t.scene={...response,image:response.newScene?picture:t.scene.image};t.actions={};t.pending=null;return true;});if(bridge())try{await archiveToGit(updated);}catch(e){console.warn(e.message);}return updated;
  }catch(e){return {...s,pending:{...s.pending,error:'Consulta: '+e.message}};}
}
function validateSheet(input){
 if(!input||!Array.isArray(input.team)||input.team.length<1||input.team.length>6||!input.inventory||Array.isArray(input.inventory))throw Error('Ficha inválida.');
 const dex=Dex.forGen(5);
 const team=input.team.map(p=>{if(!dex.species.get(p.species).exists||!Number.isInteger(p.level)||p.level<1||p.level>100||!Array.isArray(p.moves)||p.moves.length<1||p.moves.length>4||p.moves.some(m=>!dex.moves.get(m).exists)||!dex.abilities.get(p.ability).exists)throw Error('Espécie, nível, habilidade ou movimentos inválidos.');const stats=['hp','atk','def','spa','spd','spe'];const evs={},ivs={};for(const st of stats){evs[st]=p.evs?.[st]??0;ivs[st]=p.ivs?.[st]??20;if(!Number.isInteger(evs[st])||evs[st]<0||evs[st]>255||!Number.isInteger(ivs[st])||ivs[st]<0||ivs[st]>31)throw Error('EV/IV inválido.');}if(Object.values(evs).reduce((a,b)=>a+b,0)>510)throw Error('EV acima de 510.');return {species:p.species,level:p.level,moves:p.moves,ability:p.ability,nature:p.nature||'Hardy',evs,ivs,item:p.item||''};});
 const inventory=Object.fromEntries(Object.entries(input.inventory).map(([k,v])=>{if(!k||k.length>64||!Number.isInteger(v)||v<0||v>999)throw Error('Inventário inválido.');return [k,v];}));return {team,inventory};
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const json=(code,o)=>{res.status(code).json(o);};
 try{
  const op=String(req.query?.op||'state');const b=typeof req.body==='string'?JSON.parse(req.body):req.body||{};
  if(req.method==='POST'&&req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)return json(403,{error:'Origem inválida.'});
  if(op==='login'&&req.method==='POST'){if(!key())return json(503,{error:'Servidor não configurado.'});if(!USERS.includes(b.user)||!verify(b.user,b.password))return json(401,{error:'Usuário ou senha inválidos.'});res.setHeader('Set-Cookie','rpg_session='+sign(b.user)+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800'+(process.env.LOCAL_TEST==='1'?'':'; Secure'));return json(200,{ok:true});}
  const u=auth(req);if(!u)return json(401,{error:'Entre com sua conta.'});
  if(op==='logout'&&req.method==='POST'){res.setHeader('Set-Cookie','rpg_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure');return json(200,{ok:true});}
  if(op==='state'&&req.method==='GET')return json(200,publicState((await load()).state,u));
  if(op==='poll'&&req.method==='POST'){if(bridge())await dispatch();return json(200,publicState(await poll(),u));}
  if(req.method!=='POST')return json(405,{error:'Método não permitido.'});
  let s=await mutate(t=>{
    if(op==='action'){
      if(t.pending||t.battle&&!t.battle.finished)throw Error('Aguarde a narração ou conclua a batalha.');
      if(t.actions[u])throw Error('Ação já declarada.');if(typeof b.text!=='string'||!b.text.trim()||b.text.length>4000)throw Error('Declare sua ação (até 4000 caracteres).');
      t.actions[u]=b.text.trim();if(USERS.every(x=>t.actions[x]))createRequest(t);return true;
    }
    if(op==='sheet'){if(t.pending||t.battle&&!t.battle.finished||Object.keys(t.actions).length)throw Error('Edite a ficha entre rodadas.');t.players[u]={...t.players[u],...validateSheet(b.sheet)};return true;}
    if(op==='battle'){
      if(t.pending||Object.keys(t.actions).length||t.battle&&!t.battle.finished)throw Error('Aguarde a fase atual.');
      if(!['davi','pvp'].includes(b.kind))throw Error('Batalha inválida.');
      if(b.kind==='pvp'){t.challenge={from:u,to:USERS.find(x=>x!==u)};return true;}
      t.battle=engine.makeBattle(t,u,'davi');return true;
    }
    if(op==='accept'){
      if(t.challenge?.to!==u||t.pending||Object.keys(t.actions).length||t.battle&&!t.battle.finished)throw Error('Desafio indisponível.');
      t.battle=engine.makeBattle(t,t.challenge.from,u);delete t.challenge;return true;
    }
    if(op==='move'){if(!t.battle)throw Error('Sem batalha.');const was=t.battle.finished;engine.choose(t.battle,u,b.round,b.choice);if(!was&&t.battle.finished)t.battleLogs.push({id:t.battle.id,players:t.battle.players,winner:t.battle.winner,log:t.battle.log,proofs:t.battle.proofs,seed:t.battle.seed,seedHash:t.battle.seedHash,practice:true});return true;}
    throw Error('Operação desconhecida.');
  });
  if(op==='action'&&s.pending&&bridge()){await dispatch();s=(await load()).state;}
  if(bridge()&&(op==='sheet'||(op==='move'&&s.battle?.finished))){try{await archiveToGit(s);}catch(e){console.warn(e.message);}}
  return json(200,{...publicState(s,u),challenge:s.challenge});
 }catch(e){return json(400,{error:typeof e.message==='string'&&e.message.length<240?e.message:'Erro no servidor.'});}
};
