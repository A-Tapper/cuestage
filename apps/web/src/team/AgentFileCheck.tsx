import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ExternalLink, FileUp } from "lucide-react";
import { readLocalProject } from "../local/ProjectImport";
import { demo, type Project } from "../local/project";
import { draft } from "../local/storage";
import { downloadFile, message, useTeam } from "./api";

export function AgentFileCheck() {
  const input = useRef<HTMLInputElement>(null);
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<Project>();
  const { user } = useTeam();
  const navigate = useNavigate();
  const [error,setError] = useState("");
  async function check(file: File) {
    setBusy(true);
    setResult(undefined);
    setError("");
    try {
      setResult(await readLocalProject(file));
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function openCopy() {
    if (!result || busy) return;
    setBusy(true);
    setError("");
    try {
      const id = crypto.randomUUID();
      await draft(result, user?.login || "", id);
      navigate("/local?id=" + id);
    } catch {
      setError("Не удалось сохранить копию. Проверьте свободное место и доступ браузера к локальному хранилищу.");
      setBusy(false);
    }
  }
  return <>
    <p>Проверьте формат файла от агента прямо в браузере. Файл останется на компьютере.</p>
    <input type="file" hidden ref={input} accept=".json,application/json" onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (file) void check(file);
    }}/>
    <div className="ts-row">
      <button className="ts-btn" disabled={busy} onClick={() => input.current?.click()}><FileUp size={17}/>{busy ? "Проверяем…" : "Проверить .cue.json"}</button>
      <button className="ts-text" onClick={() => downloadFile(new Blob([JSON.stringify(demo)], {type:"application/json"}),"example.cue.json")}>Скачать пример</button>
      {!result && !busy && !error && <Link to="/local?import=1" className="ts-btn"><ExternalLink size={17}/>Открыть в редакторе</Link>}
    </div>
    {result && <p role="status">Формат верный. «{result.title}» · слайдов {result.slides.length}. В редакторе откроется отдельная копия.</p>}
    {error && <p role="alert">{error}</p>}
    {result && <button className="ts-btn" disabled={busy} onClick={() => void openCopy()}>
      <ExternalLink size={17}/>Открыть в редакторе
    </button>}
  </>;
}
