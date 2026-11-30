'use client';
// In-person games on one phone. Either the phone is the Storyteller and runs the whole game (see phonegame.jsx), or a
// human Storyteller enters the players, checks the deal, and the phone goes round so each player sees their character.
import {useEffect,useState} from 'react';
import {ArrowRight,Check,Dices,Eye,EyeOff,LockKeyhole,Plus,RotateCcw,Shuffle,X,ChevronUp,ChevronDown} from 'lucide-react';
import {ROLES,SCRIPTS} from '../lib/characters.mjs';
import {PhoneGame,newPhoneGame,safeOnLoad} from './phonegame.jsx';
import {MIN_PLAYERS,MAX_PLAYERS,charactersOf,countsFor,standardSetup,randomCharacters,deal,lookFor,setDrunkShown,isEvil} from '../lib/deal.mjs';

const KEY='rw_in_person';
const TYPES=[['townsfolk','Townsfolk'],['outsider','Outsiders'],['minion','Minions'],['demon','Demon']];
const blank={open:false,stage:'setup',runner:'phone',script:'tb',names:[],mode:'random',chosen:[],pins:{},setup:null,turn:0,dealt:false,again:false,phone:null};
function RoleIcon({id}){return <img className="role-icon" src={`/botc/icons/${id}.png`} alt="" draggable={false}/>;}
// Saved on this phone, so a refresh in the middle of dealing picks up where it was.
export function savedInPerson(){try{return {...blank,...JSON.parse(localStorage.getItem(KEY)||'{}')};}catch{return blank;}}
function save(state){try{localStorage.setItem(KEY,JSON.stringify(state));}catch{}}

