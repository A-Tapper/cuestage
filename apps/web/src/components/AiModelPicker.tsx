import { useEffect, useRef, useState } from "react";
import type { AiModelInfo, AiProviderType } from "@annual/shared";
import { Loader2, Trash2 } from "lucide-react";

export const DEFAULT_LLM_ROUTER_BASE_URL = "";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
const AI_SESSION_KEY = "annual_studio_ai_cfg";

export interface AiStoredConfig {
  provider: AiProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
  models: AiModelInfo[];
}

export function defaultAiConfig(): AiStoredConfig {
  return {
    provider: "llm-router",
    baseUrl: DEFAULT_LLM_ROUTER_BASE_URL,
    apiKey: "",
    model: "",
    models: []
  };
}

export function loadStoredAiConfig(): AiStoredConfig {
  const fallback = defaultAiConfig();
  try {
    const raw = sessionStorage.getItem(AI_SESSION_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AiStoredConfig>;
    const provider: AiProviderType =
      parsed.provider === "openai" ||
      parsed.provider === "gemini" ||
      parsed.provider === "custom" ||
      parsed.provider === "llm-router"
        ? parsed.provider
        : "llm-router";
    return {
      provider,
      baseUrl:
        typeof parsed.baseUrl === "string"
          ? parsed.baseUrl
          : provider === "llm-router"
            ? DEFAULT_LLM_ROUTER_BASE_URL
            : provider === "openai"
              ? DEFAULT_OPENAI_BASE_URL
              : "",
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" ? parsed.model : "",
      models: Array.isArray(parsed.models) ? parsed.models : []
    };
  } catch {
    return fallback;
  }
}

export function saveStoredAiConfig(cfg: AiStoredConfig): void {
  try {
    sessionStorage.setItem(AI_SESSION_KEY, JSON.stringify(cfg));
  } catch {
    // ignore sessionStorage quota/private mode errors
  }
}

export interface StudioCapabilities {
  exactAvailable: boolean;
  pdfAvailable: boolean;
  aiTeamDefault: { available: boolean; model?: string };
}

const FALLBACK_CAPABILITIES: StudioCapabilities = {
  exactAvailable: true,
  pdfAvailable: true,
  aiTeamDefault: { available: false }
};

const hasKey = (cfg: AiStoredConfig) => cfg.apiKey.trim().length >= 6;
const hasOwnAi = (cfg: AiStoredConfig) => hasKey(cfg) && Boolean(cfg.model.trim());

// Remembers "team AI" for this tab when a personal key is stored as well.
let teamPreferred = false;

export type AiSource = ReturnType<typeof useAiSource>;

/** Where AI requests go: the team model configured on the server or a personal key. */
export function useAiSource(open: boolean) {
  const [config, setConfig] = useState(loadStoredAiConfig);
  const [own, setOwnState] = useState(() => !teamPreferred && hasOwnAi(config));
  const [caps, setCaps] = useState<StudioCapabilities>();
  const loading = useRef<Promise<StudioCapabilities>>(undefined);

  useEffect(() => {
    if (!open) return;
    const stored = loadStoredAiConfig();
    setConfig(stored);
    setOwnState(!teamPreferred && hasOwnAi(stored));
    let cancelled = false;
    loading.current = fetch("/api/studio/capabilities")
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: Partial<StudioCapabilities>) => ({ ...FALLBACK_CAPABILITIES, ...d }))
      .catch(() => FALLBACK_CAPABILITIES);
    void loading.current.then((next) => {
      if (!cancelled) setCaps(next);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const state = (known?: StudioCapabilities) => {
    const useTeam = Boolean(known?.aiTeamDefault.available) && !own;
    return {
      useTeam,
      ready: useTeam || hasOwnAi(config),
      model: useTeam ? known?.aiTeamDefault.model ?? "" : config.model
    };
  };

  return {
    ...state(caps),
    config,
    setConfig,
    caps,
    /** Same answer once the server has replied, for actions started before that. */
    resolve: async () => {
      const known = (await loading.current) ?? FALLBACK_CAPABILITIES;
      return { caps: known, ...state(known) };
    },
    setOwn: (next: boolean) => {
      teamPreferred = !next;
      setOwnState(next);
    }
  };
}

/** What keeps the primary button disabled, in the words of the form below it. */
export function aiMissing(ai: AiSource): string | undefined {
  if (ai.ready) return undefined;
  if (!ai.caps) return "Проверяем подключение ИИ…";
  return hasKey(ai.config) ? "Осталось проверить ключ и выбрать модель." : "Нужен API-ключ. Добавьте его ниже.";
}

export function AiConnection({ ai, authHeaders }: { ai: AiSource; authHeaders: Record<string, string> }) {
  const [expanded, setExpanded] = useState(false);
  if (!ai.caps) return null;
  const team = ai.caps.aiTeamDefault.available;
  const showForm = expanded && !ai.useTeam;
  return (
    <div className="space-y-2 border-t border-white/10 pt-2">
      <div className="flex flex-wrap items-center gap-x-4 text-xs text-slate-300">
        <span className="mr-auto min-w-0 break-words">
          {ai.useTeam
            ? `ИИ команды · ${ai.model}`
            : ai.ready
              ? `Свой ключ · ${ai.model}`
              : "ИИ не подключён"}
        </span>
        {team && !ai.useTeam && (
          <button
            type="button"
            className="le-link min-h-9"
            onClick={() => {
              setExpanded(false);
              ai.setOwn(false);
            }}
          >
            ИИ команды
          </button>
        )}
        <button
          type="button"
          className="le-link min-h-9"
          aria-expanded={showForm}
          onClick={() => {
            if (ai.useTeam) ai.setOwn(true);
            setExpanded(!showForm);
          }}
        >
          {showForm ? "Свернуть" : ai.useTeam || !ai.ready ? "Свой ключ" : "Изменить"}
        </button>
      </div>
      {!team && !ai.ready && !showForm && (
        <p className="text-xs text-slate-400">
          Studio отправляет слайды в сервис ИИ, и для этого нужен API-ключ. Если его нет, обратитесь к администратору.
        </p>
      )}
      {showForm && <AiModelPicker value={ai.config} onChange={ai.setConfig} authHeaders={authHeaders} />}
    </div>
  );
}

interface AiModelPickerProps {
  value: AiStoredConfig;
  onChange: (next: AiStoredConfig) => void;
  authHeaders: Record<string, string>;
}

export function AiModelPicker({ value, onChange, authHeaders }: AiModelPickerProps) {
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  useEffect(() => {
    if (value.provider !== "llm-router" || value.baseUrl.trim()) return;
    let cancelled = false;
    fetch("/api/studio/capabilities")
      .then((r) => r.json())
      .then((d: { defaultAiRouterUrl?: string }) => {
        if (cancelled || !d.defaultAiRouterUrl) return;
        const next = { ...value, baseUrl: d.defaultAiRouterUrl };
        saveStoredAiConfig(next);
        onChange(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const update = (patch: Partial<AiStoredConfig>) => {
    const next = { ...value, ...patch };
    saveStoredAiConfig(next);
    onChange(next);
  };

  const handleProviderChange = (provider: AiProviderType) => {
    setFetchError(null);
    const baseUrl =
      provider === "llm-router"
        ? DEFAULT_LLM_ROUTER_BASE_URL
        : provider === "openai"
          ? DEFAULT_OPENAI_BASE_URL
          : provider === "gemini"
            ? ""
            : value.provider === "custom"
              ? value.baseUrl
              : "";
    update({
      provider,
      baseUrl,
      model: "",
      models: []
    });
  };

  const handleFetchModels = async () => {
    if (!hasKey(value)) {
      setFetchError("Вставьте API-ключ (минимум 6 символов)");
      return;
    }
    setLoading(true);
    setFetchError(null);
    try {
      const resp = await fetch("/api/studio/ai/models", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders
        },
        body: JSON.stringify({
          provider: value.provider,
          apiKey: value.apiKey.trim(),
          baseUrl: value.baseUrl.trim() || undefined
        })
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        baseUrl?: string;
        models?: AiModelInfo[];
        error?: string;
      };
      if (!resp.ok || !json.ok || !Array.isArray(json.models)) {
        throw new Error(json.error || `Список моделей не загрузился (${resp.status}). Проверьте ключ и адрес сервиса.`);
      }

      const stillValid = json.models.some((m) => m.id === value.model);
      const nextModel = stillValid ? value.model : json.models[0]?.id || "";

      update({
        baseUrl:
          value.provider === "gemini"
            ? value.baseUrl
            : json.baseUrl || value.baseUrl,
        models: json.models,
        model: nextModel
      });
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : "Список моделей не загрузился. Повторите попытку.");
    } finally {
      setLoading(false);
    }
  };

  const showBaseUrlInput = value.provider === "llm-router" || value.provider === "custom";
  const field = "block w-full mt-1 min-h-10 rounded-lg border px-3 py-2 text-xs";

  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3 text-xs text-slate-300">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block">
          Сервис ИИ
          <select
            value={value.provider}
            onChange={(e) => handleProviderChange(e.target.value as AiProviderType)}
            className={field}
          >
            <option value="llm-router">Корпоративный LLM-роутер</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Google Gemini</option>
            <option value="custom">Другой, совместимый с OpenAI</option>
          </select>
        </label>
        {showBaseUrlInput && (
          <label className="block">
            Адрес сервиса
            <input
              type="url"
              value={value.baseUrl}
              onChange={(e) => {
                setFetchError(null);
                update({ baseUrl: e.target.value, models: [], model: "" });
              }}
              placeholder="https://llm.example.com/v1"
              className={field}
            />
          </label>
        )}
      </div>

      <div>
        <label htmlFor="ai-key">API-ключ</label>
        <div className="flex gap-2 mt-1">
          <input
            id="ai-key"
            type="password"
            value={value.apiKey}
            onChange={(e) => {
              setFetchError(null);
              update({ apiKey: e.target.value });
            }}
            aria-describedby="ai-key-hint"
            autoComplete="off"
            className="flex-1 min-h-10 rounded-lg border px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!hasKey(value) || loading}
            onClick={() => void handleFetchModels()}
            className="le-button shrink-0"
          >
            {loading && <Loader2 className="animate-spin motion-reduce:animate-none" />}
            {loading ? "Проверяем…" : "Проверить ключ"}
          </button>
          {value.apiKey && (
            <button
              type="button"
              aria-label="Очистить ключ"
              title="Очистить ключ"
              onClick={() => {
                setFetchError(null);
                update({ apiKey: "", models: [], model: "" });
              }}
              className="le-button shrink-0"
            >
              <Trash2 />
            </button>
          )}
        </div>
        <p id="ai-key-hint" className="mt-1 text-slate-400">
          Ключ хранится только в этой вкладке. Он и материалы слайдов уйдут в выбранный сервис.
        </p>
      </div>

      {fetchError && <p role="alert">{fetchError}</p>}

      {value.models.length > 0 && (
        <label className="block">
          Модель
          <select value={value.model} onChange={(e) => update({ model: e.target.value })} className={field}>
            {value.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
