export type DisplayMode = 'overlay' | 'companion';

export type AIProviderType =
  | 'offline'
  | 'chatgpt_oauth'
  | 'openai_api'
  | 'gemini_api'
  | 'anthropic_api'
  | 'local_llm';

export interface GameContext {
  logPath?: string | null;
  currentZone?: string | null;
  areaLevel?: number | null;
  actLabel?: string | null;
}

export interface HotkeyConfig {
  inspectItem: string;      // Default: Alt+D
  pinEquipped: string;      // Default: Alt+E
  askCoach: string;         // Default: Alt+Q
  toggleMode: string;       // Default: Alt+Shift+M
  toggleVisibility: string; // Default: Alt+G
}

export interface AIProviderConfig {
  provider: AIProviderType;
  // OpenAI API Key mode
  openaiModel: string;
  // Sign in with ChatGPT (Official OAuth 2.0 PKCE)
  chatgptClientId: string;
  chatgptModel: string;
  // Gemini API
  geminiModel: string;
  // Anthropic API
  anthropicModel: string;
  // Local LLM (Ollama / LM Studio / OpenAI-compatible)
  localBaseUrl: string;
  localModel: string;
}

export interface AppSettings {
  displayMode: DisplayMode;
  autoWatchClipboard: boolean;
  overlayOpacity: number;         // 0.7 - 1.0
  overlayAutoHideSeconds: number; // 0 = manual dismiss (Esc/click)
  hotkeys: HotkeyConfig;
  activeProfileId: string;
  clientLogPath: string; // empty = auto-detect Steam/Standalone/Epic Client.txt
  ai: AIProviderConfig;
}

export interface SecretStatus {
  hasOpenAIKey: boolean;
  hasGeminiKey: boolean;
  hasAnthropicKey: boolean;
  hasChatGPTOAuth: boolean;
  chatGPTAccountEmail?: string;
  chatGPTExpiresAt?: number;
}

export interface CoachRequestPayload {
  candidateRaw: string;
  equippedRaw?: string;
  profileSummary: string;
  evaluationSummary: string;
  comparisonSummary?: string;
  characterLevel: number;
  zoneContext?: string;
  userQuestion?: string;
}

export interface CoachResponse {
  ok: boolean;
  providerUsed: string;
  modelUsed?: string;
  answer?: string;
  error?: string;
}
