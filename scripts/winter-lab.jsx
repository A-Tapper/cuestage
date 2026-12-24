import {useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import {WinterMusicPanel} from '../apps/web/src/winter/Music';
import './winter-lab.css';

const first='Аня Борис Вера Глеб Даша Евгений Жанна Захар Ирина Кирилл Лена Максим Настя Олег Полина Роман Света Тимур Ульяна Фёдор'.split(' ');
const names=Array.from({length:100},(_,i)=>`${first[i%20]} ${'АКМСР'[Math.floor(i/20)]}.`);
const rooms=[['gift','Подарок'],['thanks','Спасибо каждому'],['tree','Ёлка'],['celebrate','Финал']];
const connect=(deckId,auth)=>io({transports:['websocket'],forceNew:true,auth:{deckId,...auth}});

function Lab({id}) {
  const [snapshot,snapshotTo]=useState(null), [size,resize]=useState(30), [online,onlineTo]=useState(0);
  const [seen,seenTo]=useState([]),[ready,readyTo]=useState(false),[error,fail]=useState('');
  const director=useRef(), bots=useRef([]), frame=useRef(), running=useRef(false), round=useRef();
  const w=snapshot?.winter;
  const send=data=>director.current.emit('winter:set',data);
  useEffect(()=>{
    const socket=director.current=connect(id,{role:'director',pin:LAB_PIN});
    socket.on('connect_error',e=>fail(e.message));
    socket.on('disconnect',()=>fail('Нет связи. Обновите страницу.'));
    socket.on('session:snapshot',s=>{
      fail(''); snapshotTo(s);
      if(s.winter.round!==round.current || s.winter.scene!=='tree') seenTo([]);
      round.current=s.winter.round;
      if(s.winter.scene==='off') socket.emit('winter:set',{scene:'gift'});
    });
    return ()=>socket.disconnect();
  },[id]);
  useEffect(()=>{
    const pool=bots.current=[];
    const update=()=>onlineTo(pool.filter(b=>b.ready).length);
    for(let i=0;i<size;i++) {
      const b=connect(id,{role:'audience',audienceId:`winter-lab-${i}`,name:names[i],qaPaging:true});
      pool.push(b);
      b.on('session:snapshot',()=>{if(!b.ready){b.ready=true;update()}});
      b.on('disconnect',()=>{b.ready=false;update()});
      b.on('connect_error',e=>fail(e.message));
    }
    update();
    return ()=>pool.forEach(b=>b.disconnect());
  },[size,id]);
  useEffect(()=>{
    const inspect=()=>{
      const doc=frame.current.contentDocument;
      if(!doc) return;
      const tree=doc.querySelector('.wa-full[aria-label^="Зажжём"]');
      readyTo(!!tree);
      if(tree && running.current) {
        running.current=false;
        const r=round.current;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          if(r===round.current) bots.current.forEach(b=>b.emit('winter:light',{round:r}));
        }));
      }
      const batch=Array.from(doc.querySelectorAll('.wa-flight text'),el=>el.textContent);
      if(batch.length) seenTo(old=>Array.from(new Set([...old,...batch])));
    };
    const timer=setInterval(inspect,80);
    return ()=>clearInterval(timer);
  },[w?.round,w?.scene,id]);
  function burst(){
    const d=director.current;
    const start=s=>{if(s.winter.round!==w.round && s.winter.scene==='tree'){
      d.off('session:snapshot',start); running.current=true;
    }};
    d.on('session:snapshot',start);
    send({scene:'tree',reset:true});
  }
  const count=seen.filter(n=>names.slice(0,size).includes(n)).length;
  return <main>
    <header><b>✦ CORE / 2027</b><span>Тестовый эфир · только на этом компьютере</span></header>
    <div className="layout"><section>
      <nav>{rooms.map(([scene,title])=><button key={scene} disabled={!w} aria-pressed={w?.scene===scene} onClick={()=>send({scene})}>{title}</button>)}</nav>
      <iframe ref={frame} title="Сцена" src={`/stage/${id}?display=zoom`} allow="autoplay; fullscreen"/>
      <article><div className="tools"><strong>Виртуальный зал</strong>
        <select aria-label="Количество зрителей" value={size} onChange={e=>{resize(+e.target.value);send({reset:true})}}>
          {[0,6,30,50,60,100].map(n=><option key={n} value={n}>{n} зрителей</option>)}
        </select>
        <button className="gold" disabled={!size||!w||online!==size||!!error} onClick={burst}>Зажечь всем сразу</button>
        <button disabled={!w} onClick={()=>send({reset:true})}>Сбросить огни</button></div>
        <p role="status">{error || `В зале: ${online} из ${size} · Огоньков: ${w?.count??0} · Имен на сцене за раунд: ${count} из ${size}`}</p>
        <progress value={count} max={size||1}/>
        <small>Каждый запуск начинает новый раунд. Дождитесь последних вспышек перед финалом. При смене сцены очередь прерывается.</small>
        {ready && seen.length>0 && <details><summary>Какие имена появились?</summary>{seen.join(' · ')}</details>}
      </article>
      {snapshot && <WinterMusicPanel snapshot={snapshot}/>}
    </section><aside><h3>Телефон зрителя</h3><iframe title="Зритель" src={`/join/${id}`}/></aside></div>
  </main>;
}
fetch('/room.json',{cache:'no-store'}).then(r=>r.json()).then(({id})=>{if(id) createRoot(document.querySelector('#root')).render(<Lab id={id}/>)});
