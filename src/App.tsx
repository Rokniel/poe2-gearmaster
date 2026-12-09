import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EquippedSlotKey, ItemEvaluation, ParsedItem, WeaponSet } from './types/item';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  LevelingPriorities,
  PoE2Class,
} from './types/profile';
import { AppSettings, GameContext } from './types/settings';
import { parsePoE2Item, refreshStoredItem } from './engine/parser';
import { migrateAscendancyName, POE2_CLASSES } from './engine/classes';
import {
  BUILTIN_PROFILES,
  DEFAULT_PRIORITIES,
  getProfileById,
  LEGACY_PROFILE_MIGRATION,
} from './engine/profiles';
import { comparisonLevel, evaluateItem } from './engine/evaluator';
import { compareEvaluations } from './engine/comparator';
import { attachKeepForOthers } from './engine/crossBuild';
import {
  buildCraftPlan,
  CraftPlan,
  CraftStepSnapshot,
  createCraftStep,
  isSameCraftBase,
} from './engine/crafting';
import {
  applyEquippedItem,
  getDisplacedOffhand,
  getSlotShortLabel,
  pickComparisonSlot,
  resolvePinTargetSlot,
} from './engine/slots';
import {
  DEFAULT_SETTINGS,
  getGameContext,
  getHotkeyFailures,
  hideNativeWindow,
  listenDesktopEvent,
  listenGameContext,
  readClipboardText,
  setClientLogPath,
  setNativeAutoWatch,
  setNativeDisplayMode,
} from './lib/bridge';
import { resolveManualPinSlot } from './lib/pinSlot';
import { OverlayView } from './components/OverlayView';
import { CompanionView } from './components/CompanionView';
import { SettingsModal } from './components/SettingsModal';
import { ProfileEditorModal } from './components/ProfileEditorModal';
import { ProfileImportModal } from './components/ProfileImportModal';

const STORAGE_KEYS = {
  settings: 'poe2gm_settings_v1',
  characters: 'poe2gm_characters_v2',
  activeCharId: 'poe2gm_active_char_v2',
  customProfiles: 'poe2gm_custom_profiles_v1',
  ascendancyOverrides: 'poe2gm_ascendancy_overrides_v1',
  legacyPriorities: 'poe2gm_priorities_v1',
  legacyEquipped: 'poe2gm_equipped_v1',
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function loadCustomProfiles(): BuildProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.customProfiles);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BuildProfile[];
    return Array.isArray(parsed)
      ? parsed.map((p) => ({
          ...p,
          isCustom: true,
          ...(p.suggestedAscendancy ? { suggestedAscendancy: migrateAscendancyName(p.suggestedAscendancy) } : {}),
        }))
      : [];
  } catch {
    return [];
  }
}

function loadAscendancyOverrides(): AscendancyOverrideMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ascendancyOverrides);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as AscendancyOverrideMap;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([name, o]) => [migrateAscendancyName(name), o])
    );
  } catch {
    return {};
  }
}

function normalizeCharacter(raw: Partial<CharacterLoadout>, fallbackProfileId: string): CharacterLoadout {
  const rawProfileId = raw.profileId || fallbackProfileId || 'playstyle_general';
  const legacyMap = LEGACY_PROFILE_MIGRATION[rawProfileId];

  const poeClass: PoE2Class = raw.poeClass ?? legacyMap?.poeClass ?? 'Any';
  const profileId = legacyMap ? legacyMap.profileId : rawProfileId;

  return {
    id: raw.id || `char-${Date.now()}`,
    name: raw.name || 'Main Character',
    poeClass,
    ascendancy: migrateAscendancyName(raw.ascendancy ?? ''),
    profileId,
    priorities: { ...DEFAULT_PRIORITIES, ...(raw.priorities ?? {}) },
    activeWeaponSet: raw.activeWeaponSet === 2 ? 2 : 1,
    equipped: Object.fromEntries(
      Object.entries(raw.equipped ?? {}).map(([slot, item]) => [slot, item && refreshStoredItem(item)])
    ),
  };
}

