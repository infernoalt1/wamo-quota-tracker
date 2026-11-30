import { ROLES, COUNTS } from './characters.mjs';
import { readStatement } from './gossip.mjs';

export { COUNTS };
const ids = Object.keys(ROLES);
const ofType = type => ids.filter(id => ROLES[id].type === type && ROLES[id].script === 'tb');
const moonType = type => ids.filter(id => ROLES[id].type === type && ROLES[id].script === 'bmr');
const moon = g => g.settings.script === 'bmr';
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
const pick = a => a[Math.floor(rand()*a.length)];
const shuffle = a => { a=[...a]; for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[i],a[j]]=[a[j],a[i]];} return a; };
const assert = (v,m) => {if(!v) throw new Error(m);};
const live = g => g.players.filter(p=>p.alive);
const player = (g,id) => g.players.find(p=>p.id===id);
const evil = p => p.aligned ? p.aligned==='evil' : ['minion','demon'].includes(ROLES[p.role]?.type);
const isDemon = p => ROLES[p.role]?.type==='demon';
const label = id => ROLES[id]?.name || id;
export function poisoned(g,p) {const s=player(g,g.poison?.source);return !!((s?.alive||s?.zombuulUp) && ['poisoner','pukka'].includes(s.role) && g.poison.target===p.id);}
export function impaired(g,p,seen=new Set()) {return p.role==='drunk'||poisoned(g,p)||g.drunks.some(d=>d.id===p.id&&g.day<=d.until&&sourceWorks(g,d,seen));}
// Drunkenness from the Courtier lasts only while the Courtier is alive, sober and healthy: it pauses while they are
// drunk or poisoned and comes back if they recover in time. A Courtier who named their own character stays drunk.
function sourceWorks(g,d,seen){
 if(!d.source)return true;
 const s=player(g,d.source);
 if(!s||!(s.alive||s.zombuulUp))return false;
 if(seen.has(s.id))return false;
 seen.add(s.id);return !impaired(g,s,seen);
}
const active = (g,p) => !!(p?.alive||p?.zombuulUp)&&!impaired(g,p);
// Every record gets a running number, so the end-of-game log can replay them in the order they happened.
const stamp=g=>({at:Date.now(),n:g.seq=(g.seq||0)+1});
function log(g,text){g.events.push({id:crypto.randomUUID(),day:g.day,phase:g.phase,text,...stamp(g)});}
// A moment for the whole table to see, like someone finding a Chroma. Only the last few are kept, and they are not part of the game.
export function flair(g,seat,set){g.flair=[...(g.flair||[]),{id:crypto.randomUUID(),seat,set,at:Date.now()}].slice(-5);}
function tell(g,p,text,extra={}){p.inbox.push({id:crypto.randomUUID(),day:g.day,phase:g.phase,text,...stamp(g),...extra});}
function audit(g,basis,result,reason){g.decisions.push({day:g.day,phase:g.phase,basis,result,reason,...stamp(g)});}
// What a player picked at night, kept for the end-of-game log. `state` is how their ability was working at that moment.
function record(g,p,q,targets,data,auto){(g.choices||=[]).push({day:g.day,by:p.id,role:q.role,real:p.role,state:p.role==='drunk'?'drunk':poisoned(g,p)?'poisoned':impaired(g,p)?'drunk':null,targets:targets.map(x=>x.id),character:data.character||null,skip:!!data.skip,auto,...stamp(g)});}

