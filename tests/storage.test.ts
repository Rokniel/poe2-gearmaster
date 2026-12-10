import { describe, expect, it } from 'vitest';
import {
  loadPersistedState,
  PersistedState,
  savePersistedState,
  STORAGE_KEYS,
} from '../src/lib/storage';
import {
  BACKUP_APP_NAME,
  BACKUP_FORMAT_VERSION,
  parseBackup,
  serializeBackup,
} from '../src/lib/backup';
import { DEFAULT_HOTKEY_BINDINGS, DEFAULT_SETTINGS, hotkeyBindingsToMap } from '../src/lib/bridge';
import { DEFAULT_PRIORITIES, getProfileById } from '../src/engine/profiles';
import { exportProfileToString, importProfileFromString, PROFILE_CODE_PREFIX } from '../src/engine/profileCodec';
import { SAMPLE_ITEMS } from './fixtures';

const WAND_TEXT = SAMPLE_ITEMS[0].rawText;

function storageWith(entries: Record<string, unknown>): Pick<Storage, 'getItem'> {
  return {
    getItem: (key) => {
      if (!(key in entries)) return null;
      const value = entries[key];
      return typeof value === 'string' ? value : JSON.stringify(value);
    },
  };
}

describe('Loading saved state', () => {
  it('starts from defaults with one character when nothing is saved', () => {
    const state = loadPersistedState(storageWith({}));
    expect(state.settings).toEqual(DEFAULT_SETTINGS);
    expect(state.customProfiles).toEqual([]);
    expect(state.ascendancyOverrides).toEqual({});
    expect(state.characters).toHaveLength(1);
    expect(state.characters[0]).toMatchObject({ id: 'char-main', name: 'Main Character', equipped: {} });
    expect(state.activeCharacterId).toBe('char-main');
  });

  it('falls back to defaults for text that is not JSON', () => {
    const state = loadPersistedState(
      storageWith({
        [STORAGE_KEYS.settings]: '{not json',
        [STORAGE_KEYS.characters]: '[oops',
        [STORAGE_KEYS.customProfiles]: 'nope',
        [STORAGE_KEYS.ascendancyOverrides]: '{',
      })
    );
    expect(state.settings).toEqual(DEFAULT_SETTINGS);
    expect(state.characters).toHaveLength(1);
    expect(state.customProfiles).toEqual([]);
    expect(state.ascendancyOverrides).toEqual({});
  });

  describe('settings', () => {
    it('replaces only the fields with the wrong type', () => {
      const { settings } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.settings]: {
            displayMode: 'companion',
            autoWatchClipboard: 'yes',
            overlayOpacity: 7,
            hotkeys: null,
            clientLogPath: 'C:/logs/Client.txt',
          },
        })
      );
      expect(settings).toEqual({
        ...DEFAULT_SETTINGS,
        displayMode: 'companion',
        clientLogPath: 'C:/logs/Client.txt',
      });
    });

    it('ignores legacy hotkeys stored in localStorage settings', () => {
      const { settings } = loadPersistedState(
        storageWith({ [STORAGE_KEYS.settings]: { hotkeys: { inspectItem: 'Alt+Q', pinEquipped: 5 } } })
      );
      expect(settings).toEqual(DEFAULT_SETTINGS);
      expect('hotkeys' in settings).toBe(false);
    });

    it.each([null, 42, 'overlay', ['companion']])('ignores a settings value of %j', (value) => {
      const { settings } = loadPersistedState(storageWith({ [STORAGE_KEYS.settings]: value }));
      expect(settings).toEqual(DEFAULT_SETTINGS);
    });

    it.each(['checkUpdatesOnStart', 'saveCopiedItems'] as const)(
      'defaults %s to off, also for saved settings without it, and preserves a saved value',
      (key) => {
        expect(DEFAULT_SETTINGS[key]).toBe(false);

        const older: Record<string, unknown> = { ...DEFAULT_SETTINGS };
        delete older[key];
        const old = loadPersistedState(storageWith({ [STORAGE_KEYS.settings]: older }));
        expect(old.settings[key]).toBe(false);

        const saved = JSON.stringify({ ...DEFAULT_SETTINGS, [key]: true });
        const loaded = loadPersistedState(storageWith({ [STORAGE_KEYS.settings]: saved }));
        expect(loaded.settings[key]).toBe(true);

        const bad = loadPersistedState(storageWith({ [STORAGE_KEYS.settings]: { [key]: 'yes' } }));
        expect(bad.settings[key]).toBe(false);
      }
    );
  });

  describe('characters', () => {
    it('defaults wrongly typed fields of a character', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.characters]: [
            {
              id: 'char-a',
              name: { first: 'Bob' },
              poeClass: 'Pirate',
              ascendancy: 7,
              profileId: ['x'],
              priorities: { characterLevel: 'high', needFireRes: true },
              activeWeaponSet: 3,
              equipped: 'none',
            },
          ],
        })
      );
      expect(characters).toEqual([
        {
          id: 'char-a',
          name: 'Main Character',
          poeClass: 'Any',
          ascendancy: '',
          profileId: DEFAULT_SETTINGS.activeProfileId,
          buildSetup: {},
          priorities: { ...DEFAULT_PRIORITIES, needFireRes: true },
          activeWeaponSet: 1,
          equipped: {},
        },
      ]);
    });

    it('keeps up to two distinct build focus stats, dropping ones with their own toggle or no weight', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.characters]: [
            { id: 'char-a', priorities: { buildFocus: ['crit', 'chaosRes', 'crit', 'banana', 'spirit', 'life'] } },
          ],
        })
      );
      expect(characters[0].priorities.buildFocus).toEqual(['crit', 'spirit']);
    });

    it('keeps valid build settings and leaves unknown ones to the playstyle', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.characters]: [
            { id: 'a', buildSetup: { weapons: ['Talismans', 'Talismans', 'Pitchforks'], delivery: 'attack', damageType: 'laser' } },
            { id: 'b', buildSetup: { weapons: [], delivery: 'telepathy' } },
            { id: 'c', buildSetup: { weapons: ['Pitchforks'] } },
          ],
        })
      );
      expect(characters.map((c) => c.buildSetup)).toEqual([
        { weapons: ['Talismans'], delivery: 'attack' },
        { weapons: [] }, // any weapon
        {},
      ]);
    });

    it('drops records that are not characters, and gives id-less ones distinct ids', () => {
      const { characters } = loadPersistedState(
        storageWith({ [STORAGE_KEYS.characters]: [null, 'Bob', 3, { name: 'A' }, { name: 'B' }] })
      );
      expect(characters.map((c) => c.name)).toEqual(['A', 'B']);
      expect(new Set(characters.map((c) => c.id)).size).toBe(2);
    });

    it('creates the default character when no saved record is usable', () => {
      const { characters } = loadPersistedState(storageWith({ [STORAGE_KEYS.characters]: [null, 'x'] }));
      expect(characters.map((c) => c.id)).toEqual(['char-main']);
    });

    it('re-parses saved gear and drops unknown slots and malformed items', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.characters]: [
            {
              id: 'char-a',
              name: 'A',
              equipped: {
                weapon1: { rawText: WAND_TEXT, name: 'stale copy' },
                ring1: { name: 'no text' },
                helmet: { rawText: 'not an item' },
                amulet: { rawText: 'not an item', name: 'Amulet', itemClass: 'Amulets', slot: 'amulet', mods: [], properties: {}, requirements: {} },
                pocket: { rawText: WAND_TEXT },
              },
            },
          ],
        })
      );
      const equipped = characters[0].equipped;
      expect(Object.keys(equipped)).toEqual(['weapon1']);
      expect(equipped.weapon1?.name).toBe('Blight Weaver');
    });
  });

  describe('custom profiles', () => {
    it('drops records without an id and defaults wrongly typed fields', () => {
      const { customProfiles } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.customProfiles]: [
            null,
            { name: 'no id' },
            {
              id: 'custom-1',
              name: 12,
              damageStyle: 'laser',
              preferredWeapons: ['Bows', 3],
              skillTags: ['spell', 'dance'],
              weights: { life: 0.2, mana: 'lots' },
              suggestedClass: 'Pirate',
              suggestedAscendancy: 'Master at Arms',
            },
          ],
        })
      );
      expect(customProfiles).toHaveLength(1);
      const [profile] = customProfiles;
      expect(profile).toMatchObject({
        id: 'custom-1',
        name: 'Custom Playstyle',
        damageStyle: 'hybrid_melee_ele',
        preferredWeapons: ['Bows'],
        skillTags: ['spell'],
        suggestedAscendancy: 'Master at Arms',
        isCustom: true,
      });
      expect(profile.suggestedClass).toBeUndefined();
      expect(profile.weights.life).toBe(0.2);
      expect(typeof profile.weights.mana).toBe('number');
    });

    it('ignores a saved value that is not a list', () => {
      const { customProfiles } = loadPersistedState(
        storageWith({ [STORAGE_KEYS.customProfiles]: { id: 'custom-1' } })
      );
      expect(customProfiles).toEqual([]);
    });
  });

  describe('ascendancy overrides', () => {
    it('keeps valid nudges and flags', () => {
      const { ascendancyOverrides } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.ascendancyOverrides]: {
            'Witch Hunter': {
              weightDeltas: [{ key: 'life', delta: 0.2 }, { key: 'luck', delta: 0.1 }, { key: 'mana' }, null],
              bodyEsAsLife: true,
              highlightMana: 'yes',
            },
            Titan: 'broken',
          },
        })
      );
      expect(ascendancyOverrides).toEqual({
        'Witch Hunter': { weightDeltas: [{ key: 'life', delta: 0.2 }], bodyEsAsLife: true },
      });
    });

    it.each([null, [], 'x'])('ignores a saved value of %j', (value) => {
      const { ascendancyOverrides } = loadPersistedState(
        storageWith({ [STORAGE_KEYS.ascendancyOverrides]: value })
      );
      expect(ascendancyOverrides).toEqual({});
    });
  });
});

