import { memo, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { usePresentationStore } from "../store/presentationStore";
import { getSocket } from "../app/socketClient";
import "./art.css";

type Scene = "snow" | "gift" | "thanks" | "tree" | "celebrate" | "stars" | "credits";
const yellow = "#ffdf36";
const sparkle = "M0-20Q1-1 20 0Q1 1 0 20Q-1 1-20 0Q-1-1 0-20";
const star = "M0-56L15-20 54-17 24 8 33 46 0 25-33 46-24 8-54-17-15-20Z";
const heart = "M0 166C-44 123-191 42-191-60C-191-173-56-195 0-111C56-195 191-173 191-60C191 42 44 123 0 166Z";

function Paint({ id }: { id: string }) {
  return <defs>
    <linearGradient id={id+"sky"} x2="95%" y2="55%">
      <stop stopColor="#1d154d"/><stop offset=".68" stopColor="#30208a"/><stop offset="1" stopColor="#211454"/>
    </linearGradient>
    <radialGradient id={id+"haze"}>
      <stop stopColor="#a38bff"/><stop offset=".5" stopColor="#7452e5"/><stop offset="1" stopColor="#5b43c6" stopOpacity="0"/>
    </radialGradient>
    <radialGradient id={id+"gold"} cx="32%" cy="20%" r="81%">
      <stop stopColor="#fff9bb"/><stop offset=".35" stopColor={yellow}/><stop offset=".76" stopColor="#ffad13"/><stop offset="1" stopColor="#dd6019"/>
    </radialGradient>
    <radialGradient id={id+"violet"} cx="30%" cy="16%" r="88%">
      <stop stopColor="white"/><stop offset=".21" stopColor="#c7b5ff"/><stop offset=".5" stopColor="#936aff"/><stop offset=".86" stopColor="#4a26b4"/><stop offset="1" stopColor="#906bfb"/>
    </radialGradient>
    <radialGradient id={id+"glow"}>
      <stop stopColor="#fffdf2"/><stop offset=".2" stopColor="#ffec71" stopOpacity=".9"/><stop offset="1" stopColor="#ffb812" stopOpacity="0"/>
    </radialGradient>
    <linearGradient id={id+"fold"} x2="93%" y2="42%">
      <stop stopColor="#cfc5ff"/><stop offset=".16" stopColor="#966afa"/><stop offset=".55" stopColor="#5e36cd"/><stop offset=".91" stopColor="#321588"/><stop offset="1" stopColor="#8962ef"/>
    </linearGradient>
    <linearGradient id={id+"foil"} x2="95%" y2="22%">
      <stop stopColor="#fc8c17"/><stop offset=".35" stopColor="#ffde30"/><stop offset=".56" stopColor="#fff6a6"/><stop offset=".77" stopColor="#ffd231"/><stop offset="1" stopColor="#ff971e"/>
    </linearGradient>
    <pattern id={id+"grid"} width="19" height="19" patternUnits="userSpaceOnUse"><circle r="1.1" cx="3" cy="3" fill="white" opacity=".15"/></pattern>
  </defs>;
}

// Fixed coordinates keep the snow in place across incoming participant events.
const Snow = memo(function Snow({ edge }: { edge: boolean }) {
  return <g fill="white" opacity={edge ? .58 : .88}>
    {Array.from({ length: edge ? 32 : 68 }, (_, i) => {
      const x = edge ? (i%2 ? 1280 : 0) + (i%2 ? -1 : 1)*(6+i*31%56) : 625+i*113%652;
      const y = (i*197+19)%720;
      return <g key={i} transform={`translate(${x} ${y})`}>
        <g className="wa-drift" style={{ animationDelay: `-${i*.47}s` }}>
          {i%7 ? <circle r={1+i%3*.65}/> : <path d={sparkle} transform={`scale(${edge ? .37 : .6})`}/>}
        </g>
      </g>;
    })}
  </g>;
});

function Bow({ id }: { id: string }) {
  return <g>
    {[1,-1].map(side => <g key={side} transform={`scale(${side} 1)`}>
      <path d="M0 0C48-109 139-95 110-25Q96 11 0 0" fill={`url(#${id}foil)`}/>
      <path d="M13-5C62-43 119-67 103-31Q97-8 13-5" fill="#d65515"/>
      <path d="M8-7Q88-10 99-26Q83-6 8-7" fill="#ffb430"/>
    </g>)}
    <rect x="-22" y="-29" width="44" height="37" rx="13" fill={`url(#${id}gold)`}/>
  </g>;
}

function Present({ id }: { id: string }) {
  return <g transform="translate(961 367) rotate(7)">
    <ellipse cy="59" rx="181" ry="48" fill="#261257"/>
    <g className="wa-hover">
      <g transform="translate(-44 -135) rotate(-23)">
        <Bow id={id}/>
        <rect x="-191" width="382" height="72" rx="15" fill={`url(#${id}fold)`} stroke="#baa3ff" strokeWidth="2"/>
        <path d="M-36 0H36V72H-36Z" fill={`url(#${id}foil)`}/>
      </g>
    </g>
    <circle r="172" fill={`url(#${id}glow)`}/>
    <g transform="translate(30 -7) rotate(14)">
      <rect x="-114" y="-74" width="228" height="160" rx="18" fill="#fff9e2"/>
      <rect x="-105" y="-65" width="210" height="142" rx="12" stroke="#e9b64a" strokeWidth="2" fill="none"/>
      <path d={sparkle} fill="#7d52ed" transform="translate(0 -10) scale(2)"/>
      <path d={sparkle} fill="#f1af16" transform="translate(46 -24) scale(.6)"/>
      <path d={sparkle} fill="#f1af16" transform="translate(-44 3) scale(.5)"/>
    </g>
    <path d="M-180 57Q0 109 180 57L170 217Q170 253 0 267Q-170 253-170 217Z" fill={`url(#${id}fold)`} stroke="#bea5ff" strokeWidth="2"/>
    <path d="M-38 82Q0 86 38 82V263L0 267L-38 263Z" fill={`url(#${id}foil)`}/>
    <path d="M-180 57Q0 109 180 57" fill="none" stroke="#ffe49b" strokeWidth="4"/>
    <path d={sparkle} transform="translate(172 -72) scale(1.7)" fill="white"/>
    <path d={sparkle} transform="translate(-143 21)" fill={yellow}/>
  </g>;
}

function Ornament({ id }: { id: string }) {
  return <g transform="translate(640 278) scale(.24)">
    <g transform="translate(0 -142) scale(.72)"><Bow id={id}/></g>
    <rect x="-25" y="-142" width="50" height="51" rx="8" fill={`url(#${id}foil)`}/>
    <path d={heart} fill={`url(#${id}gold)`}/>
    <path d="M-155-84C-148-122-91-142-62-113" stroke="white" opacity=".75" strokeWidth="14" fill="none" strokeLinecap="round"/>
    <path d="M-164 17Q0-60 164 17M-134 54Q0-11 134 54" stroke="#fff6bb" strokeWidth="3" fill="none"/>
    <path d={sparkle} transform="translate(131 -129) scale(2)" fill="white" className="wa-shine"/>
    <path d={sparkle} transform="translate(-120 97) scale(1.3)" fill="white"/>
  </g>;
}

// Distribute the first lights across every tier instead of filling the top first.
const tiers = [5, 9, 13, 17, 21].map((size, row) => ({ size, width: 76+row*36, y: 207+row*91 }));
const bulbs = tiers.flatMap(({ size, width, y }) => Array.from({ length: size }, (_, i) => {
  const t = (i+.5)*2/size-1;
  return { x: t*width, y: y+35*(1-t*t) };
}));

function lightPosition(i:number) {
  if (i < bulbs.length) return bulbs[(i*27+54)%bulbs.length];
  i = (i-bulbs.length)%144;
  const { width, y } = tiers[i%tiers.length];
  return {x:((i*89)%149/74-1)*width*.65, y:y-19+(i*61)%29};
}

// Name lanes stay clear of both the message and the artwork, even on a full screen.
const lanes = [[216,144],[630,124],[1060,116],[1064,666],[644,651],[216,664]];
function NameTag({name}:{name:string}) {
  const label = Array.from(name);
  const size = Math.min(29, 630/label.length);
  return <g className="wa-tag">
    <rect x="-183" y="-25" width="366" height="50" rx="25" fill="#291962" fillOpacity=".9" stroke="#c5acff"/>
    <path d={sparkle} transform="translate(-158 0) scale(.5)" fill={yellow}/>
    <text fill="white" fontSize={size} fontWeight="700" textAnchor="middle" y={size*.34}
      textLength={label.length>10 ? Math.min(290,label.length*18) : undefined} lengthAdjust="spacingAndGlyphs">{name}</text>
  </g>;
}

function ThankYouNames() {
  const names = usePresentationStore(s=>s.winterNames);
  const group = useRef<SVGGElement>(null);
  // Lay out in circular coordinates before stretching horizontally. Bounding each
  // label by a disc in that space keeps adjacent tracks clear at every angle.
  const tracks = Math.max(1,Math.ceil(names.length/25));
  const spacing = Math.min(86,150/Math.max(1,tracks-1));
  const radii = Array.from({length:tracks},(_,i)=>249+(i-(tracks-1)/2)*spacing);
  const slots = radii.map((radius,i)=>{
    const end = (i+1)*(radii[0]+radius)/2;
    const at = (v:number)=>Math.round(v*names.length/(249*tracks));
    return {start:at(end-radius),size:at(end)-at(end-radius),radius};
  });
  useEffect(()=>{
    const items = Array.from(group.current!.querySelectorAll<SVGGElement>('.wa-orbiter'),el=>({
      el, radius:Number(el.dataset.radius), angle:Number(el.dataset.angle), speed:Number(el.dataset.speed)
    }));
    if(!items.length) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame=0;
    function move() {
      const t = reduced.matches ? 0 : performance.now()/1000;
      for (const {el,radius,angle,speed} of items) {
        const a = angle+t*speed;
        el.setAttribute('transform',`translate(${1.78*radius*Math.cos(a)} ${radius*Math.sin(a)})`);
      }
      if(!reduced.matches) frame=requestAnimationFrame(move);
    }
    function restart(){cancelAnimationFrame(frame);move();}
    restart();
    reduced.addEventListener('change',restart);
    return ()=>{cancelAnimationFrame(frame);reduced.removeEventListener('change',restart)};
  },[names]);
  return <g transform="translate(640 360)" ref={group}>
    <g className="wa-names">{slots.map(({start,size,radius},i)=>{
      const diameter=Math.min(spacing,2*radius*Math.sin(Math.PI/Math.max(2,size)));
      const font=Math.min(25,diameter*.39);
      const width=diameter*1.41;
      return <g key={i}>
        <ellipse rx={radius*1.78} ry={radius} fill="none" stroke={i%2 ? yellow : '#d4caff'} strokeOpacity=".36" strokeWidth="1.5"/>
        {names.slice(start,start+size).map((name,j)=>{
          const angle=2*Math.PI*(j+.35*i)/size;
          return <g className="wa-orbiter" key={j} data-radius={radius} data-angle={angle} data-speed={(i%2?-1:1)*(19+i*2)/radius}>
            <rect x={-width/2} y={-font*.69} width={width} height={font*1.38} rx={font} fill="#2a1b68" stroke="#bca6ff" strokeOpacity=".55"/>
            <path d={sparkle} transform={`translate(${-width*.39} 0) scale(${font*.013})`} fill={yellow}/>
            <text textAnchor="middle" x={width*.05} y={font*.33} fontWeight="600" fill="white" fontSize={font}
              textLength={Math.min(width*.74,Array.from(name).length*font*.57)} lengthAdjust="spacingAndGlyphs">{name}</text>
          </g>;
        })}
      </g>;
    })}</g>
  </g>;
}

type Spark = {name:string; count:number; round:number};
function LightShow({id,count,round}:{id:string;count:number;round?:number}) {
  const [flights, setFlights] = useState<Spark[]>([]);
  const [waiting,setWaiting] = useState<number>();
  const [arrived,setArrived] = useState(0);
  useEffect(()=>{
    const socket = getSocket();
    const pending:Spark[] = [];
    let timer:number | undefined;
    function launch() {
      const batch = pending.splice(0,lanes.length);
      setWaiting(undefined);
      setFlights(batch);
      if (!batch.length) {timer=undefined;return;}
      timer = window.setTimeout(()=>{
        setArrived(batch[batch.length-1].count);
        timer = window.setTimeout(launch,520);
      },1520);
    }
    function receive(spark:Spark) {
      if (spark.round!==round) return;
      pending.push(spark);
      if (timer===undefined) {
        setWaiting(spark.count);
        timer=window.setTimeout(launch,180);
      }
    }
    socket?.on("winter:spark",receive);
    return ()=>{socket?.off("winter:spark",receive);window.clearTimeout(timer);pending.length=0;};
  },[round]);
  const first = flights[0]?.count ?? waiting;
  const visible = first ? Math.max(arrived,first-1) : count;
  return <>
    <Tree id={id} count={visible} finale={false}/>
    {flights.map(({count:n,name},i)=>{
      const {x,y} = lightPosition(n-1);
      const [sx,sy] = lanes[(i+flights[0].count-1)%lanes.length];
      return <g key={n} transform={`translate(${964+x} ${y})`} className="wa-flight">
        <g className="wa-travel" style={{"--dx":`${sx-964-x}px`,"--dy":`${sy-y}px`} as CSSProperties}>
          <NameTag name={name}/><path className="wa-comet" d={sparkle} fill={yellow}/>
        </g>
        <g className="wa-flash">
          <circle r="68" fill={`url(#${id}glow)`}/><circle r="39" fill="none" stroke={yellow} strokeWidth="2"/>
          <path d={sparkle} fill="white" transform="scale(1.7)"/>
        </g>
      </g>;
    })}
  </>;
}

const Tree = memo(function Tree({ id, count, finale }: { id: string; count: number; finale: boolean }) {
  return <g transform="translate(964 0)">
    <ellipse cy="635" rx="222" ry="24" fill="#130845" opacity=".35"/>
    <rect x="-31" y="553" width="62" height="87" rx="13" fill={`url(#${id}foil)`}/>
    {tiers.map(({ width: w, y }) => <g key={y} transform={`translate(0 ${y})`}>
      <path d={`M0-131 Q${w*.65}-43 ${w} 0 Q0 83 ${-w} 0 Q${-w*.65}-43 0-131`} fill={`url(#${id}fold)`} stroke="#bca2ff" strokeWidth="2"/>
      <path d={`M${-w} 0 Q0 70 ${w} 0`} fill="none" stroke={finale ? yellow : "#d2beff"} strokeWidth="3"/>
    </g>).reverse()}
    {bulbs.map((_, i) => {
      const lit = finale || i < count;
      const { x, y } = lightPosition(i);
      return <g key={i} transform={`translate(${x} ${y})`}>
        {lit && <circle r="22" fill={`url(#${id}glow)`} className="wa-shine" style={{ animationDelay: `-${(x+y)%3}s` }}/>}
        <circle r={lit ? 7 : 5} fill={lit ? "#fffbb0" : "#6249be"} stroke={lit ? yellow : "#cbbaff"}/>
      </g>;
    })}
    {/* A second layer of tiny lights fills the branches after the garland. */}
    {Array.from({ length: finale ? 144 : Math.max(0, Math.min(144, count-bulbs.length)) }, (_, i) => {
      const { x,y } = lightPosition(i+bulbs.length);
      return <circle key={i} cx={x} cy={y} r={i%3+1.5} fill={i%2 ? yellow : "white"}/>;
    })}
    <g transform="translate(0 104)">
      {finale && <circle r="115" className="wa-shine" fill={`url(#${id}glow)`}/>}
      <path d={star} fill={`url(#${id}${finale ? "foil" : "violet"})`} stroke={finale ? "#fffbd9" : "#e4d7ff"} strokeWidth="3"/>
      {finale && <path d={sparkle} fill="white" transform="translate(-12 -11) scale(1.2)"/>}
    </g>
  </g>;
});

function Fireworks() {
  return <g>{[[727,180,1],[1158,270,.87],[610,520,.62],[1171,82,.48]].map(([x,y,r], i) =>
    <g key={i} transform={`translate(${x} ${y}) scale(${r})`}>
      <g className="wa-burst" style={{ animationDelay:`-${i*.83}s` }}>
        {Array.from({ length: 18 }, (_, j) => <path key={j} d={j%2 ? "M0 45V72 M0 86V88" : "M0 69V100 M0 117V121"} transform={`rotate(${j*20})`} stroke={j%2 ? "white" : yellow} strokeWidth="5" strokeLinecap="round"/>)}
      </g>
    </g>)}
  </g>;
}

const copy = {
  gift: ["Ваше", "предсказание", "Какой сюрприз готовит вам 2027 год?", "Откройте подарок на телефоне."],
  thanks: ["Спасибо", "каждому!", "Тем, кто сегодня на сцене, и тем,", "кто остался за кадром. Без вас этот", "год был бы совсем другим."],
  tree: ["Зажжём ёлку", "вместе!", "Зажгите огонёк на телефоне —", "и он появится на нашей ёлке."],
  celebrate: ["С Новым", "2027 годом!", "Спасибо, что вы с нами.", "Пусть в новом году будет ещё больше", "поводов собираться вместе!"]
};

function lightCount(n: number) {
  const word = n%100 >= 11 && n%100 <= 14 ? "огоньков" : n%10 === 1 ? "огонёк" : n%10 >= 2 && n%10 <= 4 ? "огонька" : "огоньков";
  return `${n.toLocaleString("ru-RU")} ${word}`;
}

function Gala({id,credits}:{id:string;credits:boolean}) {
  const names = usePresentationStore(s=>s.winterNames);
  const started = usePresentationStore(s=>s.snapshot?.winter?.sceneStartedAt);
  const first = usePresentationStore(s=>s.deck?.slides[0]);
  const logo = first?.layout==='canvas' ? first.data.elements?.find(e=>e.name==='Логотип')?.imageUrl : undefined;
  const [t,setTime] = useState(0);
  const stars = useRef<SVGGElement>(null);
  const [lit,setLit] = useState<number|null>(null);
  useEffect(()=>{
    // Relative time keeps late displays in sync even if their wall clocks differ.
    const origin=performance.now()-(usePresentationStore.getState().snapshot?.winter?.sceneElapsedMs??0);
    const tick=()=>setTime(Math.max(0,(performance.now()-origin)/1000));
    tick();
    const timer=window.setInterval(tick,credits?33:50);
    return ()=>window.clearInterval(timer);
  },[credits,started]);
  useEffect(()=>{
    if(credits) return;
    const socket=getSocket();
    let timer:number;
    function flash(event:{index:number;started:number}) {
      if(event.started!==started) return;
      const el=stars.current?.querySelector(`[data-star="${event.index}"]`);
      el?.animate([{opacity:1,transform:'scale(1)'},{opacity:1,transform:'scale(2.5)',offset:.22},{opacity:1,transform:'scale(1)'}],1800);
      setLit(event.index);
      clearTimeout(timer); timer=window.setTimeout(()=>setLit(null),2200);
    }
    socket?.on('winter:flash',flash);
    return ()=>{socket?.off('winter:flash',flash); clearTimeout(timer);};
  },[started,credits]);
  const gold='#FFDD2D';
  const n=Math.max(36,names.length);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const points=Array.from({length:credits?0:n},(_,i)=>{
    const a=2*Math.PI*i/n;
    const x=915+268*Math.sin(a)**3, y=342-15*(13*Math.cos(a)-5*Math.cos(2*a)-2*Math.cos(3*a)-Math.cos(4*a));
    const f=reduced?1:Math.min(1,Math.max(0,(t-1.3-(i%7)*.09)/2));
    const ease=f*f*(3-2*f);
    return [x*ease+(640+i*137%565)*(1-ease),y*ease+(72+i*239%555)*(1-ease)];
  });
  const selected=lit??Math.floor(t/2.5)%Math.max(1,names.length);
  const label=names[selected] || 'Core';
  const rows=names.length;
  const shift=Math.min((rows+6)*60+410,t*50);
  const end=shift>=(rows+6)*60+410;
  const fit=(text:string,max:number,size:number)=>Math.min(size,max/Math.max(1,text.length*.64));
  return <svg className="wa-art wa-full" style={{fontFamily:'T-Sans, Arial, sans-serif'}} viewBox="0 0 1280 720" role="img" aria-label={credits?'Финальные титры':'Созвездие команды'}>
    <Paint id={id}/>
    <rect width="1280" height="720" fill="#2B1D86"/>
    <ellipse cx="920" cy="360" rx="490" ry="400" fill={`url(#${id}haze)`} opacity=".55"/>
    <Snow edge/>
    {logo?.startsWith('/uploads/') ? <image href={logo} x="64" y="67" width="187" height="43"/> : <text x="64" y="98" fontWeight="700" fontSize="31" fill="white">Core GALA</text>}
    {Array.from({length:9},(_,i)=><rect key={i} x={64+i*50.67} y="605" rx="10.67" width="40" height="40" fill={credits||i<8?gold:'#5848C3'}/>)}
    <g fill="white" fontSize="86" fontWeight="700" letterSpacing="-3">
      <text x="60" y="281">{credits?end?'Спасибо':'В главных':'Созвездие'}</text>
      <text x="60" y="371" fill={gold}>{credits?end?'каждому!':'ролях':'команды'}</text>
    </g>
    <g fontSize="27" fill="#EDE8F6">
      <text x="64" y="453">{credits?end?'До встречи в новом году!':'Все, кто был с нами в этом году.':'Зажги свою звезду с телефона.'}</text>
      <text x="64" y="491">{credits?'Концерт продолжается.':'Посмотри, как она вспыхнет!'}</text>
    </g>
    {credits ? <g textAnchor="middle" fill="white">
      <defs><linearGradient id={id+'fade'} x2="0%" y2="100%"><stop stopColor="white" stopOpacity="0"/><stop offset=".15" stopColor="white"/><stop offset=".85" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient>
        <mask id={id+'window'}><rect x="540" y="35" width="735" height="650" fill={`url(#${id}fade)`}/></mask></defs>
      <g mask={`url(#${id}window)`}><g transform={`translate(0 ${700-shift})`}>
        {names.map((name,i)=><text key={i} x="909" y={i*60} fontWeight="500" fontSize={fit(name,646,38)}>{name}</text>)}
        <g transform={`translate(909 ${(rows+6)*60})`}>
          <path d={sparkle} transform="translate(0 -35) scale(1.7)" fill={gold}/>
          <text y="35" fontSize="35">Продолжение следует…</text><text y="167" fontWeight="700" fontSize="140" fill={gold}>2027</text>
        </g>
      </g></g>
    </g> : <g ref={stars}>
      <polygon points={points.map(p=>p.join(',')).join(' ')} fill="none" opacity={Math.min(.8,t*.3)} stroke="#c5bbff" strokeWidth="1.7"/>
      {points.map(([x,y],i)=>{
        const index=Math.ceil(i*names.length/n);
        const member=index<names.length && Math.floor(index*n/names.length)===i;
        return <g key={i} transform={`translate(${x} ${y})`}>
          <g data-star={member?index:undefined}>
            {member && <circle r={selected===index?53:24} fill={`url(#${id}glow)`}/>}
            <path d={sparkle} fill={member?gold:'#fff'} transform={`scale(${member?selected===index?1.32:Math.min(.83,46/n):.29})`}/>
          </g>
        </g>;
      })}
      <g textAnchor="middle" fill="white" opacity={Math.min(1,Math.max(0,t-2.8))}>
        <text x="915" y="337" fontSize="19" letterSpacing="3" fill={gold}>{lit===null?'CORE  /  2027':'СЕЙЧАС СИЯЕТ'}</text>
        <text x="915" y="391" fontSize={fit(label,353,42)} fontWeight="700">{label}</text>
      </g>
    </g>}
  </svg>;
}

export const WinterArt = memo(function WinterArt({ scene, count, round }: { scene: Scene; count: number; round?:number }) {
  const id = "winter" + useId().replace(/:/g, "");
  if(scene==='stars'||scene==='credits') return <Gala id={id} credits={scene==='credits'}/>;
  if (scene === "snow") return <svg className="wa-art" viewBox="0 0 1280 720" aria-hidden="true"><Snow edge/></svg>;
  const [first, second, ...body] = copy[scene];
  const finale = scene === "celebrate";
  const title = `${first} ${second}`;
  const tally = lightCount(count);
  return <svg className="wa-art wa-full" viewBox="0 0 1280 720" role="img" aria-label={[title,...body,scene === "tree" ? tally : ""].join(" ")}>
    <Paint id={id}/>
    <rect width="1280" height="720" fill={`url(#${id}sky)`}/>
    {scene === 'thanks' ? <>
      <ellipse cx="640" cy="360" rx="624" ry="360" opacity=".42" fill={`url(#${id}haze)`}/>
      <Snow edge={false}/>
      <ThankYouNames/>
      <g className="wa-copy" textAnchor="middle" fill="white">
        <Ornament id={id}/>
        <text x="640" y="379" fontSize="49" fontWeight="750" letterSpacing="-2">{first} <tspan fill={yellow}>{second}</tspan></text>
        {body.map((line,i)=><text key={line} x="640" y={415+i*24} fontSize="19" fill="#faf8ff">{line}</text>)}
      </g>
    </> : <>
    <ellipse cx="986" cy="327" rx="525" ry="655" fill={`url(#${id}haze)`}/>
    <rect x="646" width="634" height="720" fill={`url(#${id}grid)`}/>
    <g transform="translate(953 357) rotate(-39)" stroke="white" strokeOpacity=".24" fill="none" strokeWidth="2">
      <ellipse rx="394" ry="192"/><ellipse rx="444" ry="217" opacity=".45"/>
    </g>
    <Snow edge={false}/>
    <circle cx="710" cy="428" r="21" fill={`url(#${id}gold)`}/>
    <circle cx="1206" cy="421" r="33" fill={`url(#${id}violet)`}/>
    <circle cx="792" cy="77" r="17" fill={`url(#${id}violet)`}/>
    <circle cx="1164" cy="649" r="12" fill={`url(#${id}gold)`}/>
    {finale && <Fireworks/>}
    <g className="wa-enter">
      {scene === "gift" ? <Present id={id}/> : finale ? <Tree id={id} count={count} finale/> : <LightShow id={id} count={count} round={round}/>}
    </g>
    <g fill="white" className="wa-copy">
      <path d={sparkle} transform="translate(88 78) scale(.86)" fill={yellow}/>
      <text x="120" y="85" fontSize="20" fontWeight="700" letterSpacing="3" fill="#e3ddff">CORE  /  2027</text>
      <g fontSize={scene === "gift" ? 81 : 89} fontWeight="750" letterSpacing="-4">
        <text x="68" y="269">{first}</text>
        <text x="68" y="357" fill={yellow}>{second}</text>
      </g>
      {body.map((line,i) => <text key={line} x="72" y={435+40*i} fontSize="29" fill="#eeeaff" letterSpacing="-.5">{line}</text>)}
      {scene === "tree" && <g transform="translate(72 587)">
        <circle cx="21" r="29" fill={`url(#${id}glow)`}/><path d={sparkle} fill="#fffde0" transform="translate(21 0)"/>
        <text x="66" y="11" fontSize="34" fontWeight="700" fill={yellow}>{tally}</text>
      </g>}
    </g>
    </>}
    <rect className="wa-sweep" width="1280" height="720" fill={`url(#${id}glow)`}/>
  </svg>;
});
