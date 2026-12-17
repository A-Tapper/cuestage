import { useEffect, useRef, useState, type ReactNode } from "react";
import { designArt } from "../handoff/coverArt";
import { useLocation } from "react-router-dom";
import { Check, Copy, Download, Eye, EyeOff, FileArchive, KeyRound, Plus, Search, Trash2, Upload, UserPlus, X } from "lucide-react";
import type { DesignId, DesignLayout } from "@annual/shared";
import { TeamHeader } from "./Logo";
import { useTeamSettings } from "./useTeamSettings";
import "./teamSettings.css";

type Settings = ReturnType<typeof useTeamSettings>;

function Modal({title, busy, close, children}: {
  title:string; busy:boolean; close():void; children:ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={dialog} className="ts-modal" aria-labelledby="ts-modal-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div className="ts-heading">
      <h2 id="ts-modal-title">{title}</h2>
      <button className="ts-icon" disabled={busy} aria-label="Закрыть" onClick={close}><X size={20}/></button>
    </div>
    {children}
  </dialog>;
}

function Secret({label,value,mask=false}:{label:string; value:string; mask?:boolean}) {
  const [hidden,setHidden] = useState(mask);
  const [status,setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Скопировано");
    } catch {
      setHidden(false);
      input.current?.focus();
      input.current?.select();
      setStatus("Скопируйте выделенный текст вручную.");
    }
  }
  return <div className="ts-secret">
    <label htmlFor="ts-output">{label}</label>
    <div>
      <input id="ts-output" ref={input} autoComplete="off" spellCheck={false} value={value} readOnly
        onFocus={e => e.target.select()} type={hidden ? "password" : "text"}/>
      {mask && <button className="ts-icon" aria-label={hidden ? "Показать ключ" : "Скрыть ключ"} onClick={() => setHidden(!hidden)}>
        {hidden ? <Eye size={19}/> : <EyeOff size={19}/>}
      </button>}
    </div>
    <button className="ts-btn ts-primary" onClick={() => void copy()}>
      {status === "Скопировано" ? <Check size={18}/> : <Copy size={18}/>}Скопировать
    </button>
    <p role="status">{status}</p>
  </div>;
}

function Members({s}:{s:Settings}) {
  const [adding,setAdding] = useState(false);
  const [filter,setFilter] = useState("");
  const users = s.users.filter(u => (u.displayName + " @" + u.login).toLowerCase().includes(filter.toLowerCase().trim()));
  function close() { setAdding(false); s.clearInvite(); }
  return <>
    <div className="ts-heading ts-tools">
      <label className="ts-search"><Search size={18}/><input type="search" aria-label="Поиск участников" placeholder="Поиск по имени или логину"
        value={filter} onChange={e => setFilter(e.target.value)}/></label>
      <button className="ts-btn ts-primary" disabled={s.busy} onClick={() => setAdding(true)}><UserPlus size={19}/>Пригласить</button>
    </div>
    <div className="ts-people">
      <div aria-hidden="true"><span>Участник</span><span>Роль</span><span>Статус</span></div>
      {users.map(u => <div key={u.login}>
        <div className="ts-person"><span>{u.displayName[0].toUpperCase()}</span>
          <div><strong>{u.displayName}</strong><p>@{u.login}</p></div>
        </div>
        <span>{u.role === "admin" ? "Администратор" : "Участник"}</span>
        <span className="ts-status" data-state={!u.active ? "off" : u.pending || !u.onboarding.complete ? "pending" : "on"}>
          {!u.active ? "Доступ закрыт" : u.pending ? "Ожидает входа" : u.onboarding.complete ? "Активен" : "Проходит демо"}
        </span>
        <div className="ts-user-actions">
          {u.login === s.user?.login ? <span>Это вы</span> : <>
            {u.active && u.pending && <button className="ts-text" disabled={s.busy} onClick={() => {
              if (window.confirm("Заменить приглашение для @" + u.login + "? Старая ссылка перестанет работать.")) void s.renew(u.login);
            }}>Новая ссылка</button>}
            <button className={"ts-text" + (u.active ? " ts-danger" : "")} disabled={s.busy} onClick={() => {
              if (!u.active || window.confirm("Закрыть доступ для @" + u.login + "? Сеансы завершатся, ключ и приглашение перестанут работать.")) {
                void s.toggle(u.login,!u.active);
              }
            }}>{u.active ? u.pending ? "Отозвать" : "Закрыть доступ" : "Вернуть доступ"}</button>
          </>}
        </div>
      </div>)}
    </div>
    {filter && !users.length && <p>Никого не нашли. Попробуйте другой запрос.</p>}
    {(adding || s.invite) && <Modal busy={s.busy} title={s.invite ? "Приглашение готово" : "Пригласить в команду"} close={close}>
      {s.invite ? <>
        <p>Отправьте ссылку и логин <strong>@{s.invite.login}</strong> коллеге лично. Ссылка действует 7 дней или до первого входа. После закрытия окна её можно только заменить.</p>
        <Secret label="Ссылка для входа" value={s.invite.url}/>
        <button className="ts-text" onClick={close}>Готово</button>
      </> : <form onSubmit={e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void s.issue(String(data.get("login")).toLowerCase().trim(),String(data.get("displayName")).trim(),
          data.get("role") === "admin" ? "admin" : "member");
      }}>
        <p>Создайте персональную ссылку и передайте её коллеге. Пароль он задаст сам.</p>
        <label>Имя<input autoComplete="off" name="displayName" placeholder="Алексей Петров" required maxLength={80}/></label>
        <label>Логин<input autoCapitalize="none" autoComplete="off" name="login" placeholder="alex" required minLength={2} maxLength={32}
          pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{1,31}" aria-describedby="ts-login-hint"/></label>
        <p id="ts-login-hint">От 2 до 32 символов. Начните с латинской буквы или цифры. Допустимы точка, дефис и подчёркивание.</p>
        <label>Роль<select name="role"><option value="member">Участник</option><option value="admin">Администратор</option></select></label>
        {s.error && <p role="alert">{s.error}</p>}
        <button className="ts-btn ts-primary" disabled={s.busy}>Создать ссылку</button>
      </form>}
    </Modal>}
  </>;
}

