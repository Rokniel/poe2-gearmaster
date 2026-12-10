import { describe, expect, it } from 'vitest';
import { captureKeyEvent, codeToShortcutKey, KeyCaptureEvent } from '../src/lib/hotkeyCapture';

function keyEvent(overrides: Partial<KeyCaptureEvent> & { code: string }): KeyCaptureEvent {
  return {
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    getModifierState: () => false,
    ...overrides,
  };
}

describe('Hotkey capture mapping (e.code -> Shortcut combo)', () => {
  it('maps letters, digits, function keys, numpad, punctuation, and navigation keys', () => {
    expect(codeToShortcutKey('KeyD')).toBe('D');
    expect(codeToShortcutKey('KeyM')).toBe('M');
    expect(codeToShortcutKey('Digit0')).toBe('0');
    expect(codeToShortcutKey('Digit9')).toBe('9');
    expect(codeToShortcutKey('F1')).toBe('F1');
    expect(codeToShortcutKey('F12')).toBe('F12');
    expect(codeToShortcutKey('F24')).toBe('F24');
    expect(codeToShortcutKey('Numpad0')).toBe('Numpad0');
    expect(codeToShortcutKey('NumpadAdd')).toBe('NumpadAdd');
    expect(codeToShortcutKey('Backquote')).toBe('`');
    expect(codeToShortcutKey('BracketLeft')).toBe('[');
    expect(codeToShortcutKey('Slash')).toBe('/');
    expect(codeToShortcutKey('ArrowUp')).toBe('Up');
    expect(codeToShortcutKey('PageDown')).toBe('PageDown');
    expect(codeToShortcutKey('Delete')).toBe('Delete');
    expect(codeToShortcutKey('Space')).toBe('Space');
    expect(codeToShortcutKey('Escape')).toBe('Esc');
    for (const unsupported of [
      'F0',
      'F25',
      'NumpadEnter',
      'NumpadEqual',
      'MediaPause',
      'IntlBackslash',
      'Unidentified',
      'toString',
    ]) {
      expect(codeToShortcutKey(unsupported)).toBeNull();
    }
  });

  it('formats valid combos in canonical Ctrl+Alt+Shift+Key order', () => {
    expect(captureKeyEvent(keyEvent({ code: 'KeyD', altKey: true }))).toEqual({
      kind: 'combo',
      combo: 'Alt+D',
    });
    expect(captureKeyEvent(keyEvent({ code: 'KeyM', altKey: true, shiftKey: true }))).toEqual({
      kind: 'combo',
      combo: 'Alt+Shift+M',
    });
    expect(
      captureKeyEvent(keyEvent({ code: 'F5', ctrlKey: true, altKey: true, shiftKey: true }))
    ).toEqual({
      kind: 'combo',
      combo: 'Ctrl+Alt+Shift+F5',
    });
    expect(captureKeyEvent(keyEvent({ code: 'Numpad4', ctrlKey: true }))).toEqual({
      kind: 'combo',
      combo: 'Ctrl+Numpad4',
    });
  });

  it('cancels on bare Escape but passes modified Escape through as a combo', () => {
    expect(captureKeyEvent(keyEvent({ code: 'Escape' }))).toEqual({ kind: 'cancel' });
    expect(captureKeyEvent(keyEvent({ code: 'Escape', altKey: true }))).toEqual({
      kind: 'combo',
      combo: 'Alt+Esc',
    });
    expect(captureKeyEvent(keyEvent({ code: 'Escape', ctrlKey: true }))).toEqual({
      kind: 'combo',
      combo: 'Ctrl+Esc',
    });
  });

  it('ignores pure modifier keydowns', () => {
    for (const code of [
      'ControlLeft',
      'ControlRight',
      'AltLeft',
      'AltRight',
      'ShiftLeft',
      'ShiftRight',
      'MetaLeft',
      'MetaRight',
    ]) {
      expect(captureKeyEvent(keyEvent({ code, altKey: code.startsWith('Alt') }))).toEqual({
        kind: 'ignore',
      });
    }
  });

  it('rejects AltGr combinations with an error message', () => {
    const res = captureKeyEvent(
      keyEvent({
        code: 'KeyQ',
        ctrlKey: true,
        altKey: true,
        getModifierState: (mod) => mod === 'AltGraph',
      })
    );
    expect(res.kind).toBe('error');
    if (res.kind === 'error') {
      expect(res.message).toMatch(/AltGr/i);
    }

    const altRightAsAltGr = captureKeyEvent(
      keyEvent({
        code: 'AltRight',
        ctrlKey: true,
        altKey: true,
        getModifierState: (mod) => mod === 'AltGraph',
      })
    );
    expect(altRightAsAltGr.kind).toBe('error');
  });

  it('rejects Windows/Meta key, missing modifiers, and unsupported keys', () => {
    expect(captureKeyEvent(keyEvent({ code: 'KeyD', metaKey: true, altKey: true })).kind).toBe(
      'error'
    );
    expect(captureKeyEvent(keyEvent({ code: 'KeyD' })).kind).toBe('error');
    expect(captureKeyEvent(keyEvent({ code: 'IntlBackslash', altKey: true })).kind).toBe('error');
  });
});
