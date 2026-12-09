import { describe, expect, it } from 'vitest';
import { loadPersistedState, STORAGE_KEYS } from '../src/lib/storage';
import { DEFAULT_SETTINGS } from '../src/lib/bridge';
import { DEFAULT_PRIORITIES } from '../src/engine/profiles';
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

    it('keeps valid hotkeys and defaults the broken ones', () => {
      const { settings } = loadPersistedState(
        storageWith({ [STORAGE_KEYS.settings]: { hotkeys: { inspectItem: 'Alt+Q', pinEquipped: 5 } } })
      );
      expect(settings.hotkeys).toEqual({ ...DEFAULT_SETTINGS.hotkeys, inspectItem: 'Alt+Q' });
    });

    it.each([null, 42, 'overlay', ['companion']])('ignores a settings value of %j', (value) => {
      const { settings } = loadPersistedState(storageWith({ [STORAGE_KEYS.settings]: value }));
      expect(settings).toEqual(DEFAULT_SETTINGS);
    });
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
          priorities: { ...DEFAULT_PRIORITIES, needFireRes: true },
          activeWeaponSet: 1,
          equipped: {},
        },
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

    it('migrates legacy profile ids and ascendancy names', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.characters]: [
            { id: 'char-a', name: 'A', profileId: 'warrior_phys_slam', ascendancy: 'Witchhunter' },
          ],
        })
      );
      expect(characters[0]).toMatchObject({
        poeClass: 'Warrior',
        profileId: 'playstyle_phys_melee',
        ascendancy: 'Witch Hunter',
      });
    });

    it('builds the first character from gear and priorities saved before characters existed', () => {
      const { characters } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.legacyEquipped]: { weapon: { rawText: WAND_TEXT }, ring: 'broken' },
          [STORAGE_KEYS.legacyPriorities]: { characterLevel: 30, needColdRes: 'yes' },
        })
      );
      expect(Object.keys(characters[0].equipped)).toEqual(['weapon1']);
      expect(characters[0].priorities).toEqual({ ...DEFAULT_PRIORITIES, characterLevel: 30 });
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
              suggestedAscendancy: 'Master-at-Arms',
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
    it('keeps valid nudges and flags, migrating ascendancy names', () => {
      const { ascendancyOverrides } = loadPersistedState(
        storageWith({
          [STORAGE_KEYS.ascendancyOverrides]: {
            Witchhunter: {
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