function createDefaultCharacter(settings: AppSettings): CharacterLoadout {
  const legacyPriorities = loadJson<LevelingPriorities>(
    STORAGE_KEYS.legacyPriorities,
    DEFAULT_PRIORITIES
  );
  const migratedEquipped: Partial<Record<EquippedSlotKey, ParsedItem>> = {};
  try {
    const rawEq = localStorage.getItem(STORAGE_KEYS.legacyEquipped);
    if (rawEq) {
      const legacy = JSON.parse(rawEq) as Record<string, ParsedItem>;
      if (legacy.weapon) migratedEquipped.weapon1 = legacy.weapon;
      if (legacy.offhand) migratedEquipped.offhand1 = legacy.offhand;
      if (legacy.ring) migratedEquipped.ring1 = legacy.ring;
      for (const k of ['helmet', 'body', 'gloves', 'boots', 'amulet', 'belt'] as const) {
        if (legacy[k]) migratedEquipped[k] = legacy[k];
      }
    }
  } catch {
    // ignore migration issues
  }

  return normalizeCharacter(
    {
      id: 'char-main',
      name: 'Main Character',
      profileId: settings.activeProfileId || 'playstyle_general',
      priorities: legacyPriorities,
      activeWeaponSet: 1,
      equipped: migratedEquipped,
    },
    'playstyle_general'
  );
}

