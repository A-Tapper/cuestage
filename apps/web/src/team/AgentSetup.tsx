import { artworkUrl } from "../handoff/artwork";
import { useEffect, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { Check, Copy, Download, FileArchive, KeyRound, Lock, Radio, RotateCw } from "lucide-react";
import { AgentFileCheck } from "./AgentFileCheck";
import "./agentSetup.css";
import { api, useTeam, type Session } from "./api";
import type { useTeamSettings } from "./useTeamSettings";

const timestamp = new Intl.DateTimeFormat("ru", {day:"numeric",month:"long",hour:"2-digit",minute:"2-digit",second:"2-digit"});
const request = "Собери из моих материалов презентацию для команды по правилам CueStage. Если цель и аудитория понятны из материалов, сразу подготовь файл .cue.json. Уточняй только то, без чего нельзя сделать презентацию. Не добавляй неподтверждённых цифр и ничего не публикуй.";
const checkRequest = "Вызови cuestage_get_style_packs и покажи доступные мне стили CueStage. Ничего не меняй.";

function CopyBox({value,label}:{value:string;label:string}) {
  const [copied,setCopied] = useState("");
  return <div className="ts-copybox">
    {value === request || value === checkRequest ? <div>{value}</div> : <code>{value}</code>}
    <button className="ts-text" onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setCopied("Скопировано");
      } catch { setCopied("Выделите текст и скопируйте вручную"); }
    }}>{copied === "Скопировано" ? <Check size={16}/> : <Copy size={16}/>}{copied || label}</button>
  </div>;
}