export function InPerson({onExit}){
 // A refresh never reopens someone's character on screen: it goes back to asking for them.
 const [s,setS]=useState(()=>{const x=savedInPerson();return {...x,open:true,stage:x.stage==='look'?'pass':x.stage,phone:safeOnLoad(x.phone)};});
 const [name,setName]=useState(''),[error,setError]=useState('');
 useEffect(()=>{save(s);},[s]);
 const set=patch=>setS(x=>({...x,...patch}));
 const n=s.names.length;
 function exit(){save({...s,open:false});onExit();}
 // Dealing: random characters, or the Storyteller's choice with any pins.
 function dealNow(){
  setError('');
  try{
   const characters=s.mode==='random'?randomCharacters(s.script,n):s.chosen;
   set({setup:deal({script:s.script,names:s.names,characters,pins:s.mode==='random'?{}:s.pins}),stage:'summary',dealt:false});
  }catch(e){setError(e.message);}
 }
 if(s.stage==='phone'&&s.phone)return <PhoneGame p={s.phone} set={phone=>set({phone})} onAgain={()=>set({phone:newPhoneGame(s.names,s.script)})} onSetup={()=>set({stage:'setup',phone:null})}/>;
 if(s.stage==='summary')return <Grimoire s={s} set={set} reroll={dealNow}/>;
 if(s.stage==='pass')return <Pass name={s.setup.players[s.turn].name} onShow={()=>set({stage:'look'})}/>;
 if(s.stage==='look')return <Look look={lookFor(s.setup,s.turn)} script={s.script} onDone={()=>set(s.again?{stage:'summary',again:false}:s.turn+1<n?{stage:'pass',turn:s.turn+1}:{stage:'done',dealt:true})}/>;
 if(s.stage==='done')return <section className="irl-panel irl-center">
  <span className="eyebrow">EVERYONE HAS A CHARACTER</span><h2>Give the phone back to the Storyteller.</h2>
  <p>The Storyteller runs the game from here with their own grimoire.</p>
  <button className="primary" onClick={()=>set({stage:'summary'})}><LockKeyhole size={16}/>Storyteller: open the grimoire</button>
  <button className="text-button" onClick={()=>set({stage:'setup',setup:null,dealt:false})}><RotateCcw size={14}/>New game with the same players</button>
 </section>;

 // Setup: the script, the players in seating order, and how the characters are chosen.
 const addName=()=>{const v=name.trim().replace(/\s+/g,' ');if(!v)return;if(s.names.some(x=>x.toLowerCase()===v.toLowerCase())){setError('Two players can’t share a name.');return;}if(n>=MAX_PLAYERS){setError(`At most ${MAX_PLAYERS} players.`);return;}setError('');set({names:[...s.names,v],pins:{}});setName('');};
 const move=(i,d)=>{const a=[...s.names];[a[i],a[i+d]]=[a[i+d],a[i]];set({names:a,pins:{}});};
 const phone=s.runner==='phone',picking=!phone&&s.mode==='pick',chosen=s.chosen.filter(id=>ROLES[id]?.script===s.script);
 const ready=n>=MIN_PLAYERS&&n<=MAX_PLAYERS&&(!picking||chosen.length===n);
 function begin(){setError('');try{set({stage:'phone',phone:newPhoneGame(s.names,s.script)});}catch(e){setError(e.message);}}
 return <section className="irl-panel">
  <span className="eyebrow">ONE PHONE, NO SETUP</span><h2>Play in person.</h2>
  <h3 className="irl-heading">Who’s the Storyteller?</h3>
  <div className="irl-segment" role="group" aria-label="Who is the Storyteller">
   <button className={phone?'active':''} onClick={()=>set({runner:'phone'})}>The phone</button>
   <button className={!phone?'active':''} onClick={()=>set({runner:'person'})}>A person</button>
  </div>
  <p className="small">{phone?'Everyone plays. The phone deals, runs the nights and works out what everyone learns. One player keeps it during the day to record nominations and votes, and at night it goes round the circle.'
   :'The phone deals the characters. The Storyteller checks the deal, then runs the game with their own grimoire.'}</p>
  <h3 className="irl-heading">Script</h3>
  <div className="irl-segment" role="group" aria-label="Script">{Object.entries(SCRIPTS).map(([id,title])=><button key={id} className={s.script===id?'active':''} onClick={()=>set({script:id,chosen:[],pins:{}})}>{title}</button>)}</div>

  <h3 className="irl-heading">Players <small>{n} · {phone?'clockwise, starting with whoever keeps the phone':'in seating order'}</small></h3>
  <ol className="irl-names">{s.names.map((x,i)=><li key={x}>
   <span className="irl-seat">{i+1}</span><span className="irl-name">{x}</span>
   <button className="icon-button" disabled={i===0} onClick={()=>move(i,-1)} aria-label={`Move ${x} up`}><ChevronUp size={15}/></button>
   <button className="icon-button" disabled={i===n-1} onClick={()=>move(i,1)} aria-label={`Move ${x} down`}><ChevronDown size={15}/></button>
   <button className="icon-button" onClick={()=>set({names:s.names.filter(y=>y!==x),pins:{}})} aria-label={`Remove ${x}`}><X size={15}/></button>
  </li>)}</ol>
  <form className="irl-add" onSubmit={e=>{e.preventDefault();addName();}}><input value={name} maxLength={20} onChange={e=>setName(e.target.value)} placeholder={phone&&n===0?'Your name first: you keep the phone':'Player name'} aria-label="Player name"/><button className="secondary compact" disabled={!name.trim()}><Plus size={14}/>Add</button></form>
  {n>0&&n<MIN_PLAYERS&&<p className="small">{MIN_PLAYERS-n} more player{MIN_PLAYERS-n===1?'':'s'} needed.</p>}

  {phone?<p className="small">The characters are a random standard setup, so nobody knows who’s who.</p>:<>
  <h3 className="irl-heading">Characters</h3>
  <div className="irl-segment" role="group" aria-label="How characters are chosen">
   <button className={!picking?'active':''} onClick={()=>set({mode:'random'})}><Dices size={14}/>Random</button>
   <button className={picking?'active':''} onClick={()=>set({mode:'pick'})}><Check size={14}/>Storyteller picks</button>
  </div>
  {!picking?<p className="small">A standard setup for {n>=MIN_PLAYERS?`${n} players`:'the table'}, chosen at random. You can check it and reroll before anyone looks.</p>
  :<Picker script={s.script} n={n} names={s.names} chosen={chosen} pins={s.pins} set={set}/>}</>}
  {error&&<p className="status-note error">{error}</p>}
  {phone?<button className="primary irl-go" disabled={!ready} onClick={begin}>Start the game <ArrowRight size={16}/></button>
  :<button className="primary irl-go" disabled={!ready} onClick={dealNow}>Deal <ArrowRight size={16}/></button>}
  {!ready&&n>=MIN_PLAYERS&&picking&&<p className="small irl-hint">Choose {n} characters, one for each player ({chosen.length} chosen).</p>}
  <button className="text-button" onClick={exit}>Back to Ravenswood</button>
 </section>;
}

// The Storyteller chooses the characters in play, and can give some to particular players.
function Picker({script,n,names,chosen,pins,set}){
 const want=countsFor(n,chosen),count=type=>chosen.filter(id=>ROLES[id].type===type).length;
 const toggle=id=>{const next=chosen.includes(id)?chosen.filter(x=>x!==id):[...chosen,id];set({chosen:next,pins:Object.fromEntries(Object.entries(pins).filter(([,p])=>next.includes(p)))});};
 const fits=n>=MIN_PLAYERS&&chosen.length===n;
 return <>
  {n>=MIN_PLAYERS&&<div className="irl-counts">{TYPES.map(([type,title])=>{const ok=want[type].includes(count(type));return <span key={type} className={ok?'ok':''}>{title} <b>{count(type)}</b>/{want[type].join(' or ')}</span>;})}</div>}
  {fits&&!standardSetup(n,chosen)&&<p className="small irl-warn">Not the usual mix for {n} players. That’s allowed if it’s what you want.</p>}
  {TYPES.map(([type,title])=><div key={type}><span className={`irl-type ${type}`}>{title}</span><div className="irl-chars">
   {charactersOf(script,type).map(id=><button key={id} className={`irl-char ${type} ${chosen.includes(id)?'on':''}`} aria-pressed={chosen.includes(id)} onClick={()=>toggle(id)}><span className="irl-char-icon"><RoleIcon id={id}/></span>{ROLES[id].name}</button>)}
  </div></div>)}
  {chosen.length>0&&n>0&&<details className="irl-pins"><summary>Give a character to a particular player (optional)</summary>
   <p className="small">Everyone else’s character is shuffled.</p>
   {names.map((x,i)=><label key={x} className="irl-pin">{x}<select value={pins[i]||''} onChange={e=>set({pins:{...pins,[i]:e.target.value||undefined}})}>
    <option value="">Random</option>
    {chosen.filter(id=>pins[i]===id||!Object.values(pins).includes(id)).map(id=><option key={id} value={id}>{ROLES[id].name}</option>)}
   </select></label>)}
  </details>}
 </>;
}

