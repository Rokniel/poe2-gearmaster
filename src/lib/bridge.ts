import {
  AIProviderConfig,
  AppSettings,
  CoachRequestPayload,
  CoachResponse,
  DisplayMode,
  GameContext,
  SecretStatus,
} from '../types/settings';

export const DEFAULT_SETTINGS: AppSettings = {
  displayMode: 'overlay',
  autoWatchClipboard: true,
  overlayOpacity: 0.9,
  overlayAutoHideSeconds: 0,
  hotkeys: {
    inspectItem: 'Alt+D',
    pinEquipped: 'Alt+E',
    askCoach: 'Alt+Q',
    toggleMode: 'Alt+Shift+M',
    toggleVisibility: 'Alt+G',
  },
  activeProfileId: 'sorceress_ele_caster',
  clientLogPath: '',
  ai: {
    provider: 'offline',
    openaiModel: 'gpt-4.1-mini',
    chatgptClientId: '',
    chatgptModel: 'gpt-4.1-mini',
    geminiModel: 'gemini-2.5-flash',
    anthropicModel: 'claude-3-5-haiku-latest',
    localBaseUrl: 'http://127.0.0.1:11434/v1',
    localModel: 'llama3.2',
  },
};

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function listenDesktopEvent(
  eventName: string,
  handler: (payload: string | null) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<string | null>(eventName, (evt) => {
    handler(evt.payload ?? null);
  });
  return unlisten;
}

export async function listenGameContext(
  handler: (ctx: GameContext) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<GameContext>('poe2-game-context', (evt) => {
    if (evt.payload) handler(evt.payload);
  });
  return unlisten;
}

export async function getGameContext(): Promise<GameContext> {
  if (isTauriRuntime()) {
    return tauriInvoke<GameContext>('get_game_context');
  }
  return {};
}

export async function setClientLogPath(path: string): Promise<GameContext> {
  if (isTauriRuntime()) {
    return tauriInvoke<GameContext>('set_client_log_path', { path });
  }
  return {};
}

export async function readClipboardText(): Promise<string | null> {
  if (isTauriRuntime()) {
    return tauriInvoke<string | null>('read_clipboard_item');
  }
  try {
    if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
  } catch {
    // Browser permission denied
  }
  return null;
}

export async function setNativeAutoWatch(enabled: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('set_auto_watch_clipboard', { enabled });
  }
}

export async function setNativeDisplayMode(mode: DisplayMode): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('set_display_mode', { mode });
  }
}

export async function hideNativeWindow(): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke('hide_window');
  }
}

export async function getSecretStatus(): Promise<SecretStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SecretStatus>('get_secrets_status');
  }
  return {
    hasOpenAIKey: false,
    hasGeminiKey: false,
    hasAnthropicKey: false,
    hasChatGPTOAuth: false,
  };
}

export async function saveApiKey(
  provider: 'openai_api' | 'gemini_api' | 'anthropic_api',
  key: string
): Promise<SecretStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SecretStatus>('save_api_key', { provider, key });
  }
  throw new Error('Saving secrets to OS Credential Manager requires running the Tauri desktop app.');
}

export async function signInWithChatGPT(clientId: string): Promise<SecretStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SecretStatus>('sign_in_with_chatgpt', { clientId });
  }
  throw new Error('Sign in with ChatGPT requires running the Tauri desktop app.');
}

export async function signOutChatGPT(): Promise<SecretStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SecretStatus>('sign_out_chatgpt');
  }
  return getSecretStatus();
}

export async function listLocalModels(baseUrl: string): Promise<string[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<string[]>('list_local_models', { baseUrl });
  }
  // Browser preview fallback: try direct fetch to local Ollama/LM Studio
  const base = baseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${base}/models`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { data?: { id: string }[] };
  return (data.data ?? []).map((m) => m.id);
}

export async function askAICoach(
  config: AIProviderConfig,
  payload: CoachRequestPayload
): Promise<CoachResponse> {
  if (isTauriRuntime()) {
    return tauriInvoke<CoachResponse>('ask_ai_coach', { config, payload });
  }

  // Browser preview mode: allow local LLM calls directly, otherwise explain desktop requirement
  if (config.provider === 'local_llm') {
    try {
      const base = (config.localBaseUrl || 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.localModel || 'llama3.2',
          temperature: 0.3,
          max_tokens: 360,
          messages: [
            {
              role: 'system',
              content:
                'You are a concise Path of Exile 2 leveling coach. Reply in 3-5 short bullet points starting with **EQUIP**, **CRAFT & KEEP**, **SITUATIONAL**, or **SKIP / VENDOR**.',
            },
            {
              role: 'user',
              content: `Lv.${payload.characterLevel} ${payload.profileSummary}\nLocal Eval: ${payload.evaluationSummary}\n${payload.comparisonSummary ?? ''}\n\nCandidate:\n${payload.candidateRaw}\n${payload.equippedRaw ? `\nEquipped:\n${payload.equippedRaw}` : ''}`,
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      return {
        ok: true,
        providerUsed: 'Local LLM (Web Preview)',
        modelUsed: config.localModel,
        answer: json.choices?.[0]?.message?.content?.trim() ?? 'No response.',
      };
    } catch (e) {
      return {
        ok: false,
        providerUsed: 'Local LLM',
        error: `Could not reach ${config.localBaseUrl}: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }

  return {
    ok: false,
    providerUsed: config.provider,
    error:
      config.provider === 'offline'
        ? 'AI Coach is set to Offline Only. Pick Local LLM, Sign in with ChatGPT, or a Cloud API key in Settings.'
        : 'Cloud API keys & Sign in with ChatGPT run inside the native Tauri desktop app (so credentials stay encrypted in Windows Credential Manager). Run via `npm run tauri dev` or test with Local LLM in browser preview.',
  };
}
