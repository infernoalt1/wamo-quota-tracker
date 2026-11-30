'use client';
// In-person games where the phone is the Storyteller. One player keeps the phone: they enter everyone clockwise from
// themselves, and record nominations and votes in the open. At night the phone goes round the circle twice. At dusk
// everyone makes tonight's choice (anyone with nothing to do taps a player anyway, so nobody watching can tell), and at
// dawn everyone reads what they learned. The engine is the same Storyteller as online, running entirely on this phone.
import {useEffect,useState} from 'react';
import {ArrowRight,Check,Eye,EyeOff,Flag,Gavel,Hand,Megaphone,Moon,RotateCcw,Skull,Sun,Target,X} from 'lucide-react';
import {ROLES,SCRIPTS} from '../lib/characters.mjs';
import {inPersonGame,start,nightPlan,resolveNight,countVote,stopEarly,act,endDay,tick,view} from '../lib/engine.mjs';

// Every private turn lasts at least this long, so how long someone holds the phone says nothing about their character.
const HOLD=5;
const PROMPTS={poisoner:'Choose a player to poison tonight.',monk:'Choose another player to protect from the Demon tonight.',imp:'Choose a player to attack tonight.',fortune_teller:'Choose two players. You’ll learn if either is the Demon.',butler:'Choose another player as your master. Tomorrow you may only vote if they vote.',ravenkeeper:'If you die tonight, you learn one player’s character. Choose them now, just in case.',sailor:'Choose a living player. Either you or they will be drunk until dusk.',innkeeper:'Choose two players who can’t die tonight.',chambermaid:'Choose two other living players. You’ll learn how many of them woke tonight.',exorcist:'Choose a player to exorcise.',gambler:'Choose a player and guess their character. If you’re wrong, you die.',courtier:'You may choose a character to make drunk for three days.',professor:'You may choose a dead player to bring back.',devils_advocate:'Choose a living player to save from execution tomorrow.',assassin:'You may choose a player to assassinate.',godfather:'An Outsider died today. Choose a player to kill.',zombuul:'Choose a player to kill.',pukka:'Choose a player to poison. Last night’s choice dies.',shabaloth:'Choose two players to kill.',po:'You may choose who to kill. If you choose nobody, you choose three next time.',moonchild:'You died. Choose a living player. If they are good, they die tonight.'};
const name=id=>ROLES[id]?.name||id;
function RoleIcon({id}){return <img className="role-icon" src={`/botc/icons/${id}.png`} alt="" draggable={false}/>;}
const evilLooking=p=>p.aligned?p.aligned==='evil':['minion','demon'].includes(ROLES[p.shown]?.type);
// What a player hasn't seen yet. At dusk tonight's information is held back for the dawn round, even when the Storyteller
// already knows it, so the dusk round is only ever for choosing.
const newsFor=(g,p,seen,lap)=>p.inbox.filter(i=>i.n>(seen||0)&&!/^Your choice:/.test(i.text)&&!(lap==='dusk'&&i.phase==='night'&&i.day===g.day));

// A fresh game: the first night's dusk round also shows everyone their character.
export function newPhoneGame(names,script){
 const g=inPersonGame(names,script);start(g);
 return {g,lap:'dusk',turn:0,step:'pass',plan:nightPlan(g),choices:{},seen:{},first:true};
}
// After a refresh nobody's private screen comes back on its own.
export const safeOnLoad=p=>p&&p.step==='turn'?{...p,step:'pass'}:p;