// Storyteller only: everything in play, to check (and reroll) before dealing and to copy into a grimoire.
function Grimoire({s,set,reroll}){
 const {setup}=s,drunkChoices=charactersOf(s.script,'townsfolk').filter(id=>!setup.players.some(p=>p.role===id));
 const name=id=>ROLES[id]?.name;
 return <section className="irl-panel">
  <span className="eyebrow"><EyeOff size={12}/>STORYTELLER ONLY</span><h2>The grimoire.</h2>
  <p className="small">{SCRIPTS[s.script]} · {setup.players.length} players{s.dealt?'':'. Check the deal, reroll if you don’t like it, then start passing the phone.'}</p>
  <ol className="irl-grim">{setup.players.map((p,i)=><li key={p.name} className={isEvil(p.role)?'evil':''}>
   <span className="irl-seat">{i+1}</span>
   <span className="irl-char-icon"><RoleIcon id={p.role}/></span>
   <span className="irl-grim-text"><strong>{p.name}</strong><span>{name(p.role)}
    {p.role==='drunk'&&<> · thinks they are <select className="irl-inline" value={p.shown} disabled={s.dealt} onChange={e=>set({setup:setDrunkShown(setup,e.target.value)})}>{drunkChoices.map(id=><option key={id} value={id}>{name(id)}</option>)}</select></>}
    {p.role==='lunatic'&&<> · thinks they are the {name(p.shown)}</>}
   </span></span>
   {s.dealt&&<button className="text-button irl-again" onClick={()=>set({stage:'pass',turn:i,again:true})}><Eye size={13}/>Show again</button>}
  </li>)}</ol>
  <div className="irl-extra">
   <div><span className="eyebrow">DEMON BLUFFS</span><div className="irl-bluffs">{setup.bluffs.map(id=><span key={id}><span className="irl-char-icon"><RoleIcon id={id}/></span>{name(id)}</span>)}</div></div>
   {setup.players.length<7&&<p className="small">With fewer than 7 players, evil players don’t learn each other or get bluffs.</p>}
   {setup.lunatic&&<p className="small">The Lunatic is told their “Minions” are {setup.lunatic.minions.join(', ')} and their bluffs are {setup.lunatic.bluffs.map(name).join(', ')}.</p>}
  </div>
  {s.dealt?<div className="irl-actions">
   <button className="secondary" onClick={()=>set({stage:'done'})}>Hide the grimoire</button>
   <button className="text-button" onClick={()=>set({stage:'setup',setup:null,dealt:false})}><RotateCcw size={14}/>New game</button>
  </div>:<div className="irl-actions">
   <button className="primary" onClick={()=>set({stage:'pass',turn:0})}>Start passing the phone <ArrowRight size={16}/></button>
   <button className="secondary" onClick={reroll}><Shuffle size={15}/>Reroll</button>
   <button className="text-button" onClick={()=>set({stage:'setup',setup:null})}>Change setup</button>
  </div>}
 </section>;
}

// Between players: nothing on screen but whose turn it is.
function Pass({name,onShow}){
 return <section className="irl-panel irl-center">
  <span className="eyebrow">PASS THE PHONE TO</span><h2 className="irl-big">{name}</h2>
  <p className="small">Make sure nobody else can see the screen.</p>
  <button className="primary" onClick={onShow}><Eye size={16}/>I’m {name}. Show my character</button>
 </section>;
}

// One player's character: the Drunk and Lunatic see who they think they are, and evil players meet their team.
function Look({look,script,onDone}){
 const role=ROLES[look.role],evil=isEvil(look.role);
 return <section className="irl-panel irl-center">
  <div className={`role-card irl-card ${role.type}`}>
   <div className="card-heading"><span className="eyebrow">{look.name.toUpperCase()}, YOU ARE</span></div>
   <div className="role-symbol"><RoleIcon id={look.role}/></div>
   <h2>{role.name}</h2>
   <span className={`role-type ${evil?'evil':'good'}`}>{role.type} · {evil?'evil':'good'}</span>
   <p>{role.help}</p>
   {look.info.length>0&&<dl className="irl-info">{look.info.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
  </div>
  <button className="primary" onClick={onDone}><EyeOff size={16}/>Got it. Hide and pass on</button>
  <small className="irl-script">{SCRIPTS[script]}</small>
 </section>;
}
