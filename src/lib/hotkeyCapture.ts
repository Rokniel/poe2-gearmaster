/**
 * Maps browser KeyboardEvent (`e.code` + modifiers) to canonical hotkey strings
 * accepted by `tauri-plugin-global-shortcut` / `global-hotkey` (e.g. "Alt+D", "Alt+Shift+M").
 */

export interface KeyCaptureEvent {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  getModifierState?: (keyArg: string) => boolean;
}

export type KeyCaptureResult =
  | { kind: 'ignore' }
  | { kind: 'cancel' }
  | { kind: 'combo'; combo: string }
  | { kind: 'error'; message: string };

const MODIFIER_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

const NAMED_CODE_TO_KEY: Record<string, string> = {
  NumpadAdd: 'NumpadAdd',
  NumpadSubtract: 'NumpadSubtract',
  NumpadMultiply: 'NumpadMultiply',
  NumpadDivide: 'NumpadDivide',
  NumpadDecimal: 'NumpadDecimal',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
  Backspace: 'Backspace',
  Tab: 'Tab',
  Enter: 'Enter',
  Space: 'Space',
  Escape: 'Esc',
  Pause: 'Pause',
  PrintScreen: 'PrintScreen',
  ScrollLock: 'ScrollLock',
};

export function codeToShortcutKey(code: string): string | null {
  const letterOrDigit = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  if (letterOrDigit) return letterOrDigit[1] ?? letterOrDigit[2];
  if (/^(?:F([1-9]|1[0-9]|2[0-4])|Numpad[0-9])$/.test(code)) return code;
  return Object.prototype.hasOwnProperty.call(NAMED_CODE_TO_KEY, code)
    ? NAMED_CODE_TO_KEY[code]
    : null;
}

export function captureKeyEvent(e: KeyCaptureEvent): KeyCaptureResult {
  if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
    return { kind: 'cancel' };
  }
  if (e.getModifierState?.('AltGraph')) {
    return {
      kind: 'error',
      message: 'AltGr combinations cannot be used as hotkeys. Use Left Alt instead.',
    };
  }
  if (MODIFIER_CODES.has(e.code)) return { kind: 'ignore' };
  if (e.metaKey) {
    return { kind: 'error', message: 'Windows/Meta key cannot be used in hotkeys.' };
  }
  if (!e.ctrlKey && !e.altKey && !e.shiftKey) {
    return { kind: 'error', message: 'Include at least one modifier key (Ctrl, Alt, or Shift).' };
  }

  const keyName = codeToShortcutKey(e.code);
  if (!keyName) {
    return { kind: 'error', message: 'That key is not supported as a hotkey.' };
  }

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(keyName);
  return { kind: 'combo', combo: parts.join('+') };
}
