import React, { useEffect, useState } from 'react';
import { Bot, ChevronDown, ChevronRight, Loader2, Send, Settings2 } from 'lucide-react';
import { AIProviderType, CoachResponse } from '../types/settings';

const PROVIDER_LABELS: Record<AIProviderType, string> = {
  offline: 'Offline Only',
  chatgpt_oauth: 'ChatGPT Subscription',
  openai_api: 'OpenAI API',
  gemini_api: 'Google Gemini',
  anthropic_api: 'Anthropic Claude',
  local_llm: 'Local LLM',
};

interface CoachPanelProps {
  provider: AIProviderType;
  loading: boolean;
  response: CoachResponse | null;
  hasItem: boolean;
  compact?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  onAskCoach: (customQuestion?: string) => void;
  onOpenSettings: () => void;
}

export const CoachPanel: React.FC<CoachPanelProps> = ({
  provider,
  loading,
  response,
  hasItem,
  compact = false,
  collapsible = false,
  defaultCollapsed = false,
  onAskCoach,
  onOpenSettings,
}) => {
  const [question, setQuestion] = useState('');
  const [collapsed, setCollapsed] = useState(collapsible && defaultCollapsed);

  // Auto-expand when loading starts or a response arrives
  useEffect(() => {
    if (loading || response) {
      setCollapsed(false);
    }
  }, [loading, response]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasItem || loading) return;
    setCollapsed(false);
    onAskCoach(question.trim() || undefined);
    setQuestion('');
  };

  return (
    <div className="rounded-lg border border-stone-800 bg-stone-950/80 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        {collapsible ? (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex items-center gap-1.5 min-w-0 text-left hover:text-amber-200 transition"
          >
            {collapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
            )}
            <Bot className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-stone-200 truncate">AI Veteran Coach</span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-400 shrink-0">
              {PROVIDER_LABELS[provider]}
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5 min-w-0">
            <Bot className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold text-stone-200 truncate">AI Veteran Coach</span>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-400 shrink-0">
              {PROVIDER_LABELS[provider]}
            </span>
          </div>
        )}

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            title="Configure AI Provider"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 transition"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!hasItem || loading}
            onClick={() => {
              setCollapsed(false);
              onAskCoach();
            }}
            className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 border border-amber-400/40 px-2 py-1 text-[11px] font-semibold text-amber-200 transition"
          >
            {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Bot className="w-3 h-3" />}
            {loading ? 'Thinking...' : 'Explain (Alt+Q)'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {!compact && (
            <form onSubmit={handleSubmit} className="flex gap-1.5">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Optional question (e.g. Worth a Regal Orb?)"
                className="flex-1 min-w-0 rounded-md border border-stone-800 bg-stone-900/90 px-2.5 py-1 text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500/50 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!hasItem || loading}
                className="rounded-md border border-stone-700 bg-stone-800 hover:bg-stone-700 disabled:opacity-40 px-2.5 py-1 text-stone-200 transition shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {response ? (
            <div
              className={`rounded-md border p-2 text-xs leading-relaxed whitespace-pre-wrap ${
                response.ok
                  ? 'bg-stone-900/90 border-stone-700/80 text-stone-200'
                  : 'bg-rose-950/30 border-rose-500/30 text-rose-200'
              }`}
            >
              {response.ok ? response.answer : response.error}
              {response.ok && response.modelUsed && (
                <div className="mt-1.5 text-[10px] text-stone-500">
                  {response.providerUsed} • {response.modelUsed}
                </div>
              )}
            </div>
          ) : (
            compact && (
              <p className="text-[11px] text-stone-400">
                Click <span className="text-amber-200 font-medium">Explain (Alt+Q)</span> for a
                veteran breakdown of why this item is good or bad.
              </p>
            )
          )}
        </>
      )}
    </div>
  );
};
