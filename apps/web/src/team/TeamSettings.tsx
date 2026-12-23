import { artworkUrl } from "../handoff/artwork";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { designArt } from "../handoff/coverArt";
import { useLocation } from "react-router-dom";
import { Check, Copy, Download, Eye, EyeOff, Plus, RefreshCw, Search, Trash2, Upload, UserPlus, X } from "lucide-react";
import type { DesignId, DesignLayout } from "@annual/shared";
import { CheckPresets, readPresets, PresetPreview, type Definition } from "./PresetCheck";
import { MemberAccess } from "./MemberAccess";
import { AgentSetup } from "./AgentSetup";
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
    node.querySelector<HTMLElement>("input,select,textarea,.ts-primary")?.focus();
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

function Secret({label,value,mask=false,close}:{label:string; value:string; mask?:boolean; close():void}) {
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
    <p role="status">{status}</p>
    <footer className="ts-footer">
      <button className="ts-btn" onClick={close}>Готово</button>
      <button className="ts-btn ts-primary" onClick={() => void copy()}>
        {status === "Скопировано" ? <Check size={16}/> : <Copy size={16}/>}Скопировать
      </button>
    </footer>
  </div>;
}

function Members({s}:{s:Settings}) {
  const [selected,setSelected] = useState("");
  const selectedUser = s.users.find(u => u.login === selected);
  const local = /^(localhost|127[.].*|\[::1\])$/.test(location.hostname);
  const [adding,setAdding] = useState(false);
  const [filter,setFilter] = useState("");
  const [scope,setScope] = useState("all");
  const users = s.users.filter(u => {
    const match = (u.displayName + " @" + u.login).toLowerCase().includes(filter.toLowerCase().trim());
    const status = !u.active ? "blocked" : u.pending ? "invited" : "active";
    return match && (scope === "all" || scope === status);
  });
  function close() { setAdding(false); s.clearInvite(); s.clearError(); }
  return <>
    {selectedUser && <Modal busy={s.busy} title="Права участника" close={() => {setSelected("");s.clearError();}}>
      <MemberAccess s={s} person={selectedUser} close={() => {setSelected("");s.clearError();}}/>
    </Modal>}
    <div className="ts-heading ts-tools">
      <label className="ts-search"><Search size={18}/><input type="search" aria-label="Поиск участников" placeholder="Поиск по имени или логину"
        value={filter} onChange={e => setFilter(e.target.value)}/></label>
      <select aria-label="Фильтр участников" className="ts-user-filter" value={scope} onChange={e => setScope(e.target.value)}>
        <option value="all">Все участники</option>
        <option value="active">С доступом</option>
        <option value="invited">Приглашённые</option>
        <option value="blocked">Без доступа</option>
      </select>
      <button className="ts-icon ts-reload" aria-label="Обновить участников" disabled={s.loading || s.busy} onClick={s.refreshUsers}><RefreshCw size={18}/></button>
      <button className="ts-btn ts-primary" disabled={s.busy || s.loading} onClick={() => {s.clearError(); setAdding(true);}}><UserPlus size={19}/>Пригласить</button>
    </div>
    {s.loading && <p role="status">Обновляем список…</p>}
    <div className="ts-people">
      <div aria-hidden="true"><span>Участник</span><span>Роль</span><span>Доступ</span><span>Ключ MCP</span></div>
      {users.map(u => {
        const expired = u.pending && u.active && !!u.inviteExpiresAt && u.inviteExpiresAt <= Date.now();
        const needLink = u.pending && u.active && !u.inviteExpiresAt;
        return <div key={u.login}>
        <div className="ts-person"><span>{u.displayName[0].toUpperCase()}</span>
          <div><strong>{u.displayName}</strong><p>@{u.login}</p></div>
        </div>
        <span>{u.role === "admin" ? "Администратор" : "Участник"}</span>
        <span className="ts-status" data-state={!u.active || expired || needLink ? "off" : u.pending || !u.onboarding.complete ? "pending" : "on"}>
          {!u.active ? "Доступ закрыт" : expired ? "Ссылка истекла" : needLink ? "Нужна ссылка" :
            u.pending ? "Ссылка до " + new Date(u.inviteExpiresAt!).toLocaleDateString("ru", {day:"numeric",month:"short"}) :
            u.onboarding.complete ? "Активен" : "Проходит гид"}
        </span>
        <span className="ts-mcp">{u.hasMcpToken ? "Действует" : "Нет ключа"}</span>
        <div className="ts-user-actions">
          {u.login !== s.user?.login && <button className="ts-text" disabled={s.busy || s.loading}
            onClick={() => {s.clearError();setSelected(u.login);}}>Управлять</button>}
          {u.login === s.user?.login ? <span>Это вы</span> : <>
            {u.active && u.pending && <button className="ts-text" disabled={s.busy || s.loading} onClick={() => {
              if (expired || needLink || window.confirm("Заменить приглашение для @" + u.login + "? Старая ссылка перестанет работать.")) void s.renew(u.login);
            }}>Новая ссылка</button>}
            <button className={"ts-text" + (u.active ? " ts-danger" : "")} disabled={s.busy || s.loading} onClick={async () => {
              const prompt = u.active ? "Закрыть доступ для @" + u.login + "? Сеансы завершатся, ключ и приглашение перестанут работать." :
                "Вернуть доступ для @" + u.login + "? " + (u.pending ? "Понадобится новая ссылка." : "Коллега сможет войти с прежним паролем. Старый ключ не восстановится.");
              if (!window.confirm(prompt) || !(await s.toggle(u.login,!u.active))) return;
              if (!u.active) {
                setScope("all");
                if (u.pending) setSelected(u.login);
              }
            }}>{u.active ? u.pending ? "Отозвать" : "Закрыть доступ" : "Вернуть доступ"}</button>
          </>}
        </div>
      </div>;
      })}
    </div>
    {(filter || scope !== "all") && !users.length && !s.loading && <div className="ts-row">Никого не нашли.
      <button className="ts-text" onClick={() => {setScope("all");setFilter("");}}>Сбросить фильтры</button>
    </div>}
    {(adding || s.invite) && <Modal busy={s.busy} title={s.invite ? "Приглашение готово" : "Пригласить в команду"} close={close}>
      {local && !s.invite && <p className="ts-local">Ссылка работает только на этом компьютере. Для приглашения на другое устройство создайте ссылку в онлайн-версии Studio.</p>}
      {s.invite ? <>
        <p>{local ? "Откройте ссылку в приватном окне на этом компьютере." : "Передайте ссылку коллеге лично."} Логин <strong>@{s.invite.login}</strong>. Ссылка действует 7 дней или до первого входа. После закрытия окна её можно только заменить.</p>
        <Secret label="Ссылка для входа" value={s.invite.url} close={close}/>
      </> : <form onSubmit={e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void s.issue(String(data.get("login")).toLowerCase().trim(),String(data.get("displayName")).trim(),
          data.get("role") === "admin" ? "admin" : "member");
      }}>
        <p>Коллега откроет ссылку и задаст пароль сам.</p>
        <label>Имя<input autoComplete="off" name="displayName" placeholder="Алексей Петров" required maxLength={80}/></label>
        <label>Логин<input autoCapitalize="none" autoComplete="off" name="login" placeholder="alex" required minLength={2} maxLength={32}
          pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{1,31}" aria-describedby="ts-login-hint"/></label>
        <p id="ts-login-hint">От 2 до 32 символов. Начните с латинской буквы или цифры. Допустимы точка, дефис и подчёркивание.</p>
        <label>Роль<select name="role"><option value="member">Участник</option><option value="admin">Администратор</option></select></label>
        <p>Участники создают и показывают презентации. Администраторы также управляют доступом и оформлением команды.</p>
        {s.error && <p role="alert">{s.error}</p>}
        <footer className="ts-footer"><button className="ts-btn ts-primary" disabled={s.busy}>Создать ссылку</button></footer>
      </form>}
    </Modal>}
  </>;
}