function Designs({s}:{s:Settings}) {
  const {packs,enabledPackIds,presets} = s.catalog;
  const [creating,setCreating] = useState(false);
  const [style,setStyle] = useState<DesignId>(enabledPackIds[0]);
  const file = useRef<HTMLInputElement>(null);
  const layouts = packs.find(p => p.id === style)?.layouts;
  const shared = presets.filter(p => p.shared);
  return <>
    <h2>Стили презентаций</h2>
    <p>Выберите, какие стили команда сможет применять к новым слайдам.</p>
    <div className="ts-packs">
      {packs.map(pack => <button key={pack.id} role="switch" aria-checked={enabledPackIds.includes(pack.id)}
        className={"ts-" + pack.id} onClick={() => void s.togglePack(pack.id)} disabled={s.busy}>
        <img src={"/brand/" + designArt[pack.id] + ".webp"} alt=""/>
        <strong>{pack.name}</strong><span/>
      </button>)}
    </div>
    <div className="ts-heading ts-tools">
      <h2>Общие макеты</h2>
      <div className="ts-row">
        <button className="ts-text" onClick={s.downloadExample}><Download size={16}/>Пример JSON</button>
        <input hidden type="file" accept=".json,application/json" ref={file} onChange={e => {
          const selected = e.target.files?.[0];
          if (selected) void s.importPresets(selected);
          e.target.value = "";
        }}/>
        <button className="ts-btn" disabled={s.busy || !enabledPackIds.length} onClick={() => file.current?.click()}><Upload size={17}/>Загрузить JSON</button>
        <button className="ts-btn ts-primary" disabled={s.busy || !enabledPackIds.length} onClick={() => {
          setStyle(enabledPackIds[0]); setCreating(true);
        }}><Plus size={18}/>Добавить макет</button>
      </div>
    </div>
    {!enabledPackIds.length && <p>Чтобы добавить макет, включите хотя бы один стиль.</p>}
    {!shared.length && <p>Сохраните стиль и расположение элементов как макет. Можно загрузить до 50 макетов одним файлом до 64 КБ.</p>}
    {shared.map(p => {
      const pack = packs.find(item => item.id === p.packId);
      return <div className="ts-preset" key={p.id}>
        <div><strong>{p.name}</strong><p>{pack?.name} · {pack?.layouts.find(l => l.id === p.layout)?.name}
          {!enabledPackIds.includes(p.packId) && " · Стиль отключён"}</p></div>
        <button className="ts-icon ts-danger" aria-label={"Удалить макет «" + p.name + "»"} disabled={s.busy}
          onClick={() => { if (window.confirm("Удалить общий макет «" + p.name + "» для всей команды?")) void s.removePreset(p.id); }}>
          <Trash2 size={18}/>
        </button>
      </div>;
    })}
    {creating && <Modal busy={s.busy} title="Новый макет" close={() => setCreating(false)}>
      <form onSubmit={async e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (await s.savePreset(String(data.get("name")).trim(),style,data.get("layout") as DesignLayout)) setCreating(false);
      }}>
        <label>Название<input name="name" placeholder="Итоги квартала" required maxLength={80}/></label>
        <label>Стиль<select value={style} onChange={e => setStyle(e.target.value as DesignId)}>
          {packs.filter(p => enabledPackIds.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>Композиция<select name="layout">{layouts?.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        {s.error && <p role="alert">{s.error}</p>}
        <button className="ts-btn ts-primary" disabled={s.busy}>Сохранить для команды</button>
      </form>
    </Modal>}
  </>;
}

function Agent({s}:{s:Settings}) {
  const active = s.user?.hasMcpToken;
  return <div className="ts-agent">
    <div className="ts-hero">
      <div><h1>Подключить агента</h1>
        <p>Дайте агенту правила оформления CueStage. Для работы с презентациями в Studio подключите MCP.</p></div>
      <img src="/brand/illus/skill.webp" alt=""/>
    </div>
    <section>
      <h2>Работа на компьютере</h2>
      <p>Для подготовки и просмотра черновика ключ не нужен.</p>
      <div className="ts-downloads">
        <div><FileArchive size={24}/><h3>Навык для агента</h3>
          <p>Распакуйте архив и добавьте папку <code>cuestage</code> в каталог навыков агента. Попросите собрать черновик в формате <code>.cue.json</code>.</p>
          <a className="ts-btn" download href="/api/team/skill.zip"><Download size={17}/>Скачать навык</a>
        </div>
        <div><FileArchive size={24}/><h3>Офлайн-редактор</h3>
          <p>Распакуйте архив и запустите <code>python3 start.py</code> из его папки. Фирменные шрифты и иллюстрации внутри. Используйте только в команде.</p>
          <a className="ts-btn" download href="/api/team/brand.zip"><Download size={17}/>Скачать редактор</a>
        </div>
      </div>
    </section>
    <section>
      <h2>Доступ к Studio через MCP</h2>
      <p>Агент сможет работать с проектами от вашего имени. Подключайте только доверенный клиент.</p>
      <div className="ts-key">
        <KeyRound size={24}/><div><h3>Личный ключ</h3><p>{active ? "Ключ действует" : "Ключ не создан"}</p></div>
        <div className="ts-row">
          {active && <button className="ts-text ts-danger" disabled={s.busy} onClick={() => {
            if (window.confirm("Отозвать ключ? Агент потеряет доступ к Studio.")) void s.revokeToken();
          }}>Отозвать</button>}
          <button className="ts-btn ts-primary" disabled={s.busy} onClick={() => {
            if (!active || window.confirm("Заменить ключ? Предыдущий ключ сразу перестанет работать.")) void s.rotateToken();
          }}>{active ? "Заменить ключ" : "Создать ключ"}</button>
        </div>
      </div>
      <ol>
        <li><a download href="/api/team/mcp.zip">Скачайте MCP-сервер</a> и распакуйте архив. Понадобится Node.js 22 или новее.</li>
        <li>В клиенте агента выберите транспорт <code>stdio</code>, команду <code>node</code> и передайте полный путь к <code>server.mjs</code> как аргумент.</li>
        <li>Задайте <code>CUESTAGE_URL={location.origin}</code>. Передайте <code>CUESTAGE_TOKEN</code> из хранилища секретов в окружение процесса. Не вставляйте ключ в чат или репозиторий.</li>
        <li>Перезапустите клиент и попросите агента вызвать <code>cuestage_get_style_packs</code>. В ответе появится каталог стилей.</li>
      </ol>
      <details><summary>Команды агента</summary>
        <dl>
          <dt>cuestage_list_decks</dt><dd>Показать доступные презентации.</dd>
          <dt>cuestage_get_design_guide</dt><dd>Прочитать правила оформления.</dd>
          <dt>cuestage_sync_offline_kit</dt><dd>Скачать редактор с актуальными стилями и макетами на компьютер агента.</dd>
          <dt>cuestage_publish_local_project</dt><dd>Загрузить локальный проект в Studio по вашему поручению.</dd>
          <dt>cuestage_start_broadcast</dt><dd>Запустить эфир по отдельной команде.</dd>
        </dl>
      </details>
    </section>
    {s.token && <Modal busy={s.busy} title="Сохраните ключ" close={s.clearToken}>
      <p>Скопируйте его в хранилище секретов. После закрытия окна получить значение ещё раз не получится.</p>
      <Secret label="CUESTAGE_TOKEN" value={s.token} mask/>
      <button className="ts-text" onClick={s.clearToken}>Готово</button>
    </Modal>}
  </div>;
}

export default function TeamSettings() {
  const s = useTeamSettings();
  const admin = useLocation().pathname === "/admin";
  const [design,setDesign] = useState(false);
  const [notice,setNotice] = useState("");
  useEffect(() => {
    if (!s.notice || s.invite || s.token) { setNotice(""); return; }
    setNotice(s.notice);
    const id = window.setTimeout(() => setNotice(""),4500);
    return () => window.clearTimeout(id);
  },[s.notice]);
  useEffect(() => { document.title = (admin ? "Управление" : "Подключить агента") + " · CueStage"; },[admin]);
  return <div className="ts-page">
    <TeamHeader/>
    <main>
      {admin && <>
        <h1>Управление командой</h1>
        <div className="ts-switch">
          <button aria-pressed={!design} onClick={() => setDesign(false)}>Участники</button>
          <button aria-pressed={design} onClick={() => setDesign(true)}>Оформление</button>
        </div>
      </>}
      {s.error && <p role="alert">{s.error}</p>}
      {notice && <p className="ts-notice" role="status">{notice}</p>}
      {admin ? design ? <Designs s={s}/> : <Members s={s}/> : <Agent s={s}/>}
    </main>
  </div>;
}
