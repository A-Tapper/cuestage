import { useState } from "react";
import type { TeamUser } from "./api";
import type { useTeamSettings } from "./useTeamSettings";

type Settings = ReturnType<typeof useTeamSettings>;
const date = (value:number) => new Date(value).toLocaleString("ru", {dateStyle:"medium",timeStyle:"short"});

export function MemberAccess({s,person,close}:{s:Settings;person:TeamUser;close():void}) {
  const [role,setRole] = useState(person.role);
  const [revoke,setRevoke] = useState(false);
  const [resetting,setResetting] = useState(false);
  const changed = role !== person.role;
  const pending = person.pending && person.active;
  const busyAction = revoke || resetting;
  return <>
    <p><strong>{person.displayName}</strong> · @{person.login}</p>
    <dl className="ts-summary">
      <dt>Доступ</dt><dd>{!person.active ? "Закрыт" : !pending ? "Открыт" :
        !person.inviteExpiresAt ? "Нужна новая ссылка" : person.inviteExpiresAt <= Date.now() ? "Ссылка истекла" :
        "Ссылка до " + date(person.inviteExpiresAt)}</dd>
      <dt>Гид</dt><dd>{person.onboarding.complete ? "Пройден" : "Пройдено шагов " + person.onboarding.completedSteps.length + " из 3"}</dd>
      <dt>Ключ MCP</dt><dd>{person.hasMcpToken ? person.mcpTokenCreatedAt ? "Создан " + date(person.mcpTokenCreatedAt) : "Действует" : "Нет ключа"}</dd>
      <dt>Запрос по ключу</dt><dd>{person.mcpLastUsedAt ? date(person.mcpLastUsedAt) : "Запросов не было"}</dd>
    </dl>
    <div className="ts-row">
      {person.hasMcpToken && <button className="ts-text ts-danger" disabled={s.busy || changed || busyAction}
        onClick={() => { setResetting(false); setRevoke(true); }}>Отозвать ключ MCP</button>}
      {person.active && !person.pending && <button className="ts-text ts-danger" disabled={s.busy || changed || busyAction}
        onClick={() => { setRevoke(false); setResetting(true); }}>Сбросить пароль</button>}
    </div>
    {revoke ? <p>Все агенты с этим ключом потеряют подключение. Вход по паролю останется доступен. Вернуть ключ нельзя.</p> :
      resetting ? <p>Текущие сеансы @{person.login} завершатся, и будет создана одноразовая ссылка на 7 дней для задания нового пароля. Гид проходить заново не придётся.</p> :
      <>
        <label>Роль<select value={role} disabled={s.busy || !person.active}
          onChange={e => setRole(e.target.value as TeamUser["role"])}>
          <option value="member">Участник</option><option value="admin">Администратор</option>
        </select></label>
        <p>{!person.active ? "Чтобы изменить роль, сначала верните доступ." : role === "admin" ?
          "Администратор может управлять доступом коллег, стилями и общими макетами." :
          "Участник создаёт презентации и проводит показы без доступа к управлению командой."}</p>
        {changed && <p>{pending ? "Прежняя ссылка перестанет работать. После смены роли создайте новую." :
          "Новые права отобразятся у коллеги после обновления страницы."}</p>}
      </>}
    {s.error && <p role="alert">{s.error}</p>}
    <footer className="ts-footer">
      <button className="ts-btn" key={String(busyAction)} autoFocus={busyAction} disabled={s.busy} onClick={close}>{busyAction || changed ? "Отмена" : "Готово"}</button>
    {revoke || resetting || changed ? <button className={"ts-btn " + (busyAction ? "ts-destructive" : "ts-primary")} disabled={s.busy}
      onClick={async () => {
        const ok = await (revoke ? s.revokeMemberKey(person.login)
          : resetting ? s.resetPassword(person.login) : s.changeRole(person.login,role));
        if (ok) close();
      }}>{revoke ? "Подтвердить отзыв ключа" : resetting ? "Подтвердить сброс пароля" : "Подтвердить смену роли"}</button> :
      pending && (!person.inviteExpiresAt || person.inviteExpiresAt <= Date.now()) &&
      <button className="ts-btn ts-primary" disabled={s.busy} onClick={async () => {
        if (await s.renew(person.login)) close();
      }}>Создать ссылку</button>}
    </footer>
  </>;
}