describe('Backup export and import', () => {
  /** `parsePoE2Item` mints a fresh `id` and `parsedAt` on each parse. */
  const stripEphemeral = (state: PersistedState) => ({
    ...state,
    characters: state.characters.map((ch) => ({
      ...ch,
      equipped: Object.fromEntries(
        Object.entries(ch.equipped).map(([k, item]) => [k, item ? { ...item, id: '', parsedAt: 0 } : item])
      ),
    })),
  });

  it('round-trips normalized state and hotkeys through pretty-printed JSON and storage', () => {
    const initial = loadPersistedState(
      storageWith({
        [STORAGE_KEYS.settings]: { ...DEFAULT_SETTINGS, displayMode: 'companion', checkUpdatesOnStart: true },
        [STORAGE_KEYS.characters]: [
          {
            id: 'char-1',
            name: 'Witch',
            poeClass: 'Witch',
            ascendancy: 'Infernalist',
            profileId: 'custom-1',
            buildSetup: { weapons: ['Wands'], delivery: 'spell', damageType: 'chaos' },
            priorities: { ...DEFAULT_PRIORITIES, characterLevel: 42, buildFocus: ['crit', 'spirit'] },
            activeWeaponSet: 2,
            equipped: { weapon1: { rawText: WAND_TEXT } },
          },
        ],
        [STORAGE_KEYS.activeCharId]: 'char-1',
        [STORAGE_KEYS.customProfiles]: [{ id: 'custom-1', name: 'Chaos Wand', weights: { life: 0.4 } }],
        [STORAGE_KEYS.ascendancyOverrides]: {
          Infernalist: { weightDeltas: [{ key: 'life', delta: 0.15 }], bodyEsAsLife: true },
        },
      })
    );
    const hotkeys = { ...hotkeyBindingsToMap(DEFAULT_HOTKEY_BINDINGS), inspectItem: 'Alt+Q' };
    const json = serializeBackup(initial, hotkeys, new Date('2026-12-10T12:34:56.000Z'), '0.4.1');

    expect(json).toContain('\n  "app": "PoE2 GearMaster"');
    expect(JSON.parse(json)).toMatchObject({
      app: BACKUP_APP_NAME,
      formatVersion: BACKUP_FORMAT_VERSION,
      appVersion: '0.4.1',
      exportedAt: '2026-12-10T12:34:56.000Z',
    });

    const parsed = parseBackup(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(stripEphemeral(parsed.backup.state)).toEqual(stripEphemeral(initial));
    expect(parsed.backup.hotkeys).toEqual(hotkeys);

    const saved = new Map<string, string>();
    savePersistedState({ setItem: (k, v) => saved.set(k, v) }, parsed.backup.state);
    expect(stripEphemeral(loadPersistedState({ getItem: (k) => saved.get(k) ?? null }))).toEqual(
      stripEphemeral(initial)
    );
  });

  it.each([
    ['not JSON', '{broken', 'This file is not valid JSON.'],
    ['wrong app', JSON.stringify({ app: 'Other App', formatVersion: 1, data: {} }), 'This file is not a PoE2 GearMaster backup.'],
    ['newer formatVersion', JSON.stringify({ app: BACKUP_APP_NAME, formatVersion: 2, data: {} }), 'This backup is from a newer version of GearMaster. Update first.'],
    ['invalid formatVersion', JSON.stringify({ app: BACKUP_APP_NAME, formatVersion: 0, data: {} }), 'This backup file has an invalid format version.'],
    ['missing data', JSON.stringify({ app: BACKUP_APP_NAME, formatVersion: 1, data: null }), 'This backup file is missing its data.'],
  ])('rejects %s', (_label, input, error) => {
    expect(parseBackup(input)).toEqual({ ok: false, error });
  });

  it('normalizes partially invalid backup data identically to loadPersistedState', () => {
    const partial = {
      settings: { displayMode: 'companion', autoWatchClipboard: 'yes', overlayOpacity: 99 },
      characters: [
        null,
        {
          id: 'char-a',
          name: 123,
          poeClass: 'Pirate',
          priorities: { characterLevel: 'high', needFireRes: true },
          equipped: { weapon1: { rawText: WAND_TEXT, name: 'stale' }, helmet: { rawText: 'bad' } },
        },
      ],
      activeCharacterId: 'char-a',
      customProfiles: [{ name: 'no id' }, { id: 'custom-1', name: 42, weights: { life: 0.2, mana: 'lots' } }],
      ascendancyOverrides: { 'Witch Hunter': { weightDeltas: [{ key: 'life', delta: 0.2 }], bodyEsAsLife: true }, Titan: 'bad' },
    };

    const fromStorage = loadPersistedState(
      storageWith({
        [STORAGE_KEYS.settings]: partial.settings,
        [STORAGE_KEYS.characters]: partial.characters,
        [STORAGE_KEYS.activeCharId]: partial.activeCharacterId,
        [STORAGE_KEYS.customProfiles]: partial.customProfiles,
        [STORAGE_KEYS.ascendancyOverrides]: partial.ascendancyOverrides,
      })
    );
    const fromBackup = parseBackup(
      JSON.stringify({
        app: BACKUP_APP_NAME,
        formatVersion: BACKUP_FORMAT_VERSION,
        data: { ...partial, hotkeys: { inspectItem: 'Alt+Q', pinEquipped: 123 } },
      })
    );

    expect(fromBackup.ok).toBe(true);
    if (!fromBackup.ok) return;
    expect(stripEphemeral(fromBackup.backup.state)).toEqual(stripEphemeral(fromStorage));
    expect(fromBackup.backup.hotkeys).toEqual({ inspectItem: 'Alt+Q' });
  });
});

// Covers pre-split saves and POE2GM1 v1 codes; can go once POE2GM1 v1 codes and pre-split saves no longer need to load.
describe('Pre-split stat weight compatibility', () => {
  const splitWeights = { strength: 0.75, dexterity: 0.75, intelligence: 0.75, lifeRecovery: 0.85, manaRecovery: 0.85 };
  const encodeCode = (payload: unknown) =>
    PROFILE_CODE_PREFIX + Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');

  it.each<[string, () => void]>([
    ['pre-split custom profile weights expand attributes and leechAndSustain', () => {
      const { customProfiles } = loadPersistedState(storageWith({
        [STORAGE_KEYS.customProfiles]: [{ id: 'old-1', weights: { attributes: 0.75, leechAndSustain: 0.85 } }],
      }));
      expect(customProfiles[0].weights).toMatchObject(splitWeights);
    }],
    ['pre-split override nudges expand and yield to explicit split keys', () => {
      const { ascendancyOverrides } = loadPersistedState(storageWith({
        [STORAGE_KEYS.ascendancyOverrides]: {
          'Gemling Legionnaire': {
            weightDeltas: [{ key: 'attributes', delta: 0.45 }, { key: 'strength', delta: 0.6 }, { key: 'leechAndSustain', delta: 0.15 }],
          },
        },
      }));
      expect(ascendancyOverrides['Gemling Legionnaire']?.weightDeltas).toEqual([
        { key: 'strength', delta: 0.6 }, { key: 'dexterity', delta: 0.45 }, { key: 'intelligence', delta: 0.45 },
        { key: 'lifeRecovery', delta: 0.15 }, { key: 'manaRecovery', delta: 0.15 },
      ]);
    }],
    ['an explicit zero split nudge beats its group in codes as in storage; unknown keys are ignored', () => {
      const weightDeltas = [{ key: 'attributes', delta: 0.45 }, { key: 'strength', delta: 0 }, { key: 'toString', delta: 0.2 }];
      const expected = [{ key: 'dexterity', delta: 0.45 }, { key: 'intelligence', delta: 0.45 }];
      const nonZero = (nudges?: { key: string; delta: number }[]) => nudges?.filter((n) => n.delta !== 0);
      const code = encodeCode({
        v: 1, n: 'Old V1', d: '', ds: 'physical_attack', df: 'armour', pw: [], st: [], w: {},
        sa: 'Gemling Legionnaire', ao: { weightDeltas },
      });
      const decoded = importProfileFromString(code);
      expect(decoded.ok && nonZero(decoded.ascendancyOverride?.weightDeltas)).toEqual(expected);
      const { ascendancyOverrides } = loadPersistedState(storageWith({
        [STORAGE_KEYS.ascendancyOverrides]: { 'Gemling Legionnaire': { weightDeltas } },
      }));
      expect(nonZero(ascendancyOverrides['Gemling Legionnaire']?.weightDeltas)).toEqual(expected);
    }],
    ['POE2GM1 v1 share code decodes pre-split weights and override nudges', () => {
      const v1 = encodeCode({
        v: 1, n: 'Old V1', d: '', ds: 'physical_attack', df: 'armour', pw: [], st: [],
        w: { attributes: 0.75, leechAndSustain: 0.85 },
        sa: 'Gemling Legionnaire',
        ao: { weightDeltas: [{ key: 'attributes', delta: 0.45 }, { key: 'leechAndSustain', delta: 0.15 }] },
      });
      const decoded = importProfileFromString(v1);
      expect(decoded.ok && decoded.profile.weights).toMatchObject(splitWeights);
      expect(decoded.ok && decoded.ascendancyOverride?.weightDeltas).toEqual([
        { key: 'strength', delta: 0.45 }, { key: 'dexterity', delta: 0.45 }, { key: 'intelligence', delta: 0.45 },
        { key: 'lifeRecovery', delta: 0.15 }, { key: 'manaRecovery', delta: 0.15 },
      ]);
    }],
    ['POE2GM1 v2 export encodes split keys and round-trips cleanly', () => {
      const base = getProfileById('playstyle_phys_melee');
      const profile = {
        ...base, suggestedAscendancy: 'Blood Mage',
        weights: { ...base.weights, strength: 0.9, dexterity: 0.2, intelligence: 0.1, lifeRecovery: 0.8, manaRecovery: 0.3 },
      };
      const override = { weightDeltas: [{ key: 'lifeRecovery' as const, delta: 0.15 }] };
      const code = exportProfileToString(profile, override);
      const raw = JSON.parse(Buffer.from(code.slice(PROFILE_CODE_PREFIX.length), 'base64url').toString('utf8'));
      expect(raw.v).toBe(2);
      expect('attributes' in raw.w || 'leechAndSustain' in raw.w).toBe(false);
      const decoded = importProfileFromString(code);
      expect(decoded.ok && decoded.profile.weights).toEqual(profile.weights);
      expect(decoded.ok && decoded.ascendancyOverride).toEqual(override);
    }],
  ])('%s', (_name, check) => check());
});
