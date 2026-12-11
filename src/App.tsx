import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EquippedSlotKey, ItemEvaluation, ParsedItem, WeaponSet } from './types/item';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  PoE2Class,
} from './types/profile';
import { AppSettings, GameContext, HotkeyBindingInfo, UpdateState } from './types/settings';
import { looksLikeOtherLanguagePoE2Item, parsePoE2Item } from './engine/parser';
import { POE2_CLASSES } from './engine/classes';
import { BUILTIN_PROFILES, DEFAULT_PRIORITIES, getProfileById } from './engine/profiles';
import { comparisonLevel, evaluateItem } from './engine/evaluator';
import { compareEvaluations } from './engine/comparator';
import { resolveEffectiveWeights } from './engine/ascendancies';
import { applyBuildSetup, withPlaystyle } from './engine/buildSetup';
import { buildVendorSearch } from './engine/vendorSearch';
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
  appendCopiedItem,
  checkForUpdate,
  DEFAULT_HOTKEY_BINDINGS,
  getHotkeyFailures,
  getHotkeys,
  hideNativeWindow,
  hotkeyBindingsToMap,
  installUpdate,
  isTauriRuntime,
  listenDesktopEvent,
  listenGameContext,
  listenHotkeyFailures,
  readClipboardText,
  setClientLogPath,
  setNativeAutoWatch,
  setNativeDisplayMode,
} from './lib/bridge';
import { resolveManualPinSlot } from './lib/pinSlot';
import { loadPersistedState, PersistedState, STORAGE_KEYS } from './lib/storage';
import { OverlayView } from './components/OverlayView';
import { CompanionView } from './components/CompanionView';
import { SettingsModal } from './components/SettingsModal';
import { ProfileEditorModal } from './components/ProfileEditorModal';
import { ProfileImportModal } from './components/ProfileImportModal';

const NO_CLIPBOARD_ITEM_MESSAGE = 'No Path of Exile 2 item on the clipboard.';

