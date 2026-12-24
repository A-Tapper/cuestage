import { memo, useId } from "react";
import "./art.css";

type Scene = "snow" | "gift" | "thanks" | "tree" | "celebrate";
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
  return <g transform="translate(958 364)">
    <path d="M0-365V-120" stroke={yellow} strokeWidth="3"/>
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

function Tree({ id, count, finale }: { id: string; count: number; finale: boolean }) {
  return <g transform="translate(964 0)">
    <ellipse cy="635" rx="222" ry="24" fill="#130845" opacity=".35"/>
    <rect x="-31" y="553" width="62" height="87" rx="13" fill={`url(#${id}foil)`}/>
    {tiers.map(({ width: w, y }) => <g key={y} transform={`translate(0 ${y})`}>
      <path d={`M0-131 Q${w*.65}-43 ${w} 0 Q0 83 ${-w} 0 Q${-w*.65}-43 0-131`} fill={`url(#${id}fold)`} stroke="#bca2ff" strokeWidth="2"/>
      <path d={`M${-w} 0 Q0 70 ${w} 0`} fill="none" stroke={finale ? yellow : "#d2beff"} strokeWidth="3"/>
    </g>).reverse()}
    {bulbs.map((_, i) => {
      const lit = finale || i < count;
      const { x, y } = bulbs[(i*27+54)%bulbs.length];
      return <g key={i} transform={`translate(${x} ${y})`}>
        {lit && <circle r="22" fill={`url(#${id}glow)`} className="wa-shine" style={{ animationDelay: `-${(x+y)%3}s` }}/>}
        <circle r={lit ? 7 : 5} fill={lit ? "#fffbb0" : "#6249be"} stroke={lit ? yellow : "#cbbaff"}/>
      </g>;
    })}
    {/* A second layer of tiny lights fills the branches after the garland. */}
    {Array.from({ length: finale ? 144 : Math.max(0, Math.min(144, count-bulbs.length)) }, (_, i) => {
      const { width, y } = tiers[i%tiers.length];
      const x = ((i*89)%149/74-1)*width*.65;
      return <circle key={i} cx={x} cy={y-19+(i*61)%29} r={i%3+1.5} fill={i%2 ? yellow : "white"}/>;
    })}
    <g transform="translate(0 104)">
      {finale && <circle r="115" className="wa-shine" fill={`url(#${id}glow)`}/>}
      <path d={star} fill={`url(#${id}${finale ? "foil" : "violet"})`} stroke={finale ? "#fffbd9" : "#e4d7ff"} strokeWidth="3"/>
      {finale && <path d={sparkle} fill="white" transform="translate(-12 -11) scale(1.2)"/>}
    </g>
  </g>;
}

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

export const WinterArt = memo(function WinterArt({ scene, count }: { scene: Scene; count: number }) {
  const id = "winter" + useId().replace(/:/g, "");
  if (scene === "snow") return <svg className="wa-art" viewBox="0 0 1280 720" aria-hidden="true"><Snow edge/></svg>;
  const [first, second, ...body] = copy[scene];
  const finale = scene === "celebrate";
  const title = `${first} ${second}`;
  const tally = lightCount(count);
  return <svg className="wa-art wa-full" viewBox="0 0 1280 720" role="img" aria-label={[title,...body,scene === "tree" ? tally : ""].join(" ")}>
    <Paint id={id}/>
    <rect width="1280" height="720" fill={`url(#${id}sky)`}/>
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
    {scene === "gift" ? <Present id={id}/> : scene === "thanks" ? <Ornament id={id}/> : <Tree id={id} count={count} finale={finale}/>}
    <g fill="white">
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
  </svg>;
});