export function PhoneGame({p,set,onSetup,onAgain}){
 const {g}=p,keeper=g.players[0];
 const [error,setError]=useState('');
 // Every change works on a copy, so the saved game only moves on when an action succeeds.
 function run(fn,extra={}){
  setError('');
  try{
   const next=structuredClone(g),since=next.events.length;fn(next);
   if(next.phase==='ended')set({...p,...extra,g:next,lap:null,step:'ended'});
   else if(next.phase==='night'&&g.phase==='day')set({...p,...extra,g:next,step:'nightfall',since});
   else set({...p,...extra,g:next});
   return true;
  }catch(e){setError(e.message);return false;}
 }
 // A Tinker can die at any moment of the day.
 useEffect(()=>{
  if(p.step!=='day')return;
  const t=setInterval(()=>{const next=structuredClone(g);if(tick(next,Date.now()))set({...p,g:next,step:next.phase==='ended'?'ended':p.step});},5000);
  return ()=>clearInterval(t);
 },[p]);
 const stop=()=>{if(confirm('Stop this game? Nobody wins, and every character is shown.'))run(stopEarly);};

 if(p.step==='ended'||g.phase==='ended')return <Ended g={g} onAgain={onAgain} onSetup={onSetup}/>;
 const seat=g.players[p.turn];
 if(p.step==='pass')return <section className="irl-panel irl-center">
  <span className="eyebrow">{p.lap==='dusk'?<><Moon size={12}/>NIGHT {g.day} · EVERYONE CHOOSES</>:<><Sun size={12}/>DAWN · EVERYONE LEARNS</>}</span>
  <span className="eyebrow pg-pass-to">PASS THE PHONE TO</span><h2 className="irl-big">{seat.name}</h2>
  <p className="small">Seat {p.turn+1} of {g.players.length}. Make sure nobody else can see the screen.</p>
  <button className="primary" onClick={()=>set({...p,step:'turn'})}><Eye size={16}/>I’m {seat.name}. {p.first?'Show my character':'Show my turn'}</button>
  <button className="text-button pg-stop" onClick={stop}><Flag size={13}/>Stop the game</button>
 </section>;
 const news=seat&&newsFor(g,seat,p.seen[seat.id],p.lap);
 if(p.step==='turn')return <Turn key={`${g.day}-${p.lap}-${p.turn}`} g={g} me={seat} q={p.lap==='dusk'?p.plan[seat.id]:null} lap={p.lap} first={p.first} news={news} onDone={choice=>{
  const seen={...p.seen,[seat.id]:Math.max(p.seen[seat.id]||0,...news.map(i=>i.n||0))};
  const choices=choice?{...p.choices,[seat.id]:choice}:p.choices;
  if(p.turn+1<g.players.length){set({...p,seen,choices,turn:p.turn+1,step:'pass'});return;}
  if(p.lap==='dawn'){set({...p,seen,lap:null,step:'handback'});return;}
  // The last choice is in: the whole night happens now, in the usual order.
  const next=structuredClone(g);resolveNight(next,choices);
  set({...p,g:next,seen,choices:{},first:false,...(next.phase==='ended'?{lap:null,step:'ended'}:{lap:'dawn',turn:0,step:'pass'})});
 }}/>;
 if(p.step==='handback')return <section className="irl-panel irl-center">
  <span className="eyebrow"><Sun size={12}/>DAY {g.day}</span><h2>Give the phone to {keeper.name}.</h2>
  <p className="small">Everyone has seen their night. {keeper.name} keeps the phone for the day and announces the dawn.</p>
  <button className="primary" onClick={()=>set({...p,step:'day'})}><ArrowRight size={16}/>I’m {keeper.name}. Start the day</button>
 </section>;
 if(p.step==='nightfall')return <section className="irl-panel irl-center">
  <span className="eyebrow"><Moon size={12}/>NIGHT {g.day}</span><h2>Night falls.</h2>
  <ul className="pg-log pg-log-center">{g.events.slice(p.since||0).filter(e=>!/^Night \d+ falls/.test(e.text)).map(e=><li key={e.id}>{e.text}</li>)}</ul>
  <p className="small">Read this out. Then the phone goes round, starting with {keeper.name}, and everyone makes their choice for tonight.</p>
  <button className="primary" onClick={()=>set({...p,lap:'dusk',turn:0,step:'pass',plan:nightPlan(g),choices:{}})}><Moon size={16}/>Start the night</button>
 </section>;
 return <Day g={g} run={run} error={error} setError={setError} stop={stop}/>;
}