function Designs({s}:{s:Settings}) {
  const {packs,enabledPackIds,presets} = s.catalog;
  const [draft,setDraft] = useState<{id?:string; name:string; description?:string}>();
  const [query,setQuery] = useState("");
  const [style,setStyle] = useState<DesignId>(enabledPackIds[0]);
  const [layout,setLayout] = useState<DesignLayout>("auto");
  const [review,setReview] = useState<Definition[]>([]);
  const [issue,setIssue] = useState("");
  const [reading,setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  async function check(file:File) {
    setReading(true); setIssue(""); s.clearError();
    try { setReview(await readPresets(file,s.catalog)); }
    catch (e) { setIssue(e instanceof Error ? e.message : "Не удалось проверить файл."); }
    finally { setReading(false); }
  }
  const layouts = packs.find(p => p.id === style)?.layouts;
  const shared = presets.filter(p => p.shared);
  const shown = shared.filter(p => [p.name,p.description,packs.find(pack => pack.id === p.packId)?.name]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <h2>Стили презентаций</h2>
    <p>Выберите, какие стили команда сможет применять к новым слайдам.</p>
    <div className="ts-packs">
      {packs.map(pack => <button key={pack.id} role="switch" aria-checked={enabledPackIds.includes(pack.id)}
        className={"ts-" + pack.id} onClick={() => {
          const affected = shared.filter(p => p.packId === pack.id).length;
          if (enabledPackIds.includes(pack.id) && (affected || enabledPackIds.length === 1) &&
            !window.confirm("Отключить стиль «" + pack.name + "»? " + (affected ? "Команда не сможет выбрать связанные макеты (" + affected + "). " : "") +
              (enabledPackIds.length === 1 ? "Это последний доступный стиль." : ""))) return;
          void s.togglePack(pack.id);
        }} disabled={s.busy}>
        <img src={artworkUrl(designArt[pack.id])} alt=""/>
        <strong>{pack.name}</strong><span/><small>{pack.description}</small>
      </button>)}
    </div>
    <div className="ts-heading ts-tools">
      <h2>Общие макеты</h2>
      <div className="ts-row">
        <button className="ts-text" onClick={s.downloadExample}><Download size={16}/>Пример JSON</button>
        <input hidden type="file" accept=".json,application/json" ref={file} onChange={e => {
          const selected = e.target.files?.[0];
          if (selected) void check(selected);
          e.target.value = "";
        }}/>
        <button className="ts-btn" disabled={s.busy || reading || !enabledPackIds.length} onClick={() => file.current?.click()}><Upload size={17}/>Загрузить JSON</button>
        <button className="ts-btn ts-primary" disabled={s.busy || reading || !enabledPackIds.length} onClick={() => {
          s.clearError();setIssue("");setLayout("auto");setStyle(enabledPackIds[0]);setDraft({name:""});
        }}><Plus size={18}/>Добавить макет</button>
      </div>
    </div>
    {issue && <p role="alert">{issue}</p>}
    {reading && <p role="status">Проверяем файл…</p>}
    {review.length > 0 && <Modal busy={s.busy} title="Проверка макетов" close={() => {setReview([]);s.clearError();}}>
      <CheckPresets items={review} catalog={s.catalog}/>
      {s.error && <p role="alert">{s.error}</p>}
      <footer className="ts-footer"><button className="ts-btn ts-primary" disabled={s.busy} onClick={async () => {
        if (await s.importPresets(review)) setReview([]);
      }}>Импортировать ({review.length})</button></footer>
    </Modal>}
    {!enabledPackIds.length && <p>Чтобы добавить макет, включите хотя бы один стиль.</p>}
    {!shared.length && <p>Сохраните стиль и расположение элементов как макет. Можно загрузить до 50 макетов одним файлом до 64 КБ.</p>}
    {!!shared.length && <div className="ts-row ts-filter">
      <label className="ts-search"><Search size={18}/><input type="search" value={query} onChange={e => setQuery(e.target.value)}
        aria-label="Поиск макетов" placeholder="Название, задача или стиль"/></label>
      <span>{shared.length} из 50 макетов</span>
      {query && <button className="ts-text" onClick={() => setQuery("")}>Сбросить поиск</button>}
    </div>}
    {!!shared.length && !shown.length && <p>Нет подходящих макетов.</p>}
    <div className="ts-library">
    {shown.map(p => {
      const pack = packs.find(item => item.id === p.packId);
      return <div className="ts-preset" key={p.id}>
        <button className="ts-edit" aria-label={"Изменить макет «" + p.name + "»"} disabled={s.busy}
          onClick={() => {s.clearError();setStyle(p.packId);setLayout(p.layout);setDraft(p);}}>
          <PresetPreview preset={p}/><strong>{p.name}</strong><p>{pack?.name} · {pack?.layouts.find(l => l.id === p.layout)?.name}
          {!enabledPackIds.includes(p.packId) && " · Стиль отключён"}</p><p>{p.description || pack?.layouts.find(l => l.id === p.layout)?.description}</p>
          <span className="ts-text">Изменить</span>
        </button>
        <button className="ts-icon ts-danger" aria-label={"Удалить макет «" + p.name + "»"} disabled={s.busy}
          onClick={() => { if (window.confirm("Удалить общий макет «" + p.name + "» для всей команды?")) void s.removePreset(p.id); }}>
          <Trash2 size={18}/>
        </button>
      </div>;
    })}
    </div>
    {draft && <Modal busy={s.busy} title={draft.id ? "Изменить макет" : "Новый макет"} close={() => {setDraft(undefined);s.clearError();}}>
      <form className="ts-editor" onSubmit={async e => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const name = String(data.get("name")).trim();
        const description = String(data.get("description")).trim();
        if (await s.savePreset({name,description,packId:style,layout},draft.id)) {
          setQuery("");setDraft(undefined);
        }
      }}>
        <div>
          <label>Название<textarea rows={1} name="name" defaultValue={draft.name} placeholder="Итоги квартала" required maxLength={80}/></label>
          <label>Когда использовать<textarea rows={1} name="description" defaultValue={draft.description} placeholder="Сравнение результатов команд" maxLength={256}/></label>
          <label>Стиль<select value={style} onChange={e => setStyle(e.target.value as DesignId)}>
            {packs.map(p => <option disabled={!enabledPackIds.includes(p.id)} key={p.id} value={p.id}>{p.name}{enabledPackIds.includes(p.id) ? "" : " · отключён"}</option>)}
          </select></label>
          <label>Композиция<select name="layout" value={layout} onChange={e => setLayout(e.target.value as DesignLayout)}>{layouts?.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        </div>
        <div>
          <PresetPreview preset={{packId:style,layout}}/>
          <p>{layouts?.find(l => l.id === layout)?.description}</p>
          {!enabledPackIds.includes(style) && <p>Выберите доступный стиль или вернитесь в каталог и включите этот стиль.</p>}
          {s.error && <p role="alert">{s.error}</p>}
          <footer className="ts-footer"><button className="ts-btn ts-primary" disabled={s.busy || !enabledPackIds.includes(style)}>Сохранить для команды</button></footer>
        </div>
      </form>
    </Modal>}
  </>;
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
  useEffect(() => { document.title = (admin ? "Управление" : "Подключить агента") + " · CoreStudio"; },[admin]);
  return <div className="ts-page">
    <TeamHeader/>
    <main>
      {admin && <>
        <h1>Управление командой</h1>
        <div className="ts-switch">
          <button aria-pressed={!design} onClick={() => {s.clearError();setDesign(false);}}>Участники</button>
          <button aria-pressed={design} onClick={() => {s.clearError();setDesign(true);}}>Оформление</button>
        </div>
      </>}
      {s.error && <p role="alert">{s.error}</p>}
      {notice && <p className="ts-notice" role="status">{notice}</p>}
      {admin ? design ? <Designs s={s}/> : <Members s={s}/> : <AgentSetup s={s}/>}
      {s.token && <Modal busy={s.busy} title="Сохраните ключ" close={s.clearToken}>
        <p>Скопируйте его в хранилище секретов. После закрытия окна получить значение ещё раз не получится.</p>
        <Secret label="CUESTAGE_TOKEN" value={s.token} mask close={s.clearToken}/>
      </Modal>}
    </main>
  </div>;
}