function Connection() {
  const {user,refresh} = useTeam();
  const [watch,setWatch] = useState<"init" | "waiting">();
  const [baseline,setBaseline] = useState(0);
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const last = user?.mcpLastUsedAt ?? 0;
  const created = user?.mcpTokenCreatedAt;
  useEffect(() => {
    if (!watch) return;
    let mounted = true;
    let timer = 0;
    const started = Date.now();
    async function poll() {
      if (!watch) return;
      try {
        const {user:remote} = await api<Session>("/api/auth/session");
        if (!mounted) return;
        if (!remote || remote.login !== user?.login || remote.mcpTokenCreatedAt !== created || !remote.hasMcpToken) {
          setError("Доступ изменился. Обновите настройки агента и повторите проверку.");
          setWatch(undefined);
          void refresh();
          return;
        }
        if (watch === "init") {
          setBaseline(remote.mcpLastUsedAt ?? 0);
          setWatch("waiting");
          return;
        }
        if ((remote.mcpLastUsedAt ?? 0) > baseline) {
          setStatus("Studio получила новый запрос с вашим ключом.");
          setWatch(undefined);
          void refresh();
          return;
        }
        if (Date.now() - started >= 60000) {
          setError("За минуту новых запросов не было. Проверьте путь к серверу, адрес Studio и переменные окружения.");
          setWatch(undefined);
          return;
        }
        timer = window.setTimeout(poll,2500);
      } catch {
        if (!mounted) return;
        setWatch(undefined);
        setError("Нет связи со Studio. Проверьте сеть и попробуйте ещё раз.");
      }
    }
    void poll();
    return () => { mounted = false; window.clearTimeout(timer); };
  }, [watch,user?.login,created,refresh,baseline]);
  return <div className="ts-connection">
    <div className="ts-key">
      <Radio size={24}/>
      <div aria-live="polite">
        <h3>{watch === "init" ? "Подготовка проверки" : watch ? "Ждём новый запрос" : last ? "Ключ использован" : "Запросов пока нет"}</h3>
        <p>{watch === "init" ? "Получаем последнее время обращения…" : watch ? "В течение минуты отправьте агенту команду выше." :
          last ? "Последний запрос " + timestamp.format(last) : "Запустите проверку и отправьте команду агенту."}</p>
      </div>
      <button className="ts-btn ts-primary" onClick={() => {
        setError(""); setStatus("");
        setWatch(watch ? undefined : "init");
      }}><RotateCw size={16}/>{watch ? "Остановить" : "Проверить подключение"}</button>
    </div>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function AgentSetup({s}:{s:ReturnType<typeof useTeamSettings>}) {
  const active = !!s.user?.hasMcpToken;
  const { hash } = useLocation();
  const [studio,setStudio] = useState(active);
  const [client,setClient] = useState("codex");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");
  useEffect(() => {
    if (hash === "#security") {
      document.getElementById("security")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [hash]);
  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwError("");
    setPwSuccess("");
    if (newPassword.length < 12 || newPassword.length > 256) {
      setPwError("Новый пароль должен содержать от 12 до 256 символов.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("Новые пароли не совпадают.");
      return;
    }
    const ok = await s.changePassword(currentPassword, newPassword);
    if (ok) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess("Пароль обновлён. Остальные активные сеансы завершены.");
    }
  };
  const install = "python3 install.py --client " + client;
  const config = JSON.stringify({command:"node",args:["/путь/к/server.mjs"],env:{CUESTAGE_URL:location.origin}}, null, 2);
  return <div className="ts-agent">
    <div className="ts-hero">
      <div><h1>Подключить агента</h1>
        <p>Для черновика на компьютере хватит навыка CueStage. Чтобы агент работал с проектами команды, подключите Studio через MCP.</p></div>
      <img src={artworkUrl("illus/skill")} alt=""/>
    </div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 12, marginBottom: 16 }}>
      <div style={{ padding: 14, borderRadius: 14, border: "1px solid #e6e2f0", background: "#fff" }}>
        <strong style={{ display: "block", marginBottom: 4 }}>Онлайн · Studio + Эфир</strong>
        <p style={{ margin: 0, fontSize: 13, color: "#57526b" }}>
          Командная работа, все 18 макетов, холсты/видео/HTML, импорт PPTX/PDF, пульт ведущего, сцена Zoom и зал по QR.
        </p>
      </div>
      <div style={{ padding: 14, borderRadius: 14, border: "1px solid #e6e2f0", background: "#faf9fd" }}>
        <strong style={{ display: "block", marginBottom: 4 }}>Локально · Агент + Офлайн</strong>
        <p style={{ margin: 0, fontSize: 13, color: "#57526b" }}>
          Приватная сборка с ИИ-агентом без выгрузки исходников, автономная репетиция на <code>127.0.0.1</code> и двусторонний перенос через <code>.cuestage.zip</code> и <code>node sync.mjs pull / push</code>.
        </p>
      </div>
    </div>
    <div className="ag-status" role="status">
      <Radio size={18}/>
      {!active ? "MCP · ключ не создан" : s.user?.mcpLastUsedAt ? "MCP · последний запрос " + timestamp.format(s.user.mcpLastUsedAt) : "MCP · ключ создан, запросов пока нет"}
    </div>
    <div className="ts-switch" role="group" aria-label="Режим работы">
      <button aria-pressed={!studio} onClick={() => setStudio(false)}>На компьютере</button>
      <button aria-pressed={studio} onClick={() => setStudio(true)}>Studio через MCP</button>
    </div>
    {!studio ? <div className="ts-steps">
      <section><h2>Добавьте навык CueStage</h2>
        <p>Скачайте и распакуйте архив на компьютере с агентом. Для работы с локальным черновиком ключ не нужен.</p>
        <a className="ts-btn ts-primary" download href="/api/team/skill.zip"><Download size={17}/>Скачать навык</a>
        <details open><summary>Как установить навык</summary>
          <p>Откройте терминал в распакованной папке рядом с файлом <code>install.py</code>. Выполните одну команду для вашего клиента.</p>
          <p><strong>Codex</strong></p>
          <CopyBox value="python3 install.py --client codex" label="Скопировать для Codex"/>
          <p><strong>Claude Code</strong></p>
          <CopyBox value="python3 install.py --client claude" label="Скопировать для Claude Code"/>
          <p><strong>Другой клиент</strong></p>
          <p>В настройках навыков выберите импорт из папки. Укажите распакованную папку <code>cuestage</code> с файлом <code>SKILL.md</code>. Если клиент не поддерживает импорт, приложите этот файл к чату.</p>
          <p>Откройте новый чат и попросите агента использовать навык CueStage.</p>
        </details>
      </section>
      <section><h2>Передайте материалы</h2>
        <p>Приложите исходный текст или таблицу к сообщению и отправьте агенту этот запрос.</p>
        <CopyBox label="Скопировать запрос" value={request}/>
      </section>
      <section><h2>Проверьте черновик</h2>
        <AgentFileCheck/>
        <details><summary>Работа без сети</summary>
          <p>Распакуйте архив и выполните <code>python3 start.py</code> в его папке. Шрифты и иллюстрации предназначены для команды.</p>
          <a className="ts-btn" download href="/api/team/brand.zip"><FileArchive size={17}/>Скачать редактор</a>
        </details>
      </section>
    </div> : <div className="ts-steps">
      <section><h2>Скачайте навык и MCP-сервер</h2>
        <p>Выберите клиент на компьютере с macOS или Linux. Понадобятся его командная строка (CLI), Python 3.9+ и Node.js 22+.</p>
        <div className="ag-client" role="group" aria-label="Клиент агента">
          <button aria-pressed={client === "codex"} onClick={() => setClient("codex")}>Codex</button>
          <button aria-pressed={client === "claude"} onClick={() => setClient("claude")}>Claude Code</button>
        </div>
        <a className="ts-btn ts-primary" download href="/api/team/agent.zip"><Download size={17}/>Скачать Skill и MCP</a>
        <p>Распакуйте архив. Откройте терминал в папке с файлом <code>install.py</code>.</p>
        <details><summary>Другой клиент или ручная настройка</summary>
          <p>Установите навык по инструкции на вкладке «На компьютере». Распакуйте MCP-сервер и создайте в клиенте сервер CueStage с транспортом <code>stdio</code>. Укажите полный путь к файлу <code>server.mjs</code>.</p>
          <a className="ts-btn" download href="/api/team/mcp.zip"><Download size={17}/>Скачать MCP-сервер</a>
          <CopyBox value={config} label="Скопировать настройки"/>
          <p>Передайте личный ключ через переменную окружения процесса <code>CUESTAGE_TOKEN</code> из хранилища секретов. Пропустите шаг 3.</p>
        </details>
      </section>
      <section><h2>Подготовьте личный ключ</h2>
        <p>Агент получит доступ к проектам от вашего имени. Сохраните ключ в хранилище секретов. Не вставляйте его в чат или команду.</p>
        <div className="ts-key">
          <KeyRound size={24}/><div><h3>Личный ключ</h3><p>{active ? s.user?.mcpTokenCreatedAt ?
            "Создан " + timestamp.format(s.user.mcpTokenCreatedAt) : "Ключ действует" : "Ключ не создан"}</p></div>
          <div className="ts-row">
            {active && <button className="ts-text ts-danger" disabled={s.busy} onClick={() => {
              if (window.confirm("Отозвать ключ? Агент потеряет доступ к Studio.")) void s.revokeToken();
            }}>Отозвать</button>}
            <button className="ts-btn ts-primary" disabled={s.busy} onClick={() => {
              if (!active || window.confirm("Заменить ключ? Предыдущий ключ сразу перестанет работать.")) void s.rotateToken();
            }}>{active ? "Заменить ключ" : "Создать ключ"}</button>
          </div>
        </div>
      </section>
      <section><h2>Запустите установку</h2>
        <p>Выполните команду в терминале и вставьте ключ только по запросу. Ввод скрыт. Установщик сохранит ключ без шифрования в <code>~/.cuestage/{client}/</code> с доступом только для владельца.</p>
        <CopyBox key={client} value={install + " --url " + location.origin} label="Скопировать команду установки"/>
        <p>Установщик проверит доступ к стилям, добавит навык и зарегистрирует сервер в {client === "codex" ? "Codex" : "Claude Code"}.</p>
        <details key={"help-" + client}><summary>Уже установили или заменили ключ?</summary>
          <p>Для проверки установки выполните команду из той же папки.</p>
          <CopyBox value={install + " --check"} label="Скопировать диагностику"/>
          <p>Если заменили ключ, обновите его в каждом подключённом клиенте. Выберите клиент в первом шаге и выполните команду.</p>
          <CopyBox value={install + " --renew"} label="Скопировать команду замены"/>
        </details>
      </section>
      <section><h2>Проверьте подключение</h2>
        <p>Перезапустите клиент. Нажмите «Проверить подключение», дождитесь начала проверки и отправьте запрос в новом чате. Сверьте список стилей в ответе. Studio видит время обращения по ключу.</p>
        <CopyBox value={checkRequest} label="Скопировать команду"/>
        {active ? <Connection key={s.user?.mcpTokenCreatedAt}/> : <p>Проверка станет доступна после создания ключа.</p>}
        <details><summary>Команды агента</summary>
          <dl>
            <dt>cuestage_list_decks</dt><dd>Показать доступные презентации.</dd>
            <dt>cuestage_get_design_guide</dt><dd>Прочитать правила оформления.</dd>
            <dt>cuestage_sync_offline_kit</dt><dd>Скачать редактор со стилями и макетами на компьютер агента.</dd>
            <dt>cuestage_publish_local_project</dt><dd>Загрузить локальный проект в Studio по вашему поручению.</dd>
            <dt>cuestage_start_broadcast</dt><dd>Запустить эфир по отдельной команде.</dd>
          </dl>
        </details>
      </section>
      <section><h2>Соберите первый черновик</h2>
        <p>Приложите текст или таблицу к сообщению для агента.</p>
        <CopyBox label="Скопировать запрос" value={request}/>
        <AgentFileCheck/>
      </section>
    </div>}
    <section id="security">
      <h2><Lock size={22} style={{ display: "inline", verticalAlign: "-3px", marginRight: "8px" }} />Пароль и безопасность</h2>
      <p>Обновите пароль учётной записи. После смены пароля все остальные ваши сеансы будут завершены.</p>
      <form onSubmit={e => void handlePasswordSubmit(e)} style={{ display: "grid", gap: "12px", maxWidth: "420px", marginTop: "16px" }}>
        <label style={{ display: "grid", gap: "6px", fontSize: "14px", fontWeight: 500 }}>
          Текущий пароль
          <input type="password" autoComplete="current-password" required value={currentPassword}
            onChange={e => setCurrentPassword(e.target.value)} disabled={s.busy} />
        </label>
        <label style={{ display: "grid", gap: "6px", fontSize: "14px", fontWeight: 500 }}>
          Новый пароль (минимум 12 символов)
          <input type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={newPassword}
            onChange={e => setNewPassword(e.target.value)} disabled={s.busy} />
        </label>
        <label style={{ display: "grid", gap: "6px", fontSize: "14px", fontWeight: 500 }}>
          Повторите новый пароль
          <input type="password" autoComplete="new-password" required minLength={12} maxLength={256} value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)} disabled={s.busy} />
        </label>
        {pwError && <p role="alert">{pwError}</p>}
        {pwSuccess && <p role="status">{pwSuccess}</p>}
        <div>
          <button type="submit" className="ts-btn ts-primary" disabled={s.busy}>Сменить пароль</button>
        </div>
      </form>
    </section>
  </div>;
}