// This is an intentionally bounded heuristic, not a language model or a win predictor.
// It can only rank outcomes independently authorized by a character's ability.
const INFO_ROLES=['empath','fortune_teller','undertaker','slayer','chambermaid','gossip','exorcist','gambler','professor'];
function pressure(g){
 const living=live(g), good=living.filter(p=>!evil(p)), bad=living.filter(evil);
 const info=good.filter(p=>INFO_ROLES.includes(p.role)&&active(g,p)).length;
 const demon=living.find(isDemon);
 const suspicion=g.ballots.filter(b=>b.target===demon?.id).reduce((n,b)=>Math.max(n,b.count),0);
 return (living.length>5?0.15:-0.3)+info*0.2+(good.length-bad.length*2)*0.08+suspicion*0.12;
}
function favorEvil(g){return rand() < Math.max(.2,Math.min(.85,.55+pressure(g)*.25));}
function discretion(g,basis,truth,alternative){
 const chosen=favorEvil(g)?alternative:truth;
 audit(g,basis,chosen,`Legal choice; balance score ${pressure(g).toFixed(2)}. Weighted variety preserves uncertainty.`);
 return chosen;
}
function alignment(g,p){
 if(!impaired(g,p)&&p.role==='spy') return discretion(g,'Spy alignment registration',true,false);
 if(!impaired(g,p)&&p.role==='recluse') return discretion(g,'Recluse alignment registration',false,true);
 return evil(p);
}
// A good identity an evil player could pass as, never the one the viewer already holds.
function goodCover(p,viewer){return ['townsfolk','outsider'].includes(ROLES[p.claim]?.type)&&p.claim!==viewer.shown?p.claim:pick(ofType('townsfolk').filter(r=>r!==viewer.shown));}
function seenRole(g,p,viewer){
 if(!impaired(g,p)&&p.role==='spy') return discretion(g,'Spy character registration',p.role,goodCover(p,viewer));
 if(!impaired(g,p)&&p.role==='recluse') return discretion(g,'Recluse character registration',p.role,pick([...ofType('minion'),'imp']));
 return p.role;
}
function numberInfo(g,p,n,max){return impaired(g,p)?discretion(g,`${label(p.shown)}: impaired information`,n,pick(Array.from({length:max+1},(_,i)=>i).filter(x=>x!==n))):n;}
function roleInfo(g,p,target){
 // Reading yourself must not expose a Drunk or give an impaired player a nonsense identity.
 if(target.id===p.id)return p.shown;
 const truth=seenRole(g,target,p);return impaired(g,p)?discretion(g,`${label(p.shown)}: impaired information`,truth,evil(target)?goodCover(target,p):pick(ofType('minion'))):truth;
}
// `account` and `look` come from the player's optional account: a username and the decorations they wear.
const seat=(name,session,id=crypto.randomUUID(),avatar=null,avatarHidden=false,account=null,look=null)=>({id,session,name,avatar,avatarHidden,account,look,alive:true,ghost:true,inbox:[],claim:'',ready:false});
const lobby=settings=>({phase:'lobby',day:0,events:[],messages:[],groups:[],decisions:[],choices:[],ballots:[],queue:[],pending:null,poison:null,protection:null,nightDeaths:[],drunks:[],woke:[],innkeep:[],deadline:null,dawnAt:null,proposal:null,paused:false,settings});
export function newGame(code,name,session,avatar=null,{account=null,look=null}={}){
 const p=seat(name,session,undefined,avatar,false,account,look);
 return {code,host:p.id,players:[p],spectators:[],round:1,...lobby({daySeconds:240,voteSeconds:40,script:'tb'}),created:Date.now()};
}
const nameTaken=(g,name)=>[...g.players,...(g.spectators||[])].some(p=>p.name.toLowerCase()===name.toLowerCase());
export function join(g,name,session,avatar=null,{account=null,look=null}={}){
 const existing=g.players.find(p=>p.session===session);if(existing)return existing;
 assert(g.phase==='lobby','This game has already started. You can watch it instead.');assert(g.players.length<15,'This table is full.');
 // A spectator taking a seat keeps their name.
 g.spectators=(g.spectators||[]).filter(s=>s.session!==session);
 assert(!nameTaken(g,name),'That name is already seated.');
 const p=seat(name,session,undefined,avatar,false,account,look);g.players.push(p);return p;
}
// Spectators see only what the whole table sees: no characters, no whispers, no night information, and no voice in chat.
export function spectate(g,name,session){
 const seated=g.players.find(p=>p.session===session);if(seated)return seated;
 g.spectators||=[];
 const existing=g.spectators.find(s=>s.session===session);if(existing)return existing;
 assert(g.spectators.length<30,'This table has as many spectators as it can take.');
 assert(!nameTaken(g,name),'That name is already taken at this table.');
 const s={id:crypto.randomUUID(),session,name};g.spectators.push(s);return s;
}
function unseat(g,p){
 g.players=g.players.filter(x=>x!==p);
 g.groups.forEach(c=>{c.members=c.members.filter(id=>id!==p.id);});g.groups=g.groups.filter(c=>c.members.length);
 if(g.host===p.id)g.host=g.players[0]?.id;
}
// An account deleted by an admin leaves the table at once. In the lobby its seat goes. Once a game has started the seat
// stays (the game needs it) but belongs to nobody, so it shows as offline and its owner can no longer see or act.
export function evict(g,session){
 g.spectators=(g.spectators||[]).filter(s=>s.session!==session);
 const p=g.players.find(x=>x.session===session);if(!p)return;
 if(g.phase==='lobby'){unseat(g,p);return;}
 p.session=crypto.randomUUID();p.account=null;p.avatar=null;
 if(g.host===p.id)g.host=g.players.find(x=>x!==p)?.id;
}
// Back to the lobby in the same room: the code, link, host, seats and settings all carry over.
function rematch(g){
 const {code,host,players,spectators=[],round,settings,created,phase,seq}=g;
 for(const key of Object.keys(g))delete g[key];
 Object.assign(g,{code,host,players:players.map(p=>seat(p.name,p.session,p.id,p.avatar,p.avatarHidden,p.account,p.lookNext!==undefined?p.lookNext:p.look)),spectators,round:round+1,...lobby(settings),created,seq,interrupted:phase!=='ended'});
}
export function start(g,forcedRoles){
 assert(COUNTS[g.players.length],'Gather 5–15 players to begin.');
 delete g.interrupted;
 let [t,o,m]=COUNTS[g.players.length];
 const minions=shuffle(ofType('minion')).slice(0,m);if(minions.includes('baron')){t-=2;o+=2;}
 // A lone Townsfolk Washerwoman would have no other Townsfolk to learn about.
 const bag=moon(g)?moonBag(g,forcedRoles):forcedRoles||shuffle([...shuffle(ofType('townsfolk').filter(r=>t>1||r!=='washerwoman')).slice(0,t),...shuffle(ofType('outsider')).slice(0,o),...minions,'imp']);
 const drunkShown=pick(ofType('townsfolk').filter(r=>!bag.includes(r)));
 g.players.forEach((p,i)=>{p.role=bag[i];p.initialRole=p.role;p.shown=p.role==='drunk'?drunkShown:p.role==='lunatic'?bag.find(r=>ROLES[r].type==='demon'):p.role;p.initialShown=p.shown;p.alive=true;p.ghost=true;p.slayerUsed=false;p.virginUsed=false;p.inbox=[];});
 g.redHerring=pick(g.players.filter(p=>!evil(p))).id;
 // Nobody claims Drunk or Lunatic, and an Outsider bluff is a giveaway at a table with no Outsiders.
 const townsfolk=moon(g)?moonType('townsfolk'):ofType('townsfolk'),outsiders=(moon(g)?moonType('outsider'):ofType('outsider')).filter(r=>r!=='drunk'&&r!=='lunatic');
 g.bluffs=shuffle([...townsfolk,...(COUNTS[g.players.length][1]>0?outsiders:[])].filter(r=>!g.players.some(p=>p.role===r||p.shown===r))).slice(0,3);
 const demon=g.players.find(isDemon),mins=g.players.filter(p=>ROLES[p.role].type==='minion'),lunatic=g.players.find(p=>p.role==='lunatic');
 if(g.players.length>=7){
  tell(g,demon,`Your Minions: ${mins.map(p=>p.name).join(', ')}. Safe bluffs: ${g.bluffs.map(label).join(', ')}.`);
  mins.forEach(p=>tell(g,p,`The Demon is ${demon.name}. Other Minions: ${mins.filter(x=>x!==p).map(x=>x.name).join(', ')||'none'}.`));
  // A Lunatic gets a convincing but invented version of the same introduction.
  if(lunatic)tell(g,lunatic,`Your Minions: ${shuffle(g.players.filter(p=>p!==lunatic)).slice(0,mins.length).map(p=>p.name).join(', ')}. Safe bluffs: ${shuffle([...townsfolk,...outsiders]).slice(0,3).map(label).join(', ')}.`);
 }
 if(lunatic)tell(g,demon,`${lunatic.name} is the Lunatic and believes they are a Demon.`);
 audit(g,'Setup','Roles assigned, fixed red herring, and bluffs chosen','Standard population counts; Baron replaces two Townsfolk. Drunk receives an unused Townsfolk identity.');
 beginNight(g);
}
function win(g,team,reason){g.phase='ended';g.winner=team;g.reason=reason;g.pending=null;g.deadline=null;g.dawnAt=null;g.proposal=null;log(g,`${team==='good'?'Good':'Evil'} wins. ${reason}`);}
// The table voted to stop: nobody wins, every character is shown, and the game is never recorded.
function callGame(g){
 g.phase='ended';g.winner=null;g.called=true;g.reason='The table voted to end the game early. Every character is revealed.';
 g.pending=null;g.deadline=null;g.nomination=null;g.dawnAt=null;g.paused=false;g.proposal=null;
 log(g,'The table voted to end the game. Every character is revealed.');
}
// One row per seat of a finished game, for the lasting record kept outside the room.
// Teams are judged at the end, so a Goon who turned evil wins and loses with evil.
export function results(g){
 return g.players.map(p=>({session:p.session,role:p.role,initialRole:p.initialRole,evil:evil(p),won:evil(p)===(g.winner==='evil'),survived:!!(p.alive||p.zombuulUp),demon:isDemon(p)}));
}
function checkWin(g){
 if(g.mastermindDay)return;
 // A Zombuul that appears dead is still alive for ending the game.
 const alive=g.players.filter(p=>p.alive||p.zombuulUp);
 if(!alive.some(isDemon))win(g,'good','No living Demon remains.');else if(alive.length<=2)win(g,'evil','Only two players remain alive.');
}
export function kill(g,p,cause,selfKill=false,by={}){
 if(!p.alive&&!p.zombuulUp)return false;
 if(moon(g)){
  const saved=spared(g,p,cause,by);
  if(saved){if(saved==='fool')p.foolUsed=true;audit(g,`${p.name} did not die`,saved,'Something protected them from this death.');return false;}
  if(p.role==='zombuul'&&!p.zombuulSpent&&active(g,p)&&!by.force){
   p.zombuulSpent=true;p.alive=false;p.zombuulUp=true;
   if(cause==='night')g.nightDeaths.push(p.id);
   if(g.phase==='day')g.diedToday=true;
   tell(g,p,'You appear dead to the town, but you live on. You still act at night.');return true;
  }
 }
 const wasDead=!p.alive,before=live(g).length,wasRole=p.role,wasActive=active(g,p);
 // Check succession before removing poison or any other dying-source effect.
 const successor=before>=5?g.players.find(x=>x.role==='scarlet_woman'&&active(g,x)):null;
 p.alive=false;p.zombuulUp=false;
 if(cause==='night'&&!wasDead){g.nightDeaths.push(p.id);if(p.shown==='ravenkeeper')g.queue.unshift({id:p.id,role:'ravenkeeper',deathTrigger:true});}
 if(moon(g))moonDeath(g,p,cause,by,wasActive);
 if(cause==='execution'){g.executedDeath=p.id;if(wasRole==='saint'&&wasActive){win(g,'evil','The Saint died by execution.');return true;}}
 if(wasRole==='imp'){
  let next=successor;
  if(!next&&selfKill)next=pick(g.players.filter(x=>x.alive&&ROLES[x.role].type==='minion'));
  if(next){audit(g,selfKill?'Imp self-kill / Scarlet Woman succession':'Scarlet Woman mandatory succession',next.name,'Successor chosen before victory check; new Imp does not attack again this night.');next.role='imp';next.shown='imp';tell(g,next,'You are now the Imp. You remain evil.');}
 }
 checkWin(g);return true;
}
function protectedFromDemon(g,p){const source=player(g,g.protection?.source);return (p.role==='soldier'&&active(g,p))||(g.protection?.target===p.id&&source?.role==='monk'&&active(g,source));}
// The Storyteller's read of the table decides whether a Mayor attack lands and where it goes if not.
function mayorRedirect(g,mayor){
 const decide=(target,why)=>{audit(g,'Mayor night redirection',target?.name||'No redirect',`${why} Balance score ${pressure(g).toFixed(2)}.`);return target;};
 const living=live(g).length;
 if(living<=3)return decide(null,'The Imp found the Mayor at the final three; the Storyteller does not overrule the endgame.');
 // Never select the Demon as a bounce: the policy should not award itself the win.
 const others=g.players.filter(p=>p.id!==mayor.id&&p.role!=='imp'),alive=others.filter(p=>p.alive);
 if(favorEvil(g)){
  if(living===4)return decide(null,'Evil needs help: another death would leave the Mayor one quiet day from winning.');
  const threats=alive.filter(p=>INFO_ROLES.includes(p.role)&&active(g,p)&&!p.slayerUsed);
  return threats.length?decide(pick(threats),'Evil needs help: the attack lands on a working information role.'):decide(null,'Evil needs help: nobody left is more dangerous than the Mayor.');
 }
 // Good needs help, so the night should cost them as little as possible.
 const tiers=[pressure(g)<0?alive.filter(evil):[],alive.filter(p=>p.role==='ravenkeeper'&&active(g,p)),others.filter(p=>!p.alive||protectedFromDemon(g,p)),alive.filter(p=>!evil(p)&&!INFO_ROLES.includes(p.role))];
 const best=tiers.find(t=>t.length);
 return best?decide(pick(best),'Good needs help: the attack lands where it costs them least.'):decide(null,'Good needs help, but no redirect would cost less than the Mayor.');
}
function attack(g,imp,target){
 if(!active(g,imp)||!target.alive||protectedFromDemon(g,target))return;
 if(target.role==='mayor'&&active(g,target)){
  const redirect=mayorRedirect(g,target);
  if(redirect){target=redirect;if(!target.alive||protectedFromDemon(g,target))return;}
 }
 kill(g,target,'night',target.id===imp.id);
}
function firstInfo(g,p){
 const wanted={washerwoman:'townsfolk',librarian:'outsider',investigator:'minion'}[p.shown];
 // The reader is never part of their own pairing and never learns their own character:
 // that teaches a real Washerwoman nothing and tells a Drunk exactly what they are.
 const others=g.players.filter(x=>x.id!==p.id),roles=ofType(wanted).filter(r=>r!==p.shown);
 let candidates=others.filter(x=>ROLES[x.role].type===wanted).map(x=>({target:x,role:x.role}));
 if(wanted==='townsfolk'||wanted==='outsider')others.filter(x=>x.role==='spy'&&!impaired(g,x)).forEach(x=>candidates.push({target:x,role:pick(roles)}));
 if(wanted==='minion')others.filter(x=>x.role==='recluse'&&!impaired(g,x)).forEach(x=>candidates.push({target:x,role:pick(roles)}));
 const lie=impaired(g,p)&&favorEvil(g);
 // Only a table with truly no Outsiders hears this; a Drunk Librarian's own seat still counts as one.
 if(wanted==='outsider'&&!lie&&!g.players.some(x=>ROLES[x.role].type==='outsider')){tell(g,p,'You learn: there are 0 Outsiders.');return;}
 let chosen=pick(candidates);
 if(lie||!chosen){chosen={target:pick(others),role:pick(roles)};audit(g,`${label(p.shown)}: impaired information`,`${chosen.target.name} / ${label(chosen.role)}`,'An arbitrary pairing is legal while impaired, or when no real match exists.');}
 const decoy=pick(others.filter(x=>x.id!==chosen.target.id));
 const pair=shuffle([chosen.target,decoy]);
 audit(g,`${label(p.shown)} initial pairing`,`${pair.map(x=>x.name).join(' / ')}: ${label(chosen.role)}`,'A legal actual or misregistering match is required unless the recipient is impaired.');
 tell(g,p,`One of ${pair[0].name} and ${pair[1].name} is the ${label(chosen.role)}.`);
}
function automatic(g,p,role){
 if(['washerwoman','librarian','investigator'].includes(role)){firstInfo(g,p);return;}
 if(role==='chef'){
  // Each seat registers once per reading, so one Recluse or Spy cannot count both ways.
  const seen=g.players.map(x=>alignment(g,x)),n=seen.filter((e,i)=>e&&seen[(i+1)%seen.length]).length;
  // False counts stay believable: k evil players can form at most k-1 neighboring pairs.
  tell(g,p,`You learn: ${numberInfo(g,p,n,g.players.filter(evil).length-1)} neighboring evil pair(s).`);
 }else if(role==='empath'){
  const living=live(g),i=living.indexOf(p);const neighbors=[living[(i+living.length-1)%living.length],living[(i+1)%living.length]];
  const n=neighbors.filter(x=>alignment(g,x)).length;tell(g,p,`You learn: ${numberInfo(g,p,n,Math.min(2,living.filter(evil).length))} evil living neighbor(s).`);
 }else if(role==='undertaker'){
  const target=player(g,g.executedDeath);if(target)tell(g,p,`The player who died by execution was the ${label(roleInfo(g,p,target))}.`);
 }else if(role==='spy'){
  const grim=g.players.map(x=>({name:x.name,role:x.role,shown:x.shown,alive:x.alive,poisoned:poisoned(g,x),redHerring:g.redHerring===x.id,protected:g.protection?.target===x.id,master:player(g,x.master)?.name||null,slayerUsed:x.slayerUsed,virginUsed:x.virginUsed}));
  if(impaired(g,p)){const a=pick(grim),b=pick(grim.filter(x=>x!==a));[a.role,b.role]=[b.role,a.role];audit(g,'Poisoned Spy grimoire','Two character labels exchanged','The Spy has no functioning ability while poisoned.');}
  tell(g,p,'Your Grimoire snapshot.',{grimoire:grim,bluffs:g.bluffs.map(label)});
 }
}
// Bad Moon Rising: everything below runs only when the table chose that script.
const MOON_FIRST=['sailor','courtier','godfather','devils_advocate','lunatic','pukka','grandmother','chambermaid'];
const MOON_OTHER=['sailor','courtier','innkeeper','gambler','devils_advocate','lunatic','exorcist','zombuul','pukka','shabaloth','po','assassin','godfather','gossip','professor','tinker','moonchild','chambermaid'];
const MOON_AUTO={1:['godfather','grandmother'],other:['gossip','tinker','moonchild']};
const MOON_DEMONS=['zombuul','pukka','shabaloth','po'];
function moonBag(g,forced){
 if(forced)return forced;
 let [t,o,m]=COUNTS[g.players.length];
 const minions=shuffle(moonType('minion')).slice(0,m);
 if(minions.includes('godfather')){const more=o===0||rand()<.5;o+=more?1:-1;t+=more?-1:1;audit(g,'Godfather setup',more?'One extra Outsider':'One fewer Outsider','The Godfather adds or removes one Outsider.');}
 return shuffle([...shuffle(moonType('townsfolk')).slice(0,t),...shuffle(moonType('outsider')).slice(0,o),...minions,pick(moonType('demon'))]);
}
// Brought back by the Professor or the Shabaloth: they regain their ability, even a once-per-game one already used,
// and a first-night ability is used again at once.
function revive(g,r){
 r.alive=true;r.ghost=true;r.abilityUsed=false;r.foolUsed=false;r.moonPending=false;g.risen=[...(g.risen||[]),r.id];
 if(['grandmother','godfather'].includes(r.role))moonAuto(g,r,r.role);
}
// The Storyteller never kills the Tinker when that would leave two alive and end the game.
const tinkerEndsGame=g=>g.players.filter(x=>x.alive||x.zombuulUp).length<=3;
const drunkUntil=(g,p,until,source)=>{g.drunks.push(source?{id:p.id,until,source}:{id:p.id,until});};
function nearestLiving(g,p){
 const seats=g.players,at=seats.indexOf(p),found=[];
 for(const step of [1,-1])for(let i=1;i<seats.length;i++){const x=seats[(at+step*i+seats.length*i)%seats.length];if(x.alive){found.push(x);break;}}
 return found;
}
function teaLadyGuards(g,p){
 return g.players.some(x=>x.role==='tea_lady'&&active(g,x)&&x.alive&&nearestLiving(g,x).includes(p)&&nearestLiving(g,x).every(n=>!evil(n)));
}
// The reason this death is prevented, or null. Night causes stay free of side effects so the Gossip can test targets.
function spared(g,p,cause,by){
 if(by.force)return null;
 if(p.role==='sailor'&&active(g,p))return 'Sailor';
 // The protection is the Innkeeper's ability, so it ends for both players if the Innkeeper is drunk, poisoned or dead.
 if(cause==='night'&&g.innkeep.includes(p.id)&&g.players.some(x=>x.role==='innkeeper'&&active(g,x)))return 'Innkeeper';
 if(teaLadyGuards(g,p))return 'Tea Lady';
 if(cause==='execution'){
  const source=player(g,g.advocate?.source);
  if(g.advocate?.target===p.id&&source?.role==='devils_advocate'&&active(g,source))return "Devil's Advocate";
  if(!evil(p)&&g.players.some(x=>x.role==='pacifist'&&active(g,x))&&rand()<.35&&!favorEvil(g))return 'Pacifist';
 }
 if(p.role==='fool'&&active(g,p)&&!p.foolUsed)return 'fool';
 return null;
}
function moonDeath(g,p,cause,by,wasActive){
 if(g.phase==='day'){g.diedToday=true;if(ROLES[p.role].type==='outsider')g.outsiderDied=true;}
 if(by.demon)g.players.filter(x=>x.role==='grandmother'&&x.grandchild===p.id&&active(g,x)).forEach(x=>kill(g,x,cause));
 // The Moonchild always chooses; whether it works depends on being sober and healthy tonight, not when they died.
 if(p.role==='moonchild'){p.moonPending=true;tell(g,p,g.settings.inPerson?'You died. Publicly choose a living player: tell the table, and the phone’s keeper records it. If they are good, they die tonight.':'You died. Publicly choose a living player: select their seat. If they are good, they die tonight.');}
 if(cause==='execution'){
  if(ROLES[p.role].type==='minion'&&g.players.some(x=>x.role==='minstrel'&&active(g,x)))g.players.filter(x=>x!==p&&x.role!=='minstrel').forEach(x=>drunkUntil(g,x,g.day+1));
  // Only an active Mastermind stops the game ending on the Demon's execution.
  if(isDemon(p)&&!g.players.some(x=>isDemon(x)&&(x.alive||x.zombuulUp))&&g.players.some(x=>x.role==='mastermind'&&active(g,x))){g.mastermindDay=g.day+1;audit(g,'Mastermind','One more day','The Demon died by execution with a Mastermind in play.');}
 }
}
function moonQueue(g){
 const first=g.day===1,auto=first?MOON_AUTO[1]:MOON_AUTO.other;
 return (first?MOON_FIRST:MOON_OTHER).flatMap(role=>role==='lunatic'?g.players.filter(p=>p.role==='lunatic').map(p=>({id:p.id,role:p.shown})):g.players.filter(p=>p.role===role).map(p=>({id:p.id,role,auto:auto.includes(role)})));
}
// What a player is asked for tonight, or null if they do not wake.
function moonPrompt(g,p,role){
 const later=g.day>1;
 if(role==='sailor')return {count:1,aliveOnly:true};
 if(role==='innkeeper')return later&&{count:2};
 if(role==='chambermaid')return {count:2,aliveOnly:true,notSelf:true};
 if(role==='exorcist')return later&&{count:1,notId:p.lastChoice||null};
 if(role==='gambler')return later&&{count:1,character:true};
 if(role==='courtier')return !p.abilityUsed&&{count:0,character:true,optional:true};
 // The Professor wakes every night until they use their ability, even with nobody dead yet (they can only decline).
 if(role==='professor')return later&&!p.abilityUsed&&{count:1,deadOnly:true,optional:true};
 if(role==='devils_advocate')return {count:1,aliveOnly:true,notId:p.lastChoice||null};
 if(role==='assassin')return later&&!p.abilityUsed&&{count:1,optional:true};
 if(role==='godfather')return g.outsiderDied&&{count:1};
 if(role==='pukka')return {count:1};
 if(role==='zombuul')return later&&!g.diedToday&&{count:1};
 if(role==='shabaloth')return later&&{count:2};
 // A charged Po must choose three players; it cannot choose nobody again.
 if(role==='po')return later&&{count:p.poCharged?3:1,optional:!p.poCharged};
 return null;
}
function moonAuto(g,p,role){
 if(role==='grandmother'){
  const child=pick(g.players.filter(x=>x!==p&&!evil(x)));p.grandchild=child.id;g.woke.push(p.id);
  const shown=impaired(g,p)?discretion(g,'Grandmother: impaired information',child.role,pick(moonType('townsfolk').filter(r=>r!==child.role&&r!=='grandmother'))):child.role;
  tell(g,p,`${child.name} is your grandchild, the ${label(shown)}.`);
 }else if(role==='godfather'){
  g.woke.push(p.id);
  let seen=g.players.filter(x=>ROLES[x.role].type==='outsider').map(x=>x.role);
  if(impaired(g,p))seen=discretion(g,'Godfather: impaired information',seen,shuffle(moonType('outsider')).slice(0,Math.max(1,seen.length)));
  tell(g,p,seen.length?`Outsiders in play: ${seen.map(label).join(', ')}.`:'There are no Outsiders in play.');
 }else if(role==='gossip'){
  const said=g.gossip;
  if(said?.by===p.id&&said.truth&&active(g,p)){
   // The Gossip should be able to tell the statement landed, so pick someone who will really die.
   const pool=live(g).filter(x=>x!==p&&!isDemon(x)&&!spared(g,x,'night',{})),good=pool.filter(x=>!evil(x)),info=good.filter(x=>INFO_ROLES.includes(x.role)),bad=pool.filter(evil);
   const target=favorEvil(g)?pick(info.length?info:good):pick(bad.length?bad:good);
   audit(g,'Gossip statement was true',target?.name||'Nobody could die',`Statement read as: ${said.reading}. Balance score ${pressure(g).toFixed(2)}.`);
   if(target)kill(g,target,'night');
  }else if(said?.by===p.id)audit(g,'Gossip statement',said.truth?'True, but the Gossip was impaired':'False',`Statement read as: ${said.reading}.`);
 }else if(role==='tinker'){
  if(active(g,p)&&!tinkerEndsGame(g)&&favorEvil(g)&&rand()<.12){audit(g,'Tinker','Died',`The Tinker might die at any time. Balance score ${pressure(g).toFixed(2)}.`);kill(g,p,'night');}
 }else if(role==='moonchild'){
  const target=player(g,g.moonTarget?.target);
  if(g.moonTarget?.by===p.id&&target?.alive&&g.moonTarget.good&&!impaired(g,p))kill(g,target,'night');
  if(g.moonTarget?.by===p.id)g.moonTarget=null;
 }
}
// The Po's charge follows its choices, as the ability reads, whether or not it is drunk or poisoned at the time.
function moonSkip(g,p,q){if(q.role==='po')p.poCharged=true;}
function moonResolve(g,p,q,targets,data){
 const real=p.role===q.role,t=targets[0];
 // The first player to choose a sober Goon is drunk before their ability resolves.
 const chosen=q.role==='courtier'&&data.character?g.players.filter(x=>x.role===data.character):targets;
 const goon=real&&!g.goonChosen&&chosen.find(x=>x.role==='goon'&&active(g,x));
 const soberBefore=real&&active(g,p);
 const chooseGoon=()=>{g.goonChosen=true;drunkUntil(g,p,g.day);goon.aligned=evil(p)?'evil':'good';audit(g,'Goon chosen',`${p.name} is drunk until dusk`,`${goon.name} joined their team.`);};
 // A Shabaloth or Po attacks in the order chosen, so only attacks from the Goon onward fail.
 const inOrder=['shabaloth','po'].includes(q.role);
 if(goon&&!(inOrder&&active(g,p)))chooseGoon();
 const on=real&&active(g,p);
 p.lastChoice=t?.id;
 if(p.role==='lunatic'){const demon=g.players.find(isDemon);if(demon&&(demon.alive||demon.zombuulUp)&&!impaired(g,p))tell(g,demon,`The Lunatic chose: ${targets.map(x=>x.name).join(', ')}.`);}
 if(['courtier','professor','assassin'].includes(q.role))p.abilityUsed=true;
 const demonKill=x=>kill(g,x,'night',false,{demon:true});
 const attackInOrder=()=>{for(const x of targets){if(x===goon)chooseGoon();if(!active(g,p)||g.phase!=='night')return;demonKill(x);}};
 switch(q.role){
  case 'sailor':if(on){
   const helpEvil=favorEvil(g),drunk=t===p||!evil(t)===helpEvil?(t===p?p:t):p;
   drunkUntil(g,drunk,g.day);audit(g,'Sailor',`${drunk.name} is drunk`,`Balance score ${pressure(g).toFixed(2)}.`);}break;
  case 'innkeeper':if(on){
   g.innkeep=targets.map(x=>x.id);
   const [good,other]=[targets.filter(x=>!evil(x)),targets.filter(evil)];
   // An Innkeeper who protects themself is the likely one to get drunk, which undoes the protection.
   const drunk=favorEvil(g)?(targets.includes(p)?p:pick(good.length?good:targets)):pick(other.length?other:targets);
   drunkUntil(g,drunk,g.day);audit(g,'Innkeeper',`${drunk.name} is drunk`,`Balance score ${pressure(g).toFixed(2)}.`);}break;
  case 'chambermaid':{
   const n=targets.filter(x=>g.woke.includes(x.id)).length;
   tell(g,p,`${targets.map(x=>x.name).join(' + ')}: ${impaired(g,p)?discretion(g,'Chambermaid: impaired information',n,pick([0,1,2].filter(x=>x!==n))):n} woke tonight.`);break;}
  case 'exorcist':if(on&&isDemon(t)&&(t.alive||t.zombuulUp)){g.exorcised=t.id;tell(g,t,`The Exorcist is ${p.name}. You do not wake tonight.`);}break;
  case 'gambler':if(on&&t.role!==data.character)kill(g,p,'night');break;
  case 'courtier':if(on)g.players.filter(x=>x.role===data.character).forEach(x=>drunkUntil(g,x,g.day+2,p.id));break;
  case 'professor':if(on&&!t.alive&&ROLES[t.role].type==='townsfolk')revive(g,t);break;
  case 'devils_advocate':if(on)g.advocate={source:p.id,target:t.id};break;
  // The Goon makes the Assassin drunk, but the Assassin's kill still lands on them.
  case 'assassin':if(on||(soberBefore&&t===goon))kill(g,t,'night',false,{force:true});break;
  case 'godfather':if(on)kill(g,t,'night');break;
  case 'zombuul':if(on)demonKill(t);break;
  // The previous victim dies while still poisoned, so their own ability cannot save them.
  case 'pukka':if(on){const earlier=player(g,g.poison?.target);if(earlier)demonKill(earlier);g.poison={source:p.id,target:t.id};}break;
  case 'shabaloth':if(on){
   const back=(p.lastChosen||[]).map(id=>player(g,id)).filter(x=>x&&!x.alive);
   attackInOrder();p.lastChosen=targets.map(x=>x.id);
   if(g.phase==='night'&&active(g,p)&&back.length&&!favorEvil(g)&&rand()<.3){const r=pick(back);revive(g,r);audit(g,'Shabaloth regurgitation',r.name,'A dead player chosen last night might come back.');}}break;
  // Choosing players spends the charge even when the ability fails (drunk or poisoned): the Po did not choose nobody.
  case 'po':p.poCharged=false;if(on)attackInOrder();break;
  case 'moonchild':p.moonPending=false;log(g,`${p.name} is the Moonchild and chooses ${t.name}.`);if(t.alive&&!evil(t)&&!impaired(g,p))kill(g,t,'night');break;
 }
 if(q.role!=='chambermaid')tell(g,p,`Your choice: ${[...targets.map(x=>x.name),...(data.character?[label(data.character)]:[])].join(', ')}.`);
}
export function beginNight(g){
 g.phase='night';g.day++;g.deadline=null;g.dawnAt=null;g.paused=false;if(!moon(g))g.poison=null;g.protection=null;g.nightDeaths=[];g.pending=null;g.ready=[];
 g.drunks=g.drunks.filter(d=>g.day<=d.until);g.woke=[];g.innkeep=[];g.exorcised=null;g.advocate=null;g.goonChosen=false;g.risen=[];g.tinkerAt=null;
 g.players.forEach(p=>{p.ready=false;p.nominated=false;p.nominator=false;p.publicAlive=p.alive;});
 const order=g.day===1?['poisoner','washerwoman','librarian','investigator','chef','empath','fortune_teller','butler','spy']:['poisoner','monk','imp','undertaker','empath','fortune_teller','butler','spy'];
 g.queue=moon(g)?moonQueue(g):order.flatMap(role=>g.players.filter(p=>p.shown===role).map(p=>({id:p.id,role})));
 log(g,`Night ${g.day} falls.`);advanceNight(g);
}
export function advanceNight(g){
 while(g.phase==='night'&&!g.pending&&g.queue.length&&moon(g)){
  const item=g.queue.shift(),p=player(g,item.id);
  if(!p)continue;
  // An executed Moonchild has had no daylight to choose in; someone who died tonight only learns at dawn.
  if(item.role==='moonchild'&&p.moonPending&&!g.nightDeaths.includes(p.id)){g.pending={id:p.id,role:'moonchild',key:crypto.randomUUID(),count:1,aliveOnly:true,opened:Date.now()};continue;}
  if(item.auto){moonAuto(g,p,item.role);continue;}
  // An exorcised Pukka poisons nobody, but the player it poisoned last night still dies and becomes healthy.
  if(g.exorcised===p.id&&p.role==='pukka'&&active(g,p)&&g.poison?.source===p.id){const earlier=player(g,g.poison.target);g.poison=null;if(earlier)kill(g,earlier,'night',false,{demon:true});}
  if(!(p.alive||p.zombuulUp)||g.exorcised===p.id||g.mastermindDay&&isDemon(p))continue;
  const prompt=moonPrompt(g,p,item.role);
  if(!prompt)continue;
  // Late in a game there may be too few legal targets; waiting on an impossible choice would freeze the night.
  if(!prompt.optional&&prompt.count>g.players.filter(x=>(!prompt.notSelf||x!==p)&&(!prompt.aliveOnly||x.publicAlive)&&(!prompt.deadOnly||!x.publicAlive)&&x.id!==prompt.notId).length)continue;
  g.woke.push(p.id);g.pending={id:item.id,role:item.role,key:crypto.randomUUID(),...prompt,opened:Date.now()};
 }
 while(g.phase==='night'&&!g.pending&&g.queue.length&&!moon(g)){
  const item=g.queue.shift(),p=player(g,item.id);if(!p||(p.shown!==item.role)||(!p.alive&&!item.deathTrigger))continue;
  if(['poisoner','monk','imp','fortune_teller','butler','ravenkeeper'].includes(item.role)){
   g.pending={...item,key:crypto.randomUUID(),count:item.role==='fortune_teller'?2:1,notSelf:['monk','butler'].includes(item.role),opened:Date.now()};
  }else automatic(g,p,item.role);
 }
 // Dawn always comes 5–15 seconds after the last choice, even on a night when nobody woke,
 // so how long a night lasts says nothing about who is in play.
 if(g.phase==='night'&&!g.pending&&!g.queue.length&&!g.dawnAt)g.dawnAt=Date.now()+DAWN_MIN+rand()*DAWN_SPREAD;
}
const DAWN_MIN=5000,DAWN_SPREAD=10000;
export const NIGHT_SECONDS=30;
function dawn(g){
  g.dawnAt=null;g.phase='day';g.protection=null;g.players.forEach(p=>p.publicAlive=p.alive);g.ballots=[];g.nomination=null;g.executedDeath=null;g.executionOccurred=false;g.deadline=Date.now()+g.settings.daySeconds*1000;
  g.diedToday=false;g.outsiderDied=false;g.gossip=null;
  // A Tinker might die at any time, so the Storyteller may also pick a moment during the day.
  g.tinkerAt=moon(g)&&g.players.some(p=>p.role==='tinker'&&active(g,p))&&favorEvil(g)&&rand()<.12?Date.now()+rand()*g.settings.daySeconds*1000:null;
  log(g,g.nightDeaths.length?`Dawn breaks. ${g.nightDeaths.map(id=>player(g,id).name).join(', ')} died in the night.`:'Dawn breaks. Nobody died in the night.');
  const back=(g.risen||[]).filter(id=>player(g,id)?.alive).map(id=>player(g,id).name);
  if(back.length)log(g,`${back.join(', ')} has returned to life.`);
}
// A night prompt's 30 seconds start when its player's screen first receives it,
// so a slow or background tab is never skipped before the prompt even reaches it.
export function seen(g,session,now=Date.now()){
 const q=g.pending;if(g.phase!=='night'||!q||q.deadline)return false;
 if(player(g,q.id)?.session!==session)return false;
 q.deadline=now+NIGHT_SECONDS*1000;return true;
}
const KILLERS=['imp','zombuul','pukka','shabaloth','po','godfather'];
// Nobody chose in time, or the player is offline. Where the rules allow doing nothing, nothing happens
// (a blind Gambler guess would only kill them); otherwise the Storyteller picks a random legal target.
// An attacking Demon never picks itself, so a missed turn cannot pass the Demon on to a Minion.
function autoChoose(g,p,q){
 // In person there is no clock: a choice that was never made, or no longer fits, falls to the Storyteller.
 const late=g.settings.inPerson?'You had no choice that still worked tonight':'You did not choose in time';
 const legal=g.players.filter(x=>(!q.notSelf||x!==p)&&(!q.aliveOnly||x.publicAlive)&&(!q.deadOnly||!x.publicAlive)&&x.id!==q.notId);
 if(q.count===0||q.role==='gambler'||(q.optional&&!KILLERS.includes(q.role))||legal.length<q.count){
  tell(g,p,`${late}, so you used no ability tonight.`);nightChoice(g,p,{key:q.key,skip:true},true);return;
 }
 const living=legal.filter(x=>x.publicAlive&&x!==p),prefer=KILLERS.includes(q.role)?living.filter(x=>!evil(x)):living;
 const pool=prefer.length>=q.count?prefer:living.length>=q.count?living:legal;
 tell(g,p,`${late}, so the Storyteller chose for you.`);
 nightChoice(g,p,{key:q.key,targets:shuffle(pool).slice(0,q.count).map(x=>x.id)},true);
}
function nightTick(g,now,away){
 let changed=false;
 // One overdue choice can open the next prompt for someone who is offline too, so keep settling.
 for(let n=0;n<40&&g.phase==='night';n++){
  const q=g.pending;
  if(q){
   if(!(away.has(q.id)||(q.deadline&&now>=q.deadline)))break;
   try{autoChoose(g,player(g,q.id),q);}catch{if(g.pending===q){g.pending=null;advanceNight(g);}}
   changed=true;continue;
  }
  if(g.dawnAt&&now>=g.dawnAt){dawn(g);changed=true;}
  break;
 }
 return changed;
}
// `auto` comes only from the server's own timeout, never from a player's request.
function nightChoice(g,p,data,auto=false){
 const q=g.pending;assert(q?.id===p.id&&q.key===data.key,'That night action is no longer waiting.');
 if(data.skip&&(auto||moon(g)&&q.optional)){g.pending=null;record(g,p,q,[],data,auto);if(moon(g))moonSkip(g,p,q);advanceNight(g);return;}
 assert(Array.isArray(data.targets)&&data.targets.length===q.count&&new Set(data.targets).size===q.count,'Choose the required number of different players.');
 const targets=data.targets.map(id=>player(g,id));assert(targets.every(Boolean),'Choose seated players.');assert(!q.notSelf||targets.every(x=>x.id!==p.id),'Choose another player.');
 if(moon(g)){
  // Validate against who the town believes is alive, so a choice cannot reveal tonight's deaths.
  assert(!q.aliveOnly||targets.every(x=>x.publicAlive),'Choose a living player.');
  assert(!q.deadOnly||targets.every(x=>!x.publicAlive),'Choose a dead player.');
  assert(!q.notId||targets.every(x=>x.id!==q.notId),'Choose someone different from last night.');
  assert(!q.character||ROLES[data.character]?.script==='bmr','Choose a character from this script.');
  g.pending=null;record(g,p,q,targets,data,auto);moonResolve(g,p,q,targets,data);advanceNight(g);return;
 }
 const t=targets[0];g.pending=null;record(g,p,q,targets,data,auto);
 if(q.role==='poisoner'&&active(g,p))g.poison={source:p.id,target:t.id};
 if(q.role==='monk'&&active(g,p))g.protection={source:p.id,target:t.id};
 if(q.role==='imp')attack(g,p,t);
 if(q.role==='butler')p.master=t.id;
 if(q.role==='fortune_teller'){
  let yes=targets.some(x=>x.role==='imp'||x.id===g.redHerring);
  if(!yes&&targets.some(x=>x.role==='recluse'&&!impaired(g,x)))yes=discretion(g,'Recluse Demon registration',false,true);
  if(impaired(g,p))yes=discretion(g,'Fortune Teller: impaired information',yes,!yes);
  tell(g,p,`${targets.map(x=>x.name).join(' + ')}: ${yes?'YES':'NO'}.`);
 }
 if(q.role==='ravenkeeper')tell(g,p,`${t.name} is the ${label(roleInfo(g,p,t))}.`);
 if(['poisoner','monk','imp','butler'].includes(q.role))tell(g,p,`Your choice: ${t.name}.`);
 advanceNight(g);
}
function execute(g,target){
 g.executionOccurred=true;g.executedDeath=null;log(g,`${target.name} is executed.`);
 const lastDay=moon(g)&&g.mastermindDay===g.day;
 const died=kill(g,target,'execution');
 if(moon(g)&&!died&&target.alive)log(g,`${target.name} does not die.`);
 if(lastDay){win(g,evil(target)?'good':'evil',`The Mastermind's extra day: ${target.name} was executed and their team loses.`);return;}
 if(g.phase!=='ended')beginNight(g);
}
export function endDay(g){
 if(g.phase!=='day'||g.nomination)return;
 const max=Math.max(0,...g.ballots.map(b=>b.count));const best=g.ballots.filter(b=>b.count===max&&b.qualified);
 if(best.length===1){execute(g,player(g,best[0].target));return;}
 log(g,'The day ends without an execution.');
 if(moon(g)&&g.mastermindDay===g.day){win(g,'good',"The Mastermind's extra day ended with no execution.");return;}
 // Mayor checks the concluding day before Poisoner's effect expires for the next night.
 if(live(g).length===3&&g.players.some(p=>p.role==='mayor'&&active(g,p))){win(g,'good','The Mayor survived to dusk with three alive and no execution.');return;}
 g.executedDeath=null;beginNight(g);
}
function finishVote(g){
 const n=g.nomination;let count=0;const votes=[];
 for(let i=1;i<=g.players.length;i++){
  const p=g.players[(g.players.findIndex(x=>x.id===n.target)+i)%g.players.length];
  // A Butler's hand only counts alongside their master's.
  const master=p.role==='butler'&&player(g,p.master);
  const yes=!!n.hands[p.id]&&(p.alive||p.ghost)&&(p.role!=='butler'||!!(master&&n.hands[master.id]&&(master.alive||master.ghost||votes.some(v=>v.id===master.id&&v.yes))));
  if(yes){count++;if(!p.alive)p.ghost=false;}
  votes.push({id:p.id,yes});
 }
 const qualified=count>=Math.ceil(live(g).length/2);
 g.ballots.push({target:n.target,count,qualified,votes,day:g.day});
 log(g,`${player(g,n.target).name}: ${count} vote${count===1?'':'s'}${qualified?'':' — below the execution threshold'}.`);
 g.nomination=null;g.deadline=Date.now()+Math.max(30000,n.remaining);
}
// Offline players count as ready, but someone still at the table has to be the one waiting on dusk.
function allReady(g,away){
 const here=live(g).filter(x=>!away.has(x.id));
 return here.length>0&&here.every(x=>x.ready);
}
// `away` holds the ids of players the server sees as offline; it never enters the saved game.
const PROPOSALS={lobby:'end the game and go back to the lobby',reveal:'end the game and reveal every character'};
// A majority of the players who are online decides. It fails as soon as a majority can no longer be reached, or after a minute.
function settleProposal(g,now,away){
 const v=g.proposal,voters=g.players.filter(x=>!away.has(x.id)),need=Math.floor(voters.length/2)+1;
 const yes=voters.filter(x=>v.votes[x.id]===true).length,no=voters.filter(x=>v.votes[x.id]===false).length;
 if(yes>=need){g.proposal=null;if(v.kind==='lobby')rematch(g);else callGame(g);return true;}
 if(voters.length-no<need||now>=v.deadline){g.proposal=null;log(g,`The vote to ${PROPOSALS[v.kind]} did not pass.`);return true;}
 return false;
}
export function tick(g,now=Date.now(),away=new Set()){
 if(g.proposal&&settleProposal(g,now,away))return true;
 if(g.phase==='night')return nightTick(g,now,away);
 if(g.paused||g.phase!=='day')return false;
 if(g.tinkerAt&&now>=g.tinkerAt){
  g.tinkerAt=null;
  const p=g.players.find(x=>x.role==='tinker'&&active(g,x));
  if(p&&!tinkerEndsGame(g)){if(!spared(g,p,'day',{}))log(g,`${p.name} dies.`);audit(g,'Tinker','Chosen to die during the day',`The Tinker might die at any time. Balance score ${pressure(g).toFixed(2)}.`);kill(g,p,'day');return true;}
 }
 // In person the table sets its own pace: votes and days end when the phone's keeper says so.
 if(g.settings.inPerson)return false;
 if(g.nomination&&now>=g.nomination.deadline){finishVote(g);return true;}
 if(!g.nomination&&g.deadline&&now>=g.deadline){endDay(g);return true;}
 // Someone dropping offline can be the last thing the ready table was waiting for.
 if(!g.nomination&&away.size&&allReady(g,away)){endDay(g);return true;}return false;
}
export function act(g,session,data,away=new Set()){
 const p=g.players.find(x=>x.session===session);
 if(!p){
  const s=g.spectators?.find(x=>x.session===session);assert(s,'Join this room first.');
  assert(data.type==='leave','Spectators can watch, but not take part.');
  g.spectators=g.spectators.filter(x=>x!==s);return;
 }
 const t=player(g,data.target);
 if(data.type==='chat'){
  assert(g.phase!=='night','The town is asleep. Save your conversations for dawn.');
  const text=String(data.text||'').trim();assert(text.length>0&&text.length<=1000,'Write 1–1000 characters.');
  assert(Date.now()-(p.lastMessage||0)>750,'Please wait a moment before sending again.');
  if(data.group)assert(g.groups.find(c=>c.id===data.group)?.members.includes(p.id),'You are not in that group.');
  else if(data.to)assert(player(g,data.to),'Choose a seated player.');
  if(data.statement){
   assert(moon(g)&&g.phase==='day'&&!g.paused,'Statements can only be made during an active day.');
   assert(!data.to&&!data.group,'A statement must be made in the Town square.');
   assert(p.alive,'Only living players can make a statement.');
   assert(p.statementDay!==g.day,'You have already made a statement today.');
   // Every statement is held to the same standard, so a bluffer's looks just like the Gossip's.
   const read=readStatement(text,g,p,{evil,impaired:x=>impaired(g,x),poisoned:x=>poisoned(g,x)});
   assert(read,'The Storyteller must be able to tell whether a statement is true or false. Try something definite, like "Ana is evil", "the Demon sits next to Bo" or "there are two Outsiders".');
   p.statementDay=g.day;
   if(p.role==='gossip')g.gossip={by:p.id,reading:read.reading,truth:read.truth};
  }
  // cid lets the sender match this message to the copy already showing on their screen.
  g.messages.push({id:crypto.randomUUID(),cid:typeof data.cid==='string'?data.cid.slice(0,40):null,from:p.id,to:data.group?null:data.to||null,group:data.group||null,statement:!!data.statement,text,at:Date.now()});g.messages=g.messages.slice(-500);p.lastMessage=Date.now();return;
 }
 if(data.type==='group'){
  assert(g.phase!=='night','The town is asleep. Save your conversations for dawn.');
  const title=String(data.title||'').trim();assert(title.length>0&&title.length<=30,'Name the group in 1–30 characters.');
  assert(Array.isArray(data.members),'Choose who to invite.');
  const members=[...new Set([p.id,...data.members])];assert(members.length>=3,'A group needs at least two other players. Use a whisper for one.');assert(members.every(id=>player(g,id)),'Choose seated players.');
  assert(g.groups.length<40,'This table has too many groups.');
  g.groups.push({id:crypto.randomUUID(),title,members});return;
 }
 if(data.type==='group_leave'){
  const c=g.groups.find(x=>x.id===data.group);assert(c?.members.includes(p.id),'You are not in that group.');
  c.members=c.members.filter(id=>id!==p.id);g.groups=g.groups.filter(x=>x.members.length);return;
 }
 if(data.type==='leave'){assert(g.phase==='lobby','Keep your seat during a game. You can reconnect in this browser.');unseat(g,p);return;}
 if(data.type==='kick'){assert(g.phase==='lobby'&&p.id===g.host,'Only the host can remove players, and only in the lobby.');assert(t&&t.id!==p.id,'Choose another seated player.');unseat(g,t);return;}
 if(data.type==='hide_avatar'){assert(p.id===g.host,'Only the host can hide a picture.');assert(t?.avatar,'That player has no picture.');t.avatarHidden=!t.avatarHidden;return;}
 if(data.type==='rematch'){assert(p.id===g.host,'Only the host can start a new game.');assert(g.phase==='ended','To end a game early, call a vote. A majority of the table has to agree.');rematch(g);return;}
 if(data.type==='propose'){
  assert(['day','night'].includes(g.phase),'You can only call this vote while a game is being played.');
  assert(PROPOSALS[data.kind],'Choose what to vote on.');assert(!g.proposal,'A vote to end the game is already open.');
  assert(!p.proposedAt||Date.now()-p.proposedAt>120000,'You called a vote recently. Try again in a couple of minutes.');
  p.proposedAt=Date.now();g.proposal={id:crypto.randomUUID(),kind:data.kind,by:p.id,votes:{[p.id]:true},deadline:Date.now()+60000};
  log(g,`${p.name} asks the table to ${PROPOSALS[data.kind]}. A majority has a minute to agree.`);
  settleProposal(g,Date.now(),away);return;
 }
 if(data.type==='proposal_vote'){
  assert(g.proposal&&g.proposal.id===data.proposal,'That vote has ended.');
  g.proposal.votes[p.id]=!!data.yes;settleProposal(g,Date.now(),away);return;
 }
 if(data.type==='settings'){assert(g.phase==='lobby'&&p.id===g.host,'Only the host can set lobby options.');assert([120,180,240,360,600].includes(data.daySeconds),'Choose a supported day duration.');assert(data.script===undefined||['tb','bmr'].includes(data.script),'Choose a supported game mode.');g.settings.daySeconds=data.daySeconds;if(data.script)g.settings.script=data.script;return;}
 if(data.type==='start'){assert(g.phase==='lobby'&&p.id===g.host,'Only the host can start from the lobby.');start(g);return;}
 if(data.type==='pause'){
  assert(p.id===g.host&&g.phase==='day','Only the host can pause daytime.');
  if(!g.paused){g.paused=true;g.pausedAt=Date.now();}else{const delta=Date.now()-g.pausedAt;g.paused=false;if(g.deadline)g.deadline+=delta;if(g.nomination)g.nomination.deadline+=delta;if(g.tinkerAt)g.tinkerAt+=delta;}return;
 }
 if(data.type==='night'){assert(g.phase==='night','It is not night.');nightChoice(g,p,data);return;}
 assert(g.phase==='day'&&!g.paused,'Wait for an active day.');
 if(data.type==='claim'){assert(data.role===''||ROLES[data.role]?.script===g.settings.script,'Choose a script character.');p.claim=data.role;return;}
 if(data.type==='moonchild'){
  assert(t?.alive,'Choose a living player.');
  // In person anyone can claim this out loud, and a claim that does nothing reads exactly like one that works.
  if(!p.moonPending&&g.settings.inPerson&&!p.alive){log(g,`${p.name} is the Moonchild and chooses ${t.name}.`);return;}
  assert(p.moonPending,'You have no Moonchild choice to make.');
  p.moonPending=false;g.moonTarget={by:p.id,target:t.id,good:!evil(t)};log(g,`${p.name} is the Moonchild and chooses ${t.name}.`);return;
 }
 if(data.type==='ready'){
  assert(!g.nomination,'Finish the current vote first.');p.ready=!p.ready;
  if(allReady(g,away))endDay(g);return;
 }
 if(data.type==='nominate'){
  assert(!g.nomination,'A nomination is already in progress.');assert(p.alive&&!p.nominator,'You can nominate once per day while alive.');assert(t&&!t.nominated,'That player has already been nominated today.');
  p.nominator=true;t.nominated=true;g.players.forEach(x=>x.ready=false);
  log(g,`${p.name} nominates ${t.name}.`);
  if(t.shown==='virgin'&&t.alive&&!t.virginUsed){
   t.virginUsed=true;let townsfolk=ROLES[p.role].type==='townsfolk';
   // Registering as Townsfolk executes the Spy, so the evil-favoring choice is to not register.
   if(p.role==='spy'&&!impaired(g,p))townsfolk=discretion(g,'Spy registration to Virgin',true,false);
   if(t.role==='virgin'&&active(g,t)&&townsfolk){execute(g,p);return;}
  }
  g.nomination={id:crypto.randomUUID(),target:t.id,by:p.id,hands:{},deadline:Date.now()+g.settings.voteSeconds*1000,remaining:Math.max(0,g.deadline-Date.now())};return;
 }
 if(data.type==='vote'){
  assert(g.nomination?.id===data.nomination,'This vote has ended.');assert(p.alive||p.ghost,'Your ghost vote has been spent.');
  // All votes are public raised hands until the count, so the Butler can follow a master.
  // The Butler's hand can only go up while the master's is up, and comes down with it. This holds even for a
  // poisoned Butler: letting them vote freely would tell them they are poisoned.
  if(data.yes&&p.role==='butler')assert(p.master&&g.nomination.hands[p.master],'As the Butler, you can only raise your hand while your master’s hand is up.');
  g.nomination.hands[p.id]=!!data.yes;
  if(!data.yes)g.players.filter(x=>x.role==='butler'&&x.master===p.id).forEach(x=>{g.nomination.hands[x.id]=false;});
  return;
 }
 if(data.type==='slayer'){
  assert(!moon(g),'There is no Slayer in this game mode.');assert(!g.nomination,'Use a Slayer claim between nominations.');assert(t,'Choose a seated player.');assert(!p.slayerUsed,'You have already made your public Slayer shot.');
  p.slayerUsed=true;log(g,`${p.name} claims Slayer and shoots ${t.name}.`);
  let demon=t.role==='imp';if(t.role==='recluse'&&!impaired(g,t))demon=discretion(g,'Recluse registration to Slayer',false,true);
  if(p.role==='slayer'&&active(g,p)&&demon&&t.alive){log(g,`${t.name} dies.`);kill(g,t,'slayer');}else log(g,'Nothing happens.');return;
 }
 throw new Error('Unknown action.');
}
// The whole game in order, for the end screen: what everyone chose at night, what the Storyteller told each of them,
// the Storyteller's own calls, and the public events. Whispers and private groups stay private, even now.
function timeline(g){
 const name=id=>player(g,id)?.name||'Former player';
 const rows=[
  ...g.events.map(e=>({kind:'event',day:e.day,phase:e.phase,n:e.n||0,at:e.at,text:e.text})),
  ...g.decisions.map(d=>({kind:'storyteller',day:d.day,phase:d.phase,n:d.n||0,at:d.at,text:`${d.basis}: ${String(d.result)}`})),
  ...(g.choices||[]).map(c=>({kind:'choice',day:c.day,phase:'night',n:c.n,at:c.at,by:name(c.by),role:c.role,real:c.real,state:c.state,targets:c.targets.map(name),character:c.character,skip:c.skip,auto:c.auto})),
  ...g.players.flatMap(p=>p.inbox.filter(i=>!/^Your choice:/.test(i.text)).map(i=>({kind:'told',day:i.day,phase:i.phase,n:i.n||0,at:i.at,to:p.name,text:i.text}))),
 ];
 return rows.sort((a,b)=>a.n-b.n);
}
export function view(g,session){
 const me=g.players.find(p=>p.session===session),watcher=!me&&g.spectators?.find(s=>s.session===session);
 assert(me||watcher,'Join this room first.');
 const ended=g.phase==='ended';
 const groups=me?g.groups.filter(c=>c.members.includes(me.id)):[];
 return {code:g.code,round:g.round,interrupted:g.interrupted,host:g.host,phase:g.phase,day:g.day,settings:g.settings,paused:g.paused,deadline:g.deadline,now:Date.now(),winner:g.winner,reason:g.reason,called:!!g.called,
 players:g.players.map(p=>({id:p.id,name:p.name,account:p.account||null,look:p.look||null,avatar:p.avatarHidden?null:p.avatar||null,pictured:!!p.avatar,avatarHidden:!!p.avatarHidden,alive:g.phase==='night'?p.publicAlive:p.alive,ghost:p.ghost,claim:p.claim,ready:p.ready,nominated:p.nominated,nominator:p.nominator,...(ended?{role:p.role,initialRole:p.initialRole,shown:p.initialShown,evil:evil(p)}: {})})),
 spectators:(g.spectators||[]).map(s=>s.name),
 me:me?{id:me.id,role:me.shown,slayerUsed:me.slayerUsed,master:me.master,inbox:me.inbox,moonPending:!!me.moonPending,statementUsed:me.statementDay===g.day}
  :{id:watcher.id,name:watcher.name,spectator:true,role:null,slayerUsed:true,master:null,inbox:[],moonPending:false,statementUsed:true},
 // Night deaths stay hidden until dawn, when the same names are announced publicly.
 nightDeaths:g.phase==='day'?g.nightDeaths:[],pending:me&&g.pending?.id===me.id?g.pending:null,events:g.events,flair:g.flair||[],ballots:g.ballots,nomination:g.nomination?{id:g.nomination.id,target:g.nomination.target,by:g.nomination.by,hands:g.nomination.hands,deadline:g.nomination.deadline}:null,
 proposal:g.proposal?{id:g.proposal.id,kind:g.proposal.kind,by:g.proposal.by,votes:g.proposal.votes,deadline:g.proposal.deadline}:null,
 groups,messages:g.messages.filter(m=>m.group?groups.some(c=>c.id===m.group):!m.to||(me&&(m.from===me.id||m.to===me.id))),
 ...(ended?{decisions:g.decisions,redHerring:player(g,g.redHerring)?.name,bluffs:g.bluffs.map(label),timeline:timeline(g)}:{})};
}

