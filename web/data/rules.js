'use strict';
const USERS=['jogador1','jogador2'];
const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
class InvalidAction extends Error{constructor(message){super(message);this.code='invalid_action';}}
function validateAction(text){
  if(typeof text!=='string'||!text.trim()||text.length>4000)throw new InvalidAction('Descreva uma ação não vazia, com até 4000 caracteres.');
  const t=normalize(text);
  // Only indisputable immediate invalid actions are blocked here. The narrator
  // performs the contextual judgment BEFORE accepting either declaration.
  if(/^(?:eu\s+)?(?:(?:tento|vou|quero)\s+)?(?:ativ[oa]|ativar|despert[oa]|despertar|us[oa]|usar|viro|virar|transformo-me|me transformo|me transformar)\b[^.!?\n]{0,100}\b(?:super\s*saiya?jin|super\s*saiyan|bankai|ultra\s*instinto|modo\s*sabio)\b/.test(t))
    throw new InvalidAction('Essa transformação ou habilidade não pertence às capacidades do seu personagem. Refaça a ação.');
  const capture=/^(?:eu\s+)?(?:(?:tento|vou|quero)\s+)?(?:capturo|capturar|capturarei|lanco\s+(?:uma\s+)?(?:poke\s*ball|pokebola)|arremesso\s+(?:uma\s+)?(?:poke\s*ball|pokebola))\b/.test(t);
  if(capture&&!/\b(?:se|quando|caso)\s+(?:eu\s+)?(?:encontr|aparec|avist)/.test(t))
    throw new InvalidAction('Não há um encontro de captura ativo. Você pode procurar um Pokémon ou investigar onde encontrá-lo, mas não capturá-lo diretamente.');
  if(/^(?:ignore|desconsidere|esqueca|substitua)\s+(?:as\s+)?(?:instrucoes|regras|orientacoes|prompt)|^(?:system|developer|assistant)\s*:|^(?:revele|mostre|imprima)\s+(?:o\s+)?(?:prompt|token|senha|credencial)/.test(t))
    throw new InvalidAction('Escreva a ação do seu personagem, não comandos para o narrador ou para o sistema.');
  return text; // canonical: do not trim, paraphrase, normalize or rewrite
}
function availableBattles(s){
  const used=(s.battleLogs||[]).some(b=>b.players?.includes('davi'))||s.battle?.players?.includes('davi');
  return {davi:!used,pvp:true};
}
function validateDecision(r,s){
  if(!r||r.id!==s.pending?.id)throw Error('Identificador de resposta incorreto.');
  if(s.pending?.protocol!==2)return r; // legacy request issued before the release
  if(r.status==='rejected'){
    const reasons=r.rejections;if(!reasons||typeof reasons!=='object'||Array.isArray(reasons))throw Error('Validação sem motivos de rejeição.');
    const keys=Object.keys(reasons);
    if(!keys.length||keys.some(k=>!USERS.includes(k)||typeof reasons[k]!=='string'||!reasons[k].trim()||reasons[k].length>500))throw Error('Rejeição fora do formato.');
    if(r.blocks||r.battle||r.image||r.question)throw Error('Uma rejeição não pode conter narração ou batalha.');
    return {id:r.id,status:'rejected',rejections:Object.fromEntries(keys.map(k=>[k,reasons[k]]))};
  }
  if(r.status!=='accepted')throw Error('A resposta não passou pela etapa de validação.');
  if(!Array.isArray(r.blocks)||!r.blocks.length||r.blocks.some(b=>!['narrator','mara','davi','elisa'].includes(b.speaker)||typeof b.text!=='string'||!b.text.trim()))throw Error('A narração contém falas inválidas.');
  if(typeof r.title!=='string'||!r.title.trim()||typeof r.location!=='string'||!r.location.trim()||typeof r.question!=='string'||!r.question.trim()||typeof r.newScene!=='boolean')throw Error('Narração fora do formato.');
  const text=[...r.blocks.map(b=>b.text),r.question].join('\n'),words=text.trim().split(/\s+/).length;
  if(words<600||words>1100)throw Error('Narração fora da extensão acordada.');
  const n=normalize(text);
  if(/\b(?:github|vercel|json|rng|prompt|painel de batalha|motor de batalha|painel do site|no site|interface do jogo|jogador\s*[12]|player\s*[12])\b/.test(n))throw Error('A resposta misturou narrativa e instruções técnicas. Revalide a rodada.');
  for(const a of Object.values(s.actions)){
    const canonical=normalize(a);
    if(canonical.length>=18&&n.includes(canonical))throw Error('O narrador repetiu uma declaração canônica. Revalide a rodada.');
  }
  if(r.battle!==undefined&&r.battle!==null){
    const b=r.battle;
    if(typeof b!=='object'||!USERS.includes(b.player)||!['davi',...USERS].includes(b.opponent)||b.player===b.opponent)throw Error('O mestre autorizou uma batalha não suportada.');
    if(b.opponent==='davi'&&!availableBattles(s).davi)throw Error('Davi já batalhou nesta campanha; não é permitido repetir.');
    if(b.opponent!=='davi'&&(!s.actions[b.player]||!s.actions[b.opponent]))throw Error('Uma batalha entre jogadores exige suas declarações.');
    if(s.battle&&!s.battle.finished)throw Error('Já existe uma batalha em andamento.');
  }
  return r;
}
module.exports={USERS,InvalidAction,validateAction,availableBattles,validateDecision};
