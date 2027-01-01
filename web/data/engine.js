const { Battle, Dex } = require('@pkmn/sim');
const crypto = require('node:crypto');
const world = require('./world.json');
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const salt = () => crypto.randomBytes(24).toString('hex');
const commitment = (battle, turn, side, choice, nonce) => hash([battle,turn,side,choice,nonce].join('|'));
function makeBattle(s,a,b){
  const seed=Array.from({length:4},()=>crypto.randomInt(0,65536));
  const id=crypto.randomUUID(),sim=new Battle({formatid:'gen5customgame',seed});
  const getTeam=id=>id==='davi'?world.npcTeam:s.players[id].team;
  const name=id=>id==='davi'?'Davi':s.players[id].name;
  sim.setPlayer('p1',{name:name(a),team:getTeam(a)});
  sim.setPlayer('p2',{name:name(b),team:getTeam(b)});
  sim.makeChoices('team '+getTeam(a).map((_,i)=>i+1).join(''), 'team '+getTeam(b).map((_,i)=>i+1).join(''));
  const z={id,players:[a,b],seed,seedHash:hash(JSON.stringify(seed)),sim:sim.toJSON(),round:1,pending:{},proofs:[],finished:false,log:[]};
  lockNPC(z);return z;
}
function optionsFor(sim,i){
  const side=sim.sides[i],req=side.activeRequest;
  if(!req||req.wait||sim.ended)return [];
  const out=[];
  if(req.active){const a=req.active[0];a.moves.forEach((m,j)=>{if(!m.disabled&&m.pp>0)out.push({choice:'move '+(j+1),label:m.move,pp:m.pp,maxpp:m.maxpp});});if(!out.length)out.push({choice:'move 1',label:'Struggle'});}
  if(req.forceSwitch||req.active&&!req.active[0].trapped){req.side.pokemon.forEach((p,j)=>{if(!p.active&&!p.condition.includes('fnt'))out.push({choice:'switch '+(j+1),label:'Trocar: '+p.details});});}
  return out;
}
function npcChoice(sim,i){
  const options=optionsFor(sim,i); if(!options.length)return null;
  const me=sim.sides[i].active[0], target=sim.sides[1-i].active[0];
  const dex=Dex.forGen(5);
  const ranked=options.map(o=>{
    if(!o.choice.startsWith('move'))return {o,score:1};
    const m=dex.moves.get(o.label);let score=0;
    if(m.category==='Status')score=me.hp/me.maxhp>.55?9:2;
    else {const stage=dex.getEffectiveness(m.type,target);const immune=!dex.getImmunity(m.type,target);const stab=me.getTypes().includes(m.type)?1.5:1;const atk=m.category==='Physical'?'atk':'spa',def=m.category==='Physical'?'def':'spd';score=immune?0:m.basePower*stab*2**stage*(me.getStat(atk)/target.getStat(def))*(m.accuracy===true?1:m.accuracy/100);}
    return {o,score};
  }).sort((a,b)=>b.score-a.score);
  return ranked[0].o.choice;
}
function lockNPC(z){
  const i=z.players.indexOf('davi');if(i<0||z.finished)return;
  const sim=Battle.fromJSON(z.sim),choice=npcChoice(sim,i);if(choice){const nonce=salt();z.pending[i]={choice,nonce,hash:commitment(z.id,z.round,i,choice,nonce)};}
}
function messages(log){
  const out=[];for(let k=0;k<log.length;k++){let line=log[k];if(line.startsWith('|split|')){k+=2;line=log[k]||'';}const p=line.split('|'),kind=p[1],name=x=>String(x||'').replace(/^p[12][a-z]?: /,'');
    if(kind==='move')out.push(name(p[2])+' usou '+p[3]+'.');
    if(kind==='-damage')out.push(name(p[2])+' sofreu dano ('+p[3]+').');
    if(kind==='-heal')out.push(name(p[2])+' recuperou HP ('+p[3]+').');
    if(kind==='switch')out.push(name(p[2])+' entrou em campo.');
    if(kind==='-supereffective')out.push('Foi super efetivo.');
    if(kind==='-resisted')out.push('Não foi muito efetivo.');
    if(kind==='-immune')out.push('Não teve efeito.');
    if(kind==='-crit')out.push('Acerto crítico.');
    if(kind==='-miss')out.push(name(p[2])+' errou.');
    if(kind==='faint')out.push(name(p[2])+' desmaiou.');
    if(kind==='-status')out.push(name(p[2])+' recebeu status '+p[3]+'.');
    if(kind==='-boost'||kind==='-unboost')out.push(name(p[2])+' teve '+p[3]+' alterado.');
    if(kind==='win')out.push(p[2]+' venceu.');
    if(kind==='tie')out.push('Empate.');
  }return out;
}
function choose(z,user,round,choice){
  if(z.finished||round!==z.round)throw Error('Turno encerrado ou desatualizado.');
  const i=z.players.indexOf(user);if(i<0)throw Error('Você não participa desta batalha.');
  if(z.pending[i])throw Error('Sua escolha já está selada.');
  const sim=Battle.fromJSON(z.sim);
  if(!optionsFor(sim,i).some(o=>o.choice===choice))throw Error('Escolha indisponível.');
  const nonce=salt();z.pending[i]={choice,nonce,hash:commitment(z.id,z.round,i,choice,nonce)};
  const needs=sim.sides.map((_,j)=>optionsFor(sim,j).length>0);
  if(needs.some((n,j)=>n&&!z.pending[j]))return false;
  const before=sim.log.length;
  const inputs=needs.map((n,j)=>n?z.pending[j].choice:'');
  sim.makeChoices(...inputs);
  z.proofs.push({round:z.round,choices:Object.fromEntries(Object.entries(z.pending))});
  z.log.push(...messages(sim.log.slice(before)));
  z.sim=sim.toJSON();z.finished=sim.ended;z.winner=sim.winner||null;z.pending={};z.round++;
  lockNPC(z);return true;
}
function view(z,user){
  const sim=Battle.fromJSON(z.sim),i=z.players.indexOf(user);
  const combatants=sim.sides.map((side,j)=>{const p=side.active[0];return {name:side.name,species:p?.species.name,hp:p?.hp,maxhp:p?.maxhp,status:p?.status};});
  return {id:z.id,players:z.players,round:z.round,finished:z.finished,winner:z.winner,combatants,log:z.log,seedHash:z.seedHash,commitments:Object.fromEntries(Object.entries(z.pending).map(([k,v])=>[k,v.hash])),proofs:z.proofs,seed:z.finished?z.seed:undefined,options:i>=0&&!z.pending[i]&&!z.finished?optionsFor(sim,i):[],mine:i>=0,submitted:i>=0&&!!z.pending[i]};
}
module.exports={makeBattle,view,choose,commitment,hash};
