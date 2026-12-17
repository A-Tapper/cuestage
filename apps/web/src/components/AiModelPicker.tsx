import { useEffect, useState } from "react";
import type { AiModelInfo, AiProviderType } from "@annual/shared";
import { KeyRound, Loader2, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";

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

interface AiModelPickerProps {
  value: AiStoredConfig;
  onChange: (next: AiStoredConfig) => void;
  authHeaders: Record<string, string>;
  compact?: boolean;
}

export function AiModelPicker({ value, onChange, authHeaders, compact }: AiModelPickerProps) {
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
    if (value.apiKey.trim().length < 6) {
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
        throw new Error(json.error || `Ошибка загрузки моделей (${resp.status})`);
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
      setFetchError(err instanceof Error ? err.message : "Не удалось получить список моделей");
    } finally {
      setLoading(false);
    }
  };

  const showBaseUrlInput = value.provider === "llm-router" || value.provider === "custom";
  const keyReady = value.apiKey.trim().length >= 6;

  return (
    <div
      className={`rounded-xl bg-white/[0.04] border border-white/10 ${
        compact ? "p-3 space-y-2.5" : "p-4 space-y-3"
      }`}
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
        <div className="md:col-span-4">
          <label className="text-[11px] text-slate-400">Провайдер ИИ</label>
          <select
            aria-label="Провайдер ИИ"
            value={value.provider}
            onChange={(e) => handleProviderChange(e.target.value as AiProviderType)}
            className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-2 text-xs text-white"
          >
            <option value="llm-router" className="bg-[#0B1121]">
              LLM-роутер (OpenAI-совместимый)
            </option>
            <option value="openai" className="bg-[#0B1121]">
              OpenAI (api.openai.com)
            </option>
            <option value="gemini" className="bg-[#0B1121]">
              Google Gemini
            </option>
            <option value="custom" className="bg-[#0B1121]">
              Свой OpenAI-совместимый API
            </option>
          </select>
        </div>

        <div className="md:col-span-8">
          <label className="text-[11px] text-slate-400 flex items-center justify-between">
            <span className="inline-flex items-center gap-1">
              <KeyRound className="w-3 h-3 text-amber-300" />
              API-ключ для этой вкладки
            </span>
            {value.apiKey && (
              <button
                type="button"
                onClick={() => {
                  setFetchError(null);
                  update({ apiKey: "", models: [], model: "" });
                }}
                className="text-[10px] text-slate-400 hover:text-rose-300 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" /> Очистить ключ
              </button>
            )}
          </label>
          <div className="flex gap-2 mt-1">
            <input
              type="password"
              aria-label="API-ключ"
              value={value.apiKey}
              onChange={(e) => {
                setFetchError(null);
                update({ apiKey: e.target.value });
              }}
              placeholder="Вставьте API-ключ (sk-... / AIza...)"
              autoComplete="off"
              className="flex-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              disabled={!keyReady || loading}
              onClick={() => void handleFetchModels()}
              className="px-3 py-2 rounded-lg text-xs font-bold bg-amber-500/20 border border-amber-400/45 text-amber-200 hover:bg-amber-500/30 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 shrink-0"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Получить модели</span>
            </button>
          </div>
        </div>
      </div>

      {showBaseUrlInput && (
        <div>
          <label className="text-[11px] text-slate-400">
            Базовый URL (OpenAI-совместимый, с <code>/v1</code>)
          </label>
          <input
            type="text"
            aria-label="Базовый URL"
            value={value.baseUrl}
            onChange={(e) => {
              setFetchError(null);
              update({ baseUrl: e.target.value, models: [], model: "" });
            }}
            placeholder="https://your-llm-router.example/v1"
            className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-slate-200 font-mono"
          />
        </div>
      )}

      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
          <span>Модель для работы</span>
          {value.models.length > 0 && (
            <span className="text-emerald-300 font-semibold">
              Доступно моделей: {value.models.length}
            </span>
          )}
        </div>
        {value.models.length > 0 ? (
          <select
            aria-label="Модель для работы"
            value={value.model}
            onChange={(e) => update({ model: e.target.value })}
            className="w-full rounded-lg bg-white/5 border border-white/15 px-2.5 py-2 text-xs text-white"
          >
            {value.models.map((m) => (
              <option key={m.id} value={m.id} className="bg-[#0B1121]">
                {m.label}
              </option>
            ))}
          </select>
        ) : (
          <div className="rounded-lg border border-dashed border-white/15 px-3 py-2 text-[11px] text-slate-400">
            Нажмите «Получить модели», чтобы запросить список у провайдера через сервер Studio.
          </div>
        )}
      </div>

      <p className="le-hint">
        При запуске Studio передаст ключ и выбранные материалы провайдеру. Проверьте адрес сервера.
      </p>
      {fetchError && (
        <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
          <span>{fetchError}</span>
        </div>
      )}
    </div>
  );
}
