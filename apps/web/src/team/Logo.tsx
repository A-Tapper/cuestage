import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronDown, CirclePlay, KeyRound, LogOut, Menu, X } from "lucide-react";
import { useTeam, message } from "./api";
import "./logo.css";

export function Logo({compact = false}: {compact?: boolean}) {
  return <span className="cue-logo">
    <svg width="40" height="36" viewBox="0 0 40 36" role="img" aria-label={compact ? "CoreStudio" : undefined} aria-hidden={!compact}>
      <rect x="3" y="3" width="28" height="25" rx="6" fill="#b4a2ff" transform="rotate(-10 17 16)"/>
      <rect x="6" y="7" width="30" height="25" rx="6" fill="#8461ff" transform="rotate(-5 21 19)"/>
      <rect x="9" y="10" width="31" height="25" rx="6" fill="#5b36df"/>
      <path d="M21 17.8c0-1.2 1.2-1.8 2.2-1.2l7.2 4.6a1.55 1.55 0 010 2.6l-7.2 4.6c-1 .6-2.2 0-2.2-1.2z" fill="white"/>
    </svg>
    {!compact && "CoreStudio"}
  </span>;
}

export function TeamHeader() {
  const {user, logout} = useTeam();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const profile = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const links = <>
    <NavLink to="/" end>Главная</NavLink>
    <NavLink to="/studio">Studio</NavLink>
    <NavLink to="/agent">Подключить агента</NavLink>
    {user?.role === "admin" && <NavLink to="/admin">Управление</NavLink>}
  </>;

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!profile.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <header className="cue-header">
    <div className="cue-head-inner">
      <Link to="/"><Logo/></Link>
      <nav aria-label="Основная навигация">{links}</nav>
      <div className="cue-profile" ref={profile}>
        <button type="button" ref={trigger} aria-label="Меню и профиль" aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <span>{user?.displayName.slice(0, 1).toUpperCase()}</span>
          <ChevronDown size={16}/>
          {open ? <X size={22}/> : <Menu size={22}/>}
        </button>
        {open && <div className="cue-profile-pop" onClick={e => {
          if ((e.target as Element).closest("a")) setOpen(false);
        }}>
          <div><strong>{user?.displayName}</strong><p>@{user?.login}</p></div>
          <nav aria-label="Разделы">{links}</nav>
          <Link to="/demo"><CirclePlay size={18}/>Гид по CoreStudio</Link>
          <Link to="/agent#security"><KeyRound size={18}/>Сменить пароль</Link>
          <button onClick={() => void logout().catch(e => setError(message(e)))}><LogOut size={18}/>Выйти</button>
          {error && <p role="alert">{error}</p>}
        </div>}
      </div>
    </div>
  </header>;
}