function loadInitialCharacters(settings: AppSettings): CharacterLoadout[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.characters);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CharacterLoadout>[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((c) => normalizeCharacter(c, settings.activeProfileId));
      }
    }
  } catch {
    // fall through
  }
  return [createDefaultCharacter(settings)];
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
  );
  const [customProfiles, setCustomProfiles] = useState<BuildProfile[]>(() => loadCustomProfiles());
  const [ascendancyOverrides, setAscendancyOverrides] = useState<AscendancyOverrideMap>(() =>
    loadAscendancyOverrides()
  );
  const [characters, setCharacters] = useState<CharacterLoadout[]>(() =>
    loadInitialCharacters(loadJson(STORAGE_KEYS.settings, DEFAULT_SETTINGS))
  );
  const [activeCharacterId, setActiveCharacterId] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.activeCharId) || 'char-main';
  });

  const activeCharacter = useMemo(
    () => characters.find((c) => c.id === activeCharacterId) ?? characters[0],
    [characters, activeCharacterId]
  );

  const [currentItem, setCurrentItem] = useState<ParsedItem | null>(null);
  const [compareSlotOverride, setCompareSlotOverride] = useState<EquippedSlotKey | null>(null);
  const [gameContext, setGameContext] = useState<GameContext>({});
  const [history, setHistory] = useState<ItemEvaluation[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [showProfileImport, setShowProfileImport] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimersRef = useRef<{ fade?: number; clear?: number }>({});

  // Quick Gear Scan state
  const [scanMode, setScanMode] = useState(false);
  const [scanWeaponSet, setScanWeaponSet] = useState<WeaponSet>(1);
  const [scanTargetSlot, setScanTargetSlot] = useState<EquippedSlotKey | null>(null);
  const [scannedSession, setScannedSession] = useState<Set<EquippedSlotKey>>(() => new Set());

  // Crafting Mode state
  const [craftMode, setCraftMode] = useState(false);
  const [craftItems, setCraftItems] = useState<ParsedItem[]>([]);

  const profile = useMemo(
    () => getProfileById(activeCharacter.profileId, customProfiles),
    [activeCharacter.profileId, customProfiles]
  );
  const priorities = activeCharacter.priorities;
  const equippedBySlot = activeCharacter.equipped;
  const activeWeaponSet = activeCharacter.activeWeaponSet;

  const updateActiveCharacter = useCallback(
    (updater: (char: CharacterLoadout) => CharacterLoadout) => {
      setCharacters((prev) =>
        prev.map((c) => (c.id === activeCharacter.id ? updater(c) : c))
      );
    },
    [activeCharacter.id]
  );

  // Persist user preferences, custom profiles & character loadouts locally
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    setNativeAutoWatch(settings.autoWatchClipboard).catch(() => {});
  }, [settings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.customProfiles, JSON.stringify(customProfiles));
  }, [customProfiles]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ascendancyOverrides, JSON.stringify(ascendancyOverrides));
  }, [ascendancyOverrides]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.characters, JSON.stringify(characters));
  }, [characters]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.activeCharId, activeCharacter.id);
  }, [activeCharacter.id]);

  // Sync window display mode with Tauri native window
  useEffect(() => {
    setNativeDisplayMode(settings.displayMode).catch(() => {});
  }, [settings.displayMode]);

  const showToast = useCallback((msg: string) => {
    if (toastTimersRef.current.fade) window.clearTimeout(toastTimersRef.current.fade);
    if (toastTimersRef.current.clear) window.clearTimeout(toastTimersRef.current.clear);
    setToast(msg);
    requestAnimationFrame(() => setToastVisible(true));
    toastTimersRef.current.fade = window.setTimeout(() => {
      setToastVisible(false);
    }, 2400);
    toastTimersRef.current.clear = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getHotkeyFailures().then((failed) => {
      if (cancelled || failed.length === 0) return;
      showToast(
        `Hotkeys unavailable: ${failed.join(', ')}. Another app may be using them.`
      );
    });
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Re-evaluate live whenever item, profile, ascendancy, overrides, characters, or priorities change
  const evaluation = useMemo(() => {
    if (!currentItem) return null;
    const base = evaluateItem(
      currentItem,
      profile,
      priorities,
      activeCharacter.ascendancy,
      ascendancyOverrides
    );
    return attachKeepForOthers(base, {
      activeCharacterId: activeCharacter.id,
      characters,
      customProfiles,
      ascendancyOverrides,
    });
  }, [
    currentItem,
    profile,
    priorities,
    activeCharacter.id,
    activeCharacter.ascendancy,
    characters,
    customProfiles,
    ascendancyOverrides,
  ]);

  const comparisonSlotInfo = useMemo(() => {
    if (!evaluation) return { selectedKey: null, availableKeys: [] as EquippedSlotKey[] };
    return pickComparisonSlot(
      evaluation.item,
      equippedBySlot,
      activeWeaponSet,
      profile,
      priorities,
      compareSlotOverride,
      activeCharacter.ascendancy,
      ascendancyOverrides
    );
  }, [
    evaluation,
    equippedBySlot,
    activeWeaponSet,
    profile,
    priorities,
    compareSlotOverride,
    activeCharacter.ascendancy,
    ascendancyOverrides,
  ]);

  const comparison = useMemo(() => {
    if (!evaluation || evaluation.assessment || !comparisonSlotInfo.selectedKey) return null;
    const eqItem = equippedBySlot[comparisonSlotInfo.selectedKey];
    if (!eqItem || eqItem.rawText === evaluation.item.rawText) return null;
    // Both sides at one level, so identical stats compare equal even if one needs a higher level.
    const level = comparisonLevel(eqItem, evaluation.item, priorities.characterLevel);
    const atLevel = { benchmarkLevel: level };
    const eqEval = evaluateItem(eqItem, profile, priorities, activeCharacter.ascendancy, ascendancyOverrides, atLevel);
    const candidateEval =
      evaluation.benchmarkLevel === level
        ? evaluation
        : evaluateItem(evaluation.item, profile, priorities, activeCharacter.ascendancy, ascendancyOverrides, atLevel);
    const displaced = getDisplacedOffhand(
      evaluation.item,
      comparisonSlotInfo.selectedKey,
      equippedBySlot,
      activeCharacter.ascendancy
    );
    const displacedOffhand = displaced
      ? evaluateItem(displaced, profile, priorities, activeCharacter.ascendancy, ascendancyOverrides, atLevel)
      : undefined;
    return compareEvaluations(eqEval, candidateEval, profile, priorities, { displacedOffhand });
  }, [
    evaluation,
    comparisonSlotInfo.selectedKey,
    equippedBySlot,
    profile,
    priorities,
    activeCharacter.ascendancy,
    ascendancyOverrides,
  ]);

  const craftSteps = useMemo<CraftStepSnapshot[]>(() => {
    const out: CraftStepSnapshot[] = [];
    for (const item of craftItems) {
      const base = evaluateItem(
        item,
        profile,
        priorities,
        activeCharacter.ascendancy,
        ascendancyOverrides
      );
      const ev = attachKeepForOthers(base, {
        activeCharacterId: activeCharacter.id,
        characters,
        customProfiles,
        ascendancyOverrides,
      });
      const prev = out.length > 0 ? out[out.length - 1] : undefined;
      out.push(createCraftStep(item, ev, prev));
    }
    return out;
  }, [
    craftItems,
    profile,
    priorities,
    activeCharacter.id,
    activeCharacter.ascendancy,
    characters,
    customProfiles,
    ascendancyOverrides,
  ]);

  const craftPlan = useMemo<CraftPlan | null>(() => {
    if (!craftMode || craftSteps.length === 0) return null;
    return buildCraftPlan(craftSteps, profile, priorities, comparison);
  }, [craftMode, craftSteps, profile, priorities, comparison]);

  const pinItemToEquipped = useCallback(
    (parsed: ParsedItem, forcedSlot?: EquippedSlotKey | null, fromScan = false) => {
      const target = resolvePinTargetSlot(
        parsed,
        fromScan ? scanWeaponSet : activeWeaponSet,
        equippedBySlot,
        {
          forcedTarget: forcedSlot,
          scannedThisSession: fromScan ? scannedSession : undefined,
        }
      );

      if (!target) {
        showToast(`${parsed.itemClass} cannot be pinned as worn gear.`);
        return;
      }

      const displacedOffhand = getDisplacedOffhand(
        parsed,
        target,
        equippedBySlot,
        activeCharacter.ascendancy
      );
      updateActiveCharacter((c) => ({
        ...c,
        equipped: applyEquippedItem(c.equipped, target, parsed, c.ascendancy),
      }));

      if (fromScan) {
        setScannedSession((prev) => {
          const next = new Set(prev);
          next.add(target);
          return next;
        });
        setScanTargetSlot(null);
      }

      const twoHandNote = displacedOffhand ? ' (2H — offhand cleared)' : '';
      showToast(`Pinned "${parsed.name}" → ${getSlotShortLabel(target)}${twoHandNote}`);
    },
    [
      scanWeaponSet,
      activeWeaponSet,
      equippedBySlot,
      activeCharacter.ascendancy,
      scannedSession,
      updateActiveCharacter,
      showToast,
    ]
  );

  const parseItemText = useCallback(
    (rawText: string) => {
      const parsed = parsePoE2Item(rawText);
      if (!parsed) showToast('Clipboard text does not look like a Path of Exile 2 item.');
      return parsed;
    },
    [showToast]
  );

  const showInspectedItem = useCallback(
    (parsed: ParsedItem) => {
      setCurrentItem(parsed);
      setCompareSlotOverride(null);
      const baseEv = evaluateItem(
        parsed,
        profile,
        priorities,
        activeCharacter.ascendancy,
        ascendancyOverrides
      );
      const ev = attachKeepForOthers(baseEv, {
        activeCharacterId: activeCharacter.id,
        characters,
        customProfiles,
        ascendancyOverrides,
      });
      setHistory((prev) =>
        [ev, ...prev.filter((h) => h.item.rawText !== parsed.rawText)].slice(0, 15)
      );
    },
    [
      profile,
      priorities,
      activeCharacter.id,
      activeCharacter.ascendancy,
      characters,
      customProfiles,
      ascendancyOverrides,
    ]
  );

  /** Copied or pasted item text: captured by Quick Gear Scan or Crafting Mode when active. */
  const handleParseRawText = useCallback(
    (rawText: string, asEquipped = false, forcedSlot?: EquippedSlotKey | null) => {
      const parsed = parseItemText(rawText);
      if (!parsed) return;

      if (asEquipped || scanMode) {
        pinItemToEquipped(parsed, forcedSlot ?? (scanMode ? scanTargetSlot : null), scanMode);
        return;
      }

      if (craftMode) {
        const last = craftItems.length > 0 ? craftItems[craftItems.length - 1] : null;
        if (last && last.rawText === parsed.rawText) {
          showToast('No change detected — apply an orb or rune in-game, then Ctrl+C again.');
          return;
        }
        if (!last) {
          setCraftItems([parsed]);
          showToast(`Crafting started: ${parsed.name}`);
        } else if (isSameCraftBase(last, parsed)) {
          setCraftItems((prev) => [...prev, parsed]);
        } else {
          setCraftItems([parsed]);
          showToast(`Switched craft base → ${parsed.name}`);
        }
      }

      showInspectedItem(parsed);
    },
    [
      parseItemText,
      scanMode,
      scanTargetSlot,
      craftMode,
      craftItems,
      pinItemToEquipped,
      showInspectedItem,
      showToast,
    ]
  );

  /** A saved item (history entry or equipped slot) opened for a look: never pinned or added to a craft. */
  const handleInspectSavedItem = useCallback(
    (rawText: string) => {
      const parsed = parseItemText(rawText);
      if (parsed) showInspectedItem(parsed);
    },
    [parseItemText, showInspectedItem]
  );

  const handleInspectClipboard = useCallback(async () => {
    const text = await readClipboardText();
    if (!text) {
      showToast('Clipboard is empty (or browser blocked clipboard access).');
      return;
    }
    handleParseRawText(text, false);
  }, [handleParseRawText, showToast]);

  const handlePinCurrentItem = useCallback(
    (forcedSlot?: EquippedSlotKey | null) => {
      if (!currentItem) return;
      const target = resolveManualPinSlot(
        currentItem,
        activeWeaponSet,
        equippedBySlot,
        forcedSlot,
        comparisonSlotInfo.selectedKey
      );
      pinItemToEquipped(currentItem, target, false);
    },
    [currentItem, activeWeaponSet, equippedBySlot, comparisonSlotInfo.selectedKey, pinItemToEquipped]
  );

  const handleStartScan = useCallback(() => {
    setCraftMode(false);
    setScanWeaponSet(activeWeaponSet);
    setScanTargetSlot(null);
    setScannedSession(new Set());
    setScanMode(true);
    showToast('Quick Gear Scan active — Ctrl+C each worn item in PoE 2!');
  }, [activeWeaponSet, showToast]);

  const handleStopScan = useCallback(() => {
    setScanMode(false);
    setScanTargetSlot(null);
    setScannedSession(new Set());
  }, []);

  const handleStartCraft = useCallback(
    (seedItem?: ParsedItem | null) => {
      setScanMode(false);
      setScanTargetSlot(null);
      setCraftMode(true);
      if (seedItem) {
        setCraftItems([seedItem]);
        setCurrentItem(seedItem);
        showToast(`Crafting Mode active: ${seedItem.name}`);
      } else {
        setCraftItems([]);
        showToast('Crafting Mode active — Ctrl+C an item in PoE 2 to begin!');
      }
    },
    [showToast]
  );

  const handleResetCraft = useCallback(() => {
    setCraftItems([]);
    showToast('Ready for a new craft base — Ctrl+C an item in PoE 2.');
  }, [showToast]);

  const handleStopCraft = useCallback(() => {
    setCraftMode(false);
    setCraftItems([]);
  }, []);

  /** Each character keeps its own gear, so a scan session never carries over to another one. */
  const selectCharacter = useCallback(
    (id: string) => {
      setActiveCharacterId(id);
      setCompareSlotOverride(null);
      handleStopScan();
    },
    [handleStopScan]
  );

  const handleCreateCharacter = useCallback(
    (name: string, poeClass: PoE2Class, level: number) => {
      const clsInfo = POE2_CLASSES.find((c) => c.id === poeClass);
      const newChar: CharacterLoadout = {
        id: `char-${Date.now()}`,
        name: name.trim() || `Character ${characters.length + 1}`,
        poeClass,
        ascendancy: '',
        profileId: clsInfo?.defaultPlaystyleId ?? 'playstyle_general',
        priorities: { ...DEFAULT_PRIORITIES, characterLevel: level },
        activeWeaponSet: 1,
        equipped: {},
      };
      setCharacters((prev) => [...prev, newChar]);
      selectCharacter(newChar.id);
      showToast(`Created loadout "${newChar.name}".`);
    },
    [characters.length, selectCharacter, showToast]
  );

  const handleRenameCharacter = useCallback(
    (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      updateActiveCharacter((c) => ({ ...c, name: trimmed }));
    },
    [updateActiveCharacter]
  );

  const handleDeleteCharacter = useCallback(
    (id: string) => {
      if (characters.length <= 1) {
        showToast('At least one character loadout is required.');
        return;
      }
      const remaining = characters.filter((c) => c.id !== id);
      setCharacters(remaining);
      if (activeCharacterId === id) {
        selectCharacter(remaining[0].id);
      }
      showToast('Deleted character loadout.');
    },
    [characters, activeCharacterId, selectCharacter, showToast]
  );

  const handleSaveCustomProfile = useCallback(
    (saved: BuildProfile) => {
      setCustomProfiles((prev) => {
        const exists = prev.some((p) => p.id === saved.id);
        return exists ? prev.map((p) => (p.id === saved.id ? saved : p)) : [saved, ...prev];
      });
      updateActiveCharacter((c) => ({ ...c, profileId: saved.id }));
      showToast(`Saved & activated "${saved.name}".`);
    },
    [updateActiveCharacter, showToast]
  );

  const handleDeleteCustomProfile = useCallback(
    (profileId: string) => {
      setCustomProfiles((prev) => prev.filter((p) => p.id !== profileId));
      setCharacters((prev) =>
        prev.map((c) =>
          c.profileId === profileId ? { ...c, profileId: 'playstyle_general' } : c
        )
      );
      showToast('Deleted custom profile.');
    },
    [showToast]
  );

  const handleSaveAscendancyOverride = useCallback(
    (ascendancy: string, override: AscendancyOverride) => {
      setAscendancyOverrides((prev) => ({ ...prev, [ascendancy]: override }));
    },
    []
  );

  const handleResetAscendancyOverride = useCallback(
    (ascendancy: string) => {
      setAscendancyOverrides((prev) => {
        const next = { ...prev };
        delete next[ascendancy];
        return next;
      });
      showToast(`Reset ${ascendancy} modifiers to defaults.`);
    },
    [showToast]
  );

  const handleImportProfile = useCallback(
    (
      imported: BuildProfile,
      applySuggestedClass: boolean,
      ascendancyOverride?: AscendancyOverride
    ) => {
      setCustomProfiles((prev) => [imported, ...prev]);
      if (ascendancyOverride && imported.suggestedAscendancy) {
        setAscendancyOverrides((prev) => ({
          ...prev,
          [imported.suggestedAscendancy!]: ascendancyOverride,
        }));
      }
      updateActiveCharacter((c) => ({
        ...c,
        profileId: imported.id,
        ...(applySuggestedClass && imported.suggestedClass && imported.suggestedClass !== 'Any'
          ? {
              poeClass: imported.suggestedClass,
              ascendancy: imported.suggestedAscendancy ?? '',
            }
          : {}),
      }));
      showToast(`Imported & activated "${imported.name}"!`);
    },
    [updateActiveCharacter, showToast]
  );

  const applyGameContext = useCallback((ctx: GameContext) => {
    setGameContext(ctx);
  }, []);

  useEffect(() => {
    if (settings.clientLogPath) {
      setClientLogPath(settings.clientLogPath).then(applyGameContext).catch(() => {});
    } else {
      getGameContext().then(applyGameContext).catch(() => {});
    }
  }, [settings.clientLogPath, applyGameContext]);

  useEffect(() => {
    let unlisten = () => {};
    let cancelled = false;
    listenGameContext((ctx) => {
      if (!cancelled) applyGameContext(ctx);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten();
    };
  }, [applyGameContext]);

  const handleToggleMode = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      displayMode: prev.displayMode === 'overlay' ? 'companion' : 'overlay',
    }));
  }, []);

  const handleParseRawTextRef = useRef(handleParseRawText);
  handleParseRawTextRef.current = handleParseRawText;
  const handleToggleModeRef = useRef(handleToggleMode);
  handleToggleModeRef.current = handleToggleMode;

  // Listen to native Tauri global shortcuts & passive clipboard watcher once on mount
  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    async function wire() {
      const u1 = await listenDesktopEvent('poe2-clipboard-item', (txt) => {
        if (txt) handleParseRawTextRef.current(txt, false);
      });
      const u2 = await listenDesktopEvent('hotkey-inspect', (txt) => {
        if (txt) handleParseRawTextRef.current(txt, false);
      });
      const u3 = await listenDesktopEvent('hotkey-pin-equipped', (txt) => {
        if (txt) handleParseRawTextRef.current(txt, true);
      });
      const u4 = await listenDesktopEvent('hotkey-toggle-mode', () => {
        handleToggleModeRef.current();
      });

      if (cancelled) {
        [u1, u2, u3, u4].forEach((fn) => fn());
      } else {
        unlisteners.push(u1, u2, u3, u4);
      }
    }

    wire();
    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  // Escape closes modals -> exits Scan/Craft Mode -> hides Overlay;
  // Ctrl+C / Ctrl+Alt+C while app is focused with no text selected reminds user to focus PoE 2 first.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showProfileImport) {
          setShowProfileImport(false);
        } else if (showProfileEditor) {
          setShowProfileEditor(false);
        } else if (showSettings) {
          setShowSettings(false);
        } else if (scanMode) {
          handleStopScan();
        } else if (craftMode) {
          handleStopCraft();
        } else if (settings.displayMode === 'overlay') {
          hideNativeWindow().catch(() => {});
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c') {
        const selectedText = window.getSelection()?.toString().trim() ?? '';
        if (selectedText.length > 0) return;

        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;

        showToast('Click back into Path of Exile 2 before pressing Ctrl+C to copy an item.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    showProfileImport,
    showProfileEditor,
    showSettings,
    scanMode,
    handleStopScan,
    craftMode,
    handleStopCraft,
    settings.displayMode,
    showToast,
  ]);

  const handleClearSlot = useCallback(
    (slot: EquippedSlotKey) => {
      updateActiveCharacter((c) => {
        const next = { ...c.equipped };
        delete next[slot];
        return { ...c, equipped: next };
      });
    },
    [updateActiveCharacter]
  );

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent relative">
      {settings.displayMode === 'overlay' ? (
        <OverlayView
          settings={settings}
          characters={characters}
          activeCharacter={activeCharacter}
          profile={profile}
          builtinProfiles={BUILTIN_PROFILES}
          customProfiles={customProfiles}
          priorities={priorities}
          gameContext={gameContext}
          evaluation={evaluation}
          comparison={comparison}
          comparedSlotKey={comparisonSlotInfo.selectedKey}
          availableCompareSlots={comparisonSlotInfo.availableKeys}
          scanMode={scanMode}
          scanWeaponSet={scanWeaponSet}
          scanTargetSlot={scanTargetSlot}
          scannedSession={scannedSession}
          craftMode={craftMode}
          craftSteps={craftSteps}
          craftPlan={craftPlan}
          onSelectCharacter={selectCharacter}
          onSelectProfile={(id) => updateActiveCharacter((c) => ({ ...c, profileId: id }))}
          onUpdateLevel={(lvl) =>
            updateActiveCharacter((c) => ({
              ...c,
              priorities: { ...c.priorities, characterLevel: lvl },
            }))
          }
          onChangeActiveWeaponSet={(set) => {
            updateActiveCharacter((c) => ({ ...c, activeWeaponSet: set }));
            setCompareSlotOverride(null);
          }}
          onSelectCompareSlot={(k) => setCompareSlotOverride(k)}
          onStartScan={handleStartScan}
          onStopScan={handleStopScan}
          onChangeScanWeaponSet={setScanWeaponSet}
          onSelectScanTargetSlot={setScanTargetSlot}
          onStartCraft={() => handleStartCraft(null)}
          onCraftCurrentItem={() => handleStartCraft(currentItem)}
          onResetCraft={handleResetCraft}
          onStopCraft={handleStopCraft}
          onInspectClipboard={handleInspectClipboard}
          onPinEquipped={() => handlePinCurrentItem()}
          onClearEquippedSlot={handleClearSlot}
          onOpenProfileEditor={() => setShowProfileEditor(true)}
          onOpenProfileImport={() => setShowProfileImport(true)}
          onSwitchToCompanion={() => setSettings((s) => ({ ...s, displayMode: 'companion' }))}
          onOpenSettings={() => setShowSettings(true)}
          onHideOverlay={() =>
            hideNativeWindow().catch(() =>
              showToast('In desktop mode, Esc hides the overlay to system tray.')
            )
          }
        />
      ) : (
        <CompanionView
          settings={settings}
          characters={characters}
          activeCharacter={activeCharacter}
          profile={profile}
          builtinProfiles={BUILTIN_PROFILES}
          customProfiles={customProfiles}
          priorities={priorities}
          gameContext={gameContext}
          equippedBySlot={equippedBySlot}
          evaluation={evaluation}
          comparison={comparison}
          comparedSlotKey={comparisonSlotInfo.selectedKey}
          availableCompareSlots={comparisonSlotInfo.availableKeys}
          scanMode={scanMode}
          scanWeaponSet={scanWeaponSet}
          scanTargetSlot={scanTargetSlot}
          scannedSession={scannedSession}
          craftMode={craftMode}
          craftSteps={craftSteps}
          craftPlan={craftPlan}
          history={history}
          onSelectCharacter={selectCharacter}
          onCreateCharacter={handleCreateCharacter}
          onRenameCharacter={handleRenameCharacter}
          onDeleteCharacter={handleDeleteCharacter}
          onSelectClass={(poeClass) =>
            updateActiveCharacter((c) => ({ ...c, poeClass, ascendancy: '' }))
          }
          onSelectAscendancy={(ascendancy) =>
            updateActiveCharacter((c) => ({ ...c, ascendancy }))
          }
          onSelectProfile={(id) => updateActiveCharacter((c) => ({ ...c, profileId: id }))}
          onUpdatePriorities={(next) =>
            updateActiveCharacter((c) => ({ ...c, priorities: next }))
          }
          onChangeActiveWeaponSet={(set) => {
            updateActiveCharacter((c) => ({ ...c, activeWeaponSet: set }));
            setCompareSlotOverride(null);
          }}
          onSelectCompareSlot={(k) => setCompareSlotOverride(k)}
          onStartScan={handleStartScan}
          onStopScan={handleStopScan}
          onChangeScanWeaponSet={setScanWeaponSet}
          onSelectScanTargetSlot={setScanTargetSlot}
          onStartCraft={() => handleStartCraft(null)}
          onCraftCurrentItem={() => handleStartCraft(currentItem)}
          onResetCraft={handleResetCraft}
          onStopCraft={handleStopCraft}
          onParseRawText={handleParseRawText}
          onInspectClipboard={handleInspectClipboard}
          onPinEquipped={handlePinCurrentItem}
          onClearSlot={handleClearSlot}
          onInspectSavedItem={handleInspectSavedItem}
          onSelectHistoryItem={(raw) => {
            handleStopScan();
            setCraftMode(false);
            handleInspectSavedItem(raw);
          }}
          onOpenProfileEditor={() => setShowProfileEditor(true)}
          onOpenProfileImport={() => setShowProfileImport(true)}
          onSwitchToOverlay={() => setSettings((s) => ({ ...s, displayMode: 'overlay' }))}
          onOpenSettings={() => setShowSettings(true)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          gameContext={gameContext}
          onUpdate={setSettings}
          onGameContextChange={applyGameContext}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showProfileEditor && (
        <ProfileEditorModal
          activeProfile={profile}
          customProfiles={customProfiles}
          ascendancyOverrides={ascendancyOverrides}
          currentClass={activeCharacter.poeClass}
          currentAscendancy={activeCharacter.ascendancy}
          onSaveProfile={handleSaveCustomProfile}
          onDeleteProfile={handleDeleteCustomProfile}
          onSaveAscendancyOverride={handleSaveAscendancyOverride}
          onResetAscendancyOverride={handleResetAscendancyOverride}
          onOpenImport={() => setShowProfileImport(true)}
          onClose={() => setShowProfileEditor(false)}
        />
      )}

      {showProfileImport && (
        <ProfileImportModal
          onImportProfile={handleImportProfile}
          onClose={() => setShowProfileImport(false)}
        />
      )}

      {toast && (
        <div
          className={`pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-amber-500/40 bg-stone-900/95 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg max-w-[92%] text-center transition-all duration-200 ease-out ${
            toastVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