export default function App() {
  const [persisted] = useState(() => loadPersistedState(localStorage));
  const [settings, setSettings] = useState<AppSettings>(persisted.settings);
  const [customProfiles, setCustomProfiles] = useState<BuildProfile[]>(persisted.customProfiles);
  const [ascendancyOverrides, setAscendancyOverrides] = useState<AscendancyOverrideMap>(
    persisted.ascendancyOverrides
  );
  const [characters, setCharacters] = useState<CharacterLoadout[]>(persisted.characters);
  const [activeCharacterId, setActiveCharacterId] = useState<string>(persisted.activeCharacterId);

  const activeCharacter = useMemo(
    () => characters.find((c) => c.id === activeCharacterId) ?? characters[0],
    [characters, activeCharacterId]
  );

  const [currentItem, setCurrentItem] = useState<ParsedItem | null>(null);
  const [compareSlotOverride, setCompareSlotOverride] = useState<EquippedSlotKey | null>(null);
  const [gameContext, setGameContext] = useState<GameContext>({});
  const [hotkeyBindings, setHotkeyBindings] = useState<HotkeyBindingInfo[]>(DEFAULT_HOTKEY_BINDINGS);
  const hotkeys = useMemo(() => hotkeyBindingsToMap(hotkeyBindings), [hotkeyBindings]);
  const [history, setHistory] = useState<ItemEvaluation[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [showProfileImport, setShowProfileImport] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimersRef = useRef<{ fade?: number; clear?: number }>({});
  const [updateState, setUpdateState] = useState<UpdateState>({
    status: 'idle',
    currentVersion: null,
    available: null,
    error: null,
  });
  const startupUpdateCheckDoneRef = useRef(false);

  // Quick Gear Scan state
  const [scanMode, setScanMode] = useState(false);
  const [scanWeaponSet, setScanWeaponSet] = useState<WeaponSet>(1);
  const [scanTargetSlot, setScanTargetSlot] = useState<EquippedSlotKey | null>(null);
  const [scannedSession, setScannedSession] = useState<Set<EquippedSlotKey>>(() => new Set());

  // Crafting Mode state
  const [craftMode, setCraftMode] = useState(false);
  const [craftItems, setCraftItems] = useState<ParsedItem[]>([]);

  // The playstyle as saved, and as this character plays it (its weapon, delivery and damage type).
  const playstyle = useMemo(
    () => getProfileById(activeCharacter.profileId, customProfiles),
    [activeCharacter.profileId, customProfiles]
  );
  const profile = useMemo(
    () => applyBuildSetup(playstyle, activeCharacter.buildSetup),
    [playstyle, activeCharacter.buildSetup]
  );
  // The playstyle's weights after the ascendancy, before the build focus.
  const preFocusWeights = useMemo(
    () => resolveEffectiveWeights(profile, activeCharacter.ascendancy, ascendancyOverrides).weights,
    [profile, activeCharacter.ascendancy, ascendancyOverrides]
  );
  // The weights every evaluation scores with: the playstyle's, after the ascendancy and the build focus.
  const effectiveWeights = useMemo(
    () =>
      resolveEffectiveWeights(profile, activeCharacter.ascendancy, ascendancyOverrides, activeCharacter.priorities.buildFocus).weights,
    [profile, activeCharacter.ascendancy, ascendancyOverrides, activeCharacter.priorities.buildFocus]
  );
  const priorities = activeCharacter.priorities;
  const vendorSearch = useMemo(
    () => buildVendorSearch(profile, effectiveWeights, priorities),
    [profile, effectiveWeights, priorities]
  );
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

  // Load authoritative hotkey bindings from Rust on mount
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    getHotkeys()
      .then((bindings) => {
        if (!cancelled && bindings.length > 0) setHotkeyBindings(bindings);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync window display mode with Tauri native window
  useEffect(() => {
    setNativeDisplayMode(settings.displayMode).catch(() => {});
  }, [settings.displayMode]);

  const showToast = useCallback((msg: string, durationMs = 2400) => {
    if (toastTimersRef.current.fade) window.clearTimeout(toastTimersRef.current.fade);
    if (toastTimersRef.current.clear) window.clearTimeout(toastTimersRef.current.clear);
    setToast(msg);
    requestAnimationFrame(() => setToastVisible(true));
    toastTimersRef.current.fade = window.setTimeout(() => {
      setToastVisible(false);
    }, durationMs);
    toastTimersRef.current.clear = window.setTimeout(() => {
      setToast(null);
    }, durationMs + 200);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlisten = () => {};
    const shown = new Set<string>();

    const reportFailures = (failed: string[]) => {
      if (cancelled) return;
      const fresh = failed.filter((combo) => !shown.has(combo));
      if (fresh.length === 0) return;
      fresh.forEach((combo) => shown.add(combo));
      showToast(
        `Hotkeys unavailable: ${fresh.join(', ')}. Another app may be using them.`
      );
    };

    // Listen first, then fetch what already failed, so a failure between the two isn't lost.
    listenHotkeyFailures(reportFailures)
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {})
      .then(() => getHotkeyFailures())
      .then(reportFailures);

    return () => {
      cancelled = true;
      unlisten();
    };
  }, [showToast]);

  const handleCheckForUpdate = useCallback(async () => {
    setUpdateState((prev) => ({ ...prev, status: 'checking', error: null }));
    try {
      const result = await checkForUpdate();
      if (result.update) {
        setUpdateState({
          status: 'available',
          currentVersion: result.currentVersion,
          available: result.update,
          error: null,
        });
      } else {
        setUpdateState({
          status: 'up_to_date',
          currentVersion: result.currentVersion,
          available: null,
          error: null,
        });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setUpdateState((prev) => ({
        status: prev.available ? 'available' : 'idle',
        currentVersion: prev.currentVersion,
        available: prev.available,
        error: message,
      }));
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateState.available || updateState.status === 'installing') return;
    setUpdateState((prev) => ({ ...prev, status: 'installing', error: null }));
    try {
      await installUpdate();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setUpdateState((prev) => ({
        status: 'available',
        currentVersion: prev.currentVersion,
        available: prev.available,
        error: message,
      }));
    }
  }, [updateState.available, updateState.status]);

  // Opt-in startup update check (runs at most once per launch, only when enabled in settings)
  useEffect(() => {
    if (startupUpdateCheckDoneRef.current) return;
    startupUpdateCheckDoneRef.current = true;
    if (!settings.checkUpdatesOnStart || !isTauriRuntime()) return;

    let cancelled = false;
    checkForUpdate()
      .then((result) => {
        if (cancelled) return;
        if (result.update) {
          setUpdateState({
            status: 'available',
            currentVersion: result.currentVersion,
            available: result.update,
            error: null,
          });
          showToast(`Update v${result.update.version} available — open Settings to install.`);
        } else {
          setUpdateState({
            status: 'up_to_date',
            currentVersion: result.currentVersion,
            available: null,
            error: null,
          });
        }
      })
      .catch(() => {
        // Silent on background startup check; manual check surfaces errors directly.
      });

    return () => {
      cancelled = true;
    };
  }, [settings.checkUpdatesOnStart, showToast]);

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
    return compareEvaluations(eqEval, candidateEval, profile, priorities, { displacedOffhand, weights: effectiveWeights });
  }, [
    evaluation,
    comparisonSlotInfo.selectedKey,
    equippedBySlot,
    profile,
    priorities,
    activeCharacter.ascendancy,
    ascendancyOverrides,
    effectiveWeights,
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
    return buildCraftPlan(craftSteps, profile, priorities, comparison, effectiveWeights);
  }, [craftMode, craftSteps, profile, priorities, comparison, effectiveWeights]);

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
      if (!parsed) {
        if (looksLikeOtherLanguagePoE2Item(rawText)) {
          showToast(
            'This item was copied from a non-English game client. GearMaster only supports the English client for now.',
            5000
          );
        } else {
          showToast('Clipboard text does not look like a Path of Exile 2 item.');
        }
      }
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

  /**
   * A saved item (history entry or equipped slot) opened for a look: never pinned or added to a craft.
   * It ends any craft, whose panel compares and pins the item on screen.
   */
  const handleInspectSavedItem = useCallback(
    (rawText: string) => {
      const parsed = parseItemText(rawText);
      if (!parsed) return;
      setCraftMode(false);
      setCraftItems([]);
      showInspectedItem(parsed);
    },
    [parseItemText, showInspectedItem]
  );

  // Opt-in (Settings > Your data): keep the raw text of each item copied from the clipboard, parsed
  // or not, for parser bug reports. Only clipboard text already recognised as a PoE2 item gets here.
  const saveCopiedItemsRef = useRef(settings.saveCopiedItems);
  saveCopiedItemsRef.current = settings.saveCopiedItems;
  const lastSavedCopyRef = useRef<string | null>(null);
  const saveCopiedItem = useCallback((text: string) => {
    if (!saveCopiedItemsRef.current || text === lastSavedCopyRef.current) return;
    lastSavedCopyRef.current = text;
    appendCopiedItem(text).catch(() => {});
  }, []);

  const handleInspectClipboard = useCallback(async () => {
    const text = await readClipboardText();
    if (!text) {
      showToast(NO_CLIPBOARD_ITEM_MESSAGE);
      return;
    }
    saveCopiedItem(text);
    handleParseRawText(text, false);
  }, [handleParseRawText, saveCopiedItem, showToast]);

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

  const handleRestoreData = useCallback(
    (next: PersistedState, nextHotkeys: HotkeyBindingInfo[] | null) => {
      setSettings(next.settings);
      setCustomProfiles(next.customProfiles);
      setAscendancyOverrides(next.ascendancyOverrides);
      setCharacters(next.characters);
      setActiveCharacterId(next.activeCharacterId);
      if (nextHotkeys?.length) setHotkeyBindings(nextHotkeys);
      setCurrentItem(null);
      setCompareSlotOverride(null);
      setHistory([]);
      handleStopScan();
      handleStopCraft();
    },
    [handleStopScan, handleStopCraft]
  );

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
      updateActiveCharacter((c) => withPlaystyle(c, saved.id));
      showToast(`Saved & activated "${saved.name}".`);
    },
    [updateActiveCharacter, showToast]
  );

  const handleDeleteCustomProfile = useCallback(
    (profileId: string) => {
      setCustomProfiles((prev) => prev.filter((p) => p.id !== profileId));
      setCharacters((prev) =>
        prev.map((c) =>
          c.profileId === profileId ? withPlaystyle(c, 'playstyle_general') : c
        )
      );
      showToast('Deleted custom profile.');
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
        ...withPlaystyle(c, imported.id),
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

  // An empty path means auto-detect; setting it also drops a custom path chosen earlier.
  useEffect(() => {
    setClientLogPath(settings.clientLogPath).then(applyGameContext).catch(() => {});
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
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Listen to native Tauri global shortcuts & passive clipboard watcher once on mount
  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    async function wire() {
      const u1 = await listenDesktopEvent('poe2-clipboard-item', (txt) => {
        if (txt) {
          saveCopiedItem(txt);
          handleParseRawTextRef.current(txt, false);
        }
      });
      const u2 = await listenDesktopEvent('hotkey-inspect', (txt) => {
        if (txt) {
          saveCopiedItem(txt);
          handleParseRawTextRef.current(txt, false);
        } else {
          showToastRef.current(NO_CLIPBOARD_ITEM_MESSAGE);
        }
      });
      const u3 = await listenDesktopEvent('hotkey-pin-equipped', (txt) => {
        if (txt) {
          saveCopiedItem(txt);
          handleParseRawTextRef.current(txt, true);
        } else {
          showToastRef.current(NO_CLIPBOARD_ITEM_MESSAGE);
        }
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
  }, [saveCopiedItem]);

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
          hotkeys={hotkeys}
          characters={characters}
          activeCharacter={activeCharacter}
          profile={playstyle}
          builtinProfiles={BUILTIN_PROFILES}
          customProfiles={customProfiles}
          priorities={priorities}
          vendorSearch={vendorSearch}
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
          onSelectProfile={(id) => updateActiveCharacter((c) => withPlaystyle(c, id))}
          onUpdateBuildSetup={(buildSetup) => updateActiveCharacter((c) => ({ ...c, buildSetup }))}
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
          hotkeys={hotkeys}
          characters={characters}
          activeCharacter={activeCharacter}
          profile={playstyle}
          playstyleWeights={effectiveWeights}
          preFocusWeights={preFocusWeights}
          vendorSearch={vendorSearch}
          onUpdateBuildSetup={(buildSetup) => updateActiveCharacter((c) => ({ ...c, buildSetup }))}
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
          onSelectProfile={(id) => updateActiveCharacter((c) => withPlaystyle(c, id))}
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
            handleInspectSavedItem(raw);
          }}
          onOpenProfileEditor={() => setShowProfileEditor(true)}
          onOpenProfileImport={() => setShowProfileImport(true)}
          onSwitchToOverlay={() => setSettings((s) => ({ ...s, displayMode: 'overlay' }))}
          onOpenSettings={() => setShowSettings(true)}
          updateAvailable={Boolean(updateState.available)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          persistedState={{
            settings,
            customProfiles,
            ascendancyOverrides,
            characters,
            activeCharacterId: activeCharacter.id,
          }}
          hotkeyBindings={hotkeyBindings}
          gameContext={gameContext}
          updateState={updateState}
          onUpdate={setSettings}
          onHotkeyBindingsChange={setHotkeyBindings}
          onGameContextChange={applyGameContext}
          onCheckForUpdate={handleCheckForUpdate}
          onInstallUpdate={handleInstallUpdate}
          onRestoreData={handleRestoreData}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showProfileEditor && (
        <ProfileEditorModal
          activeProfile={playstyle}
          customProfiles={customProfiles}
          ascendancyOverrides={ascendancyOverrides}
          currentClass={activeCharacter.poeClass}
          currentAscendancy={activeCharacter.ascendancy}
          onSaveProfile={handleSaveCustomProfile}
          onDeleteProfile={handleDeleteCustomProfile}
          onSaveAscendancyOverrides={setAscendancyOverrides}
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