// One player's private turn: who they are, anything new the Storyteller told them, and at dusk tonight's choice.
function Turn({g,me,q,lap,first,news,onDone}){
 const [opened]=useState(()=>Date.now()),[now,setNow]=useState(Date.now());
 const [targets,setTargets]=useState([]),[character,setCharacter]=useState(''),[skip,setSkip]=useState(false);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),250);return ()=>clearInterval(t);},[]);
 const wait=Math.max(0,Math.ceil(HOLD-(now-opened)/1000));
 const role=ROLES[me.shown],evil=evilLooking(me);
 const dusk=lap==='dusk',count=q?q.count:1;
 const legal=x=>!q||(!(q.notSelf&&x.id===me.id)&&!(q.aliveOnly&&!x.publicAlive)&&!(q.deadOnly&&x.publicAlive)&&x.id!==q.notId);
 const toggle=id=>{setSkip(false);setTargets(t=>t.includes(id)?t.filter(x=>x!==id):[...t,id].slice(-count));};
 const ready=!dusk||skip||(targets.length===count&&(!q?.character||character));
 function done(){onDone(dusk&&q?(skip?{role:q.role,skip:true}:{role:q.role,targets,character:character||undefined}):null);}
 return <section className="irl-panel pg-turn">
  {first?<div className={`role-card irl-card ${role.type}`}>
   <div className="card-heading"><span className="eyebrow">{me.name.toUpperCase()}, YOU ARE</span></div>
   <div className="role-symbol"><RoleIcon id={me.shown}/></div>
   <h2>{role.name}</h2>
   <span className={`role-type ${evil?'evil':'good'}`}>{role.type} · {evil?'evil':'good'}</span>
   <p>{role.help}</p>
  </div>:<div className={`pg-me ${evil?'evil':''}`}><span className="irl-char-icon"><RoleIcon id={me.shown}/></span><span><small>{me.name}, you are the</small><strong>{role.name}</strong></span>{!me.publicAlive&&<em><Skull size={12}/>dead</em>}</div>}
  {news.length>0?<div className="pg-news"><span className="eyebrow"><EyeOff size={12}/>ONLY YOU CAN SEE THIS</span>{news.map(i=><Note key={i.id} item={i}/>)}</div>
  :!dusk&&<p className="pg-nothing">Nothing new for you tonight.</p>}
  {dusk&&<div className="pg-choice">
   <span className="eyebrow"><Moon size={12}/>TONIGHT</span>
   {q?<p className="pg-prompt">{PROMPTS[q.role]}</p>:<p className="pg-prompt">Nothing to choose tonight. <span>Tap any player anyway, so nobody watching can tell.</span></p>}
   {q?.character&&<select aria-label="Choose a character" value={character} onChange={e=>{setSkip(false);setCharacter(e.target.value);}}><option value="">Choose a character…</option>{Object.keys(ROLES).filter(id=>ROLES[id].script===g.settings.script).map(id=><option key={id} value={id}>{name(id)}</option>)}</select>}
   {count>0&&<div className="pg-seats">{g.players.map((x,i)=><button key={x.id} className={`pg-seat ${targets.includes(x.id)?'on':''} ${x.publicAlive?'':'dead'}`} disabled={!legal(x)} aria-pressed={targets.includes(x.id)} onClick={()=>toggle(x.id)}><span className="irl-seat">{i+1}</span>{x.name}{x.id===me.id&&<small>you</small>}{!x.publicAlive&&<Skull size={12}/>}</button>)}</div>}
   {q?.optional&&<button className={`secondary compact ${skip?'active':''}`} aria-pressed={skip} onClick={()=>{setSkip(true);setTargets([]);setCharacter('');}}>{skip&&<Check size={14}/>}Choose nobody</button>}
  </div>}
  <button className="primary pg-done" disabled={!ready||wait>0} onClick={done}><EyeOff size={16}/>{wait>0?`Hide and pass on (${wait})`:'Hide and pass on'}</button>
 </section>;
}
function Note({item}){
 return <div className="pg-note"><p>{item.text}</p>
  {item.grimoire&&<ul className="pg-grim">{item.grimoire.map((x,i)=><li key={i}><strong>{x.name}</strong> {name(x.role)}{x.role==='drunk'?` (thinks ${name(x.shown)})`:''}{!x.alive?' · dead':''}{x.poisoned?' · poisoned':''}{x.redHerring?' · red herring':''}{x.protected?' · protected':''}{x.master?` · master: ${x.master}`:''}{x.slayerUsed?' · shot spent':''}{x.virginUsed?' · Virgin used':''}</li>)}<li>Bluffs: {item.bluffs.join(', ')}</li></ul>}
 </div>;
}