// In-person games: one phone, passed round the table. Nobody is the Storyteller, so this engine is, exactly as online.
// At dusk the phone goes round once and every player makes tonight's choice in advance (or taps a player for show);
// then the whole night is worked out in the usual order, and the phone goes round again with what each player learned.
export function inPersonGame(names,script='tb'){
 const g=newGame('INPERSON',names[0],'seat0');names.slice(1).forEach((n,i)=>join(g,n,`seat${i+1}`));
 Object.assign(g.settings,{script,inPerson:true,daySeconds:900});return g;
}
// What each player will be asked tonight, by player id. A Ravenkeeper is asked in advance, in case they die.
export function nightPlan(g){
 const plan={};
 const items=[...(g.pending?[g.pending]:[]),...g.queue];
 for(const item of items){
  const p=player(g,item.id);if(!p||plan[p.id])continue;
  if(item.key){plan[p.id]=prompt(item);continue;}
  if(moon(g)){
   if(item.role==='moonchild'&&p.moonPending&&!g.nightDeaths.includes(p.id)){plan[p.id]={role:'moonchild',count:1,aliveOnly:true};continue;}
   if(item.auto||!(p.alive||p.zombuulUp))continue;
   const q=moonPrompt(g,p,item.role);if(q)plan[p.id]={role:item.role,...q};
  }else if(p.alive&&p.shown===item.role&&['poisoner','monk','imp','fortune_teller','butler'].includes(item.role))
   plan[p.id]={role:item.role,count:item.role==='fortune_teller'?2:1,notSelf:['monk','butler'].includes(item.role)};
 }
 if(!moon(g)&&g.day>1)g.players.filter(p=>p.alive&&p.shown==='ravenkeeper'&&!plan[p.id]).forEach(p=>{plan[p.id]={role:'ravenkeeper',count:1,ifDies:true};});
 return plan;
}
const prompt=({role,count,notSelf,aliveOnly,deadOnly,notId,optional,character})=>({role,count,notSelf,aliveOnly,deadOnly,notId,optional,character});
// Work out the whole night from the choices collected at dusk ({[player id]:{role,targets,character,skip}}), then dawn.
export function resolveNight(g,choices){
 for(let n=0;n<80&&g.phase==='night'&&g.pending;n++){
  const q=g.pending,p=player(g,q.id),c=choices[p.id];
  try{
   assert(c&&c.role===q.role,'No choice.');
   nightChoice(g,p,c.skip?{key:q.key,skip:true}:{key:q.key,targets:c.targets||[],character:c.character});
  }catch{
   if(g.pending!==q)continue;
   try{autoChoose(g,p,q);}catch{if(g.pending===q){g.pending=null;advanceNight(g);}}
  }
 }
 if(g.phase==='night'&&!g.pending)dawn(g);
}
// The phone's keeper records a vote: the players whose hands went up, then the count.
export function countVote(g,hands){
 assert(g.phase==='day'&&g.nomination,'There is no vote to count.');
 g.nomination.hands=Object.fromEntries(hands.filter(id=>{const p=player(g,id);return p&&(p.alive||p.ghost);}).map(id=>[id,true]));
 finishVote(g);
}
// The table stops early: nobody wins and every character is shown.
export function stopEarly(g){if(['day','night'].includes(g.phase))callGame(g);}