// The day, run in the open by the phone's keeper: the dawn, nominations, votes and public abilities.
function Day({g,run,error,setError,stop}){
 const [mode,setMode]=useState(null),[a,setA]=useState(''),[b,setB]=useState(''),[hands,setHands]=useState([]),[text,setText]=useState('');
 const reset=m=>{setMode(m);setA('');setB('');setHands([]);setText('');setError('');};
 useEffect(()=>{setHands([]);},[g.nomination?.id]);
 const by=id=>g.players.find(x=>x.id===id),alive=g.players.filter(x=>x.alive),need=Math.ceil(alive.length/2);
 const top=Math.max(0,...g.ballots.map(x=>x.count)),leaders=g.ballots.filter(x=>x.count===top&&x.qualified);
 const block=leaders.length===1?by(leaders[0].target):null;
 const moonScript=g.settings.script==='bmr';
 const today=g.events.filter(e=>e.day===g.day&&e.phase==='day');
 const nominee=g.nomination&&by(g.nomination.target);
 // Hands are counted clockwise, starting with the player after the nominee.
 const voters=nominee?g.players.map((_,i)=>g.players[(g.players.indexOf(nominee)+1+i)%g.players.length]):[];
 const sel=(value,setValue,list,label)=><label className="pg-field">{label}<select value={value} onChange={e=>setValue(e.target.value)}><option value="">Choose…</option>{list.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>;
 const deaths=g.nightDeaths.map(id=>by(id)?.name).filter(Boolean);
 return <section className="irl-panel pg-day">
  <span className="eyebrow"><Sun size={12}/>DAY {g.day} · {SCRIPTS[g.settings.script]}</span>
  <h2>{deaths.length?`${deaths.join(' and ')} died in the night.`:'Nobody died in the night.'}</h2>
  <p className="small">Read the dawn out. Talk, then record each nomination here as it happens.</p>
  <div className="pg-status"><span><b>{alive.length}</b> alive</span><span><b>{need}</b> votes to execute</span><span className={block?'on':''}>{block?<>On the block: <b>{block.name}</b> ({top})</>:leaders.length>1?'Tied: nobody on the block':'Nobody on the block'}</span></div>
  {error&&<p className="status-note error">{error}</p>}

  {g.nomination?<div className="pg-box">
   <span className="eyebrow"><Hand size={12}/>VOTE</span>
   <h3>{by(g.nomination.by).name} nominated {nominee.name}.</h3>
   <p className="small">Tap everyone whose hand is up, going clockwise from {voters[0]?.name}. Dead players have one vote for the rest of the game.</p>
   <div className="pg-seats">{voters.map(x=>{const can=x.alive||x.ghost;return <button key={x.id} className={`pg-seat ${hands.includes(x.id)?'on':''} ${x.alive?'':'dead'}`} disabled={!can} aria-pressed={hands.includes(x.id)} onClick={()=>setHands(h=>h.includes(x.id)?h.filter(y=>y!==x.id):[...h,x.id])}>{x.name}{!x.alive&&<small>{x.ghost?'dead · 1 vote':'dead · no vote'}</small>}</button>;})}</div>
   <button className="primary" onClick={()=>run(n=>countVote(n,hands))}><Check size={16}/>Count {hands.length} vote{hands.length===1?'':'s'}</button>
  </div>
  :mode==='nominate'?<div className="pg-box">
   <span className="eyebrow"><Gavel size={12}/>NOMINATION</span>
   {sel(a,setA,alive.filter(x=>!x.nominator),'Who nominates?')}
   {sel(b,setB,g.players.filter(x=>!x.nominated),'Who is nominated?')}
   <p className="small">Each living player nominates once a day, and each player can be nominated once a day.</p>
   <div className="irl-actions"><button className="primary" disabled={!a||!b} onClick={()=>{if(run(n=>act(n,by(a).session,{type:'nominate',target:b})))reset(null);}}>Nominate</button><button className="text-button" onClick={()=>reset(null)}>Cancel</button></div>
  </div>
  :mode==='slayer'?<div className="pg-box">
   <span className="eyebrow"><Target size={12}/>SLAYER SHOT</span>
   <p className="small">Anyone can claim to be the Slayer and shoot, once per game. Only a real Slayer can kill the Demon.</p>
   {sel(a,setA,g.players,'Who shoots?')}{sel(b,setB,g.players,'Who do they shoot?')}
   <div className="irl-actions"><button className="primary" disabled={!a||!b} onClick={()=>{if(run(n=>act(n,by(a).session,{type:'slayer',target:b})))reset(null);}}>Shoot</button><button className="text-button" onClick={()=>reset(null)}>Cancel</button></div>
  </div>
  :mode==='statement'?<div className="pg-box">
   <span className="eyebrow"><Megaphone size={12}/>GOSSIP STATEMENT</span>
   <p className="small">Anyone can make one public statement a day. If the Gossip’s statement is true, someone dies tonight. It has to be definite, like “Ana is evil” or “there are two Outsiders”.</p>
   {sel(a,setA,alive,'Who says it?')}
   <label className="pg-field">What do they say?<input value={text} maxLength={200} onChange={e=>setText(e.target.value)} placeholder="Bo is the Demon"/></label>
   <div className="irl-actions"><button className="primary" disabled={!a||!text.trim()} onClick={()=>{if(run(n=>{const x=n.players.find(y=>y.id===a);x.lastMessage=0;act(n,x.session,{type:'chat',text,statement:true});}))reset(null);}}>Record it</button><button className="text-button" onClick={()=>reset(null)}>Cancel</button></div>
  </div>
  :mode==='moonchild'?<div className="pg-box">
   <span className="eyebrow"><Skull size={12}/>MOONCHILD</span>
   <p className="small">When the Moonchild dies, they publicly choose a living player. If that player is good, they die tonight.</p>
   {sel(a,setA,g.players.filter(x=>!x.alive),'Who is choosing?')}{sel(b,setB,alive,'Who do they choose?')}
   <div className="irl-actions"><button className="primary" disabled={!a||!b} onClick={()=>{if(run(n=>act(n,by(a).session,{type:'moonchild',target:b})))reset(null);}}>Record it</button><button className="text-button" onClick={()=>reset(null)}>Cancel</button></div>
  </div>
  :mode==='end'?<div className="pg-box">
   <span className="eyebrow"><Moon size={12}/>END THE DAY</span>
   <h3>{block?`${block.name} will be executed.`:'Nobody will be executed.'}</h3>
   <div className="irl-actions"><button className="primary" onClick={()=>{if(run(endDay))reset(null);}}>End the day</button><button className="text-button" onClick={()=>reset(null)}>Not yet</button></div>
  </div>
  :<div className="pg-actions">
   <button className="primary" onClick={()=>reset('nominate')}><Gavel size={16}/>Nomination</button>
   {!moonScript&&<button className="secondary" onClick={()=>reset('slayer')}><Target size={15}/>Slayer shot</button>}
   {moonScript&&<button className="secondary" onClick={()=>reset('statement')}><Megaphone size={15}/>Gossip statement</button>}
   {moonScript&&g.players.some(x=>!x.alive)&&<button className="secondary" onClick={()=>reset('moonchild')}><Skull size={15}/>Moonchild choice</button>}
   <button className="secondary" onClick={()=>reset('end')}><Moon size={15}/>End the day</button>
  </div>}

  <h3 className="irl-heading">The circle <small>clockwise from {g.players[0].name}</small></h3>
  <ol className="pg-circle">{g.players.map((x,i)=><li key={x.id} className={x.alive?'':'dead'}>
   <span className="irl-seat">{i+1}</span><span className="irl-name">{x.name}</span>
   <small>{!x.alive?(x.ghost?'dead · vote left':'dead · no vote'):[x.nominator&&'nominated today',x.nominated&&'was nominated'].filter(Boolean).join(' · ')}</small>
  </li>)}</ol>
  {today.length>0&&<><h3 className="irl-heading">Today</h3><ul className="pg-log">{today.map(e=><li key={e.id}>{e.text}</li>)}</ul></>}
  <button className="text-button pg-stop" onClick={stop}><Flag size={13}/>Stop the game</button>
 </section>;
}

// The end: who won, who was who, and every call the Storyteller made.
function Ended({g,onAgain,onSetup}){
 const v=view(g,g.players[0].session);
 const row=r=>r.kind==='choice'?`${r.by} (${name(r.role)}${r.state?`, ${r.state}`:''}) ${r.skip?'chose nobody':`chose ${[...r.targets,...(r.character?[name(r.character)]:[])].join(' + ')}`}${r.auto?' (the Storyteller chose)':''}.`
  :r.kind==='told'?`${r.to} learned: ${r.text}`:r.kind==='storyteller'?`Storyteller: ${r.text}`:r.text;
 return <section className="irl-panel pg-end">
  <span className="eyebrow">THE GAME IS OVER</span>
  <h2>{g.winner?`${g.winner==='good'?'Good':'Evil'} wins.`:'The game was stopped.'}</h2>
  <p>{g.reason}</p>
  <ol className="irl-grim">{v.players.map((x,i)=><li key={x.id} className={x.evil?'evil':''}>
   <span className="irl-seat">{i+1}</span><span className="irl-char-icon"><RoleIcon id={x.role}/></span>
   <span className="irl-grim-text"><strong>{x.name}{!x.alive&&<Skull size={12}/>}</strong><span>{name(x.role)}{x.initialRole!==x.role?` (started as the ${name(x.initialRole)})`:''}{x.role==='drunk'?`, thought they were the ${name(x.shown)}`:''}</span></span>
  </li>)}</ol>
  <div className="irl-actions"><button className="primary" onClick={onAgain}><RotateCcw size={15}/>Play again, same players</button><button className="secondary" onClick={onSetup}>Change players</button></div>
  <details className="pg-notes"><summary>The Storyteller’s notes</summary>
   <ol>{v.timeline.map((r,i)=><li key={i} className={r.kind}><small>{r.day?`${r.phase==='day'?'Day':'Night'} ${r.day}`:'Setup'}</small>{row(r)}</li>)}</ol>
  </details>
 </section>;
}
