import { useCallback, useEffect, useMemo, useState } from 'react';
import { EquippedSlotKey, ItemEvaluation, ParsedItem, WeaponSet } from './types/item';
import {
  AscendancyOverride,
  AscendancyOverrideMap,
  BuildProfile,
  CharacterLoadout,
  LevelingPriorities,
  PoE2Class,
} from './types/profile';
import { AppSettings, CoachResponse, GameContext } from './types/settings';
import { parsePoE2Item } from './engine/parser';
import { formatClassIdentity, POE2_CLASSES } from './engine/classes';
import {
  BUILTIN_PROFILES,
  DEFAULT_PRIORITIES,
  getProfileById,
  LEGACY_PROFILE_MIGRATION,
} from './engine/profiles';
import { evaluateItem } from './engine/evaluator';
import { compareEvaluations } from './engine/comparator';
import {
  applyEquippedItem,
  getSlotShortLabel,
  pickComparisonSlot,
  resolvePinTargetSlot,
} from './engine/slots';
import {
  askAICoach,
  DEFAULT_SETTINGS,
  getGameContext,
  hideNativeWindow,
  listenDesktopEvent,
  listenGameContext,
  readClipboardText,
  setClientLogPath,
  setNativeAutoWatch,
  setNativeDisplayMode,
} from './lib/bridge';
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
    return Array.isArray(parsed) ? parsed.map((p) => ({ ...p, isCustom: true })) : [];
  } catch {
    return [];
  }
}

function loadAscendancyOverrides(): AscendancyOverrideMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ascendancyOverrides);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as AscendancyOverrideMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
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
    ascendancy: raw.ascendancy ?? '',
    profileId,
    priorities: { ...DEFAULT_PRIORITIES, ...(raw.priorities ?? {}) },
    activeWeaponSet: raw.activeWeaponSet === 2 ? 2 : 1,
    equipped: raw.equipped ?? {},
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
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachResponse, setCoachResponse] = useState<CoachResponse | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [showProfileImport, setShowProfileImport] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Quick Gear Scan state
  const [scanMode, setScanMode] = useState(false);
  const [scanWeaponSet, setScanWeaponSet] = useState<WeaponSet>(1);
  const [scanTargetSlot, setScanTargetSlot] = useState<EquippedSlotKey | null>(null);
  const [scannedSession, setScannedSession] = useState<Set<EquippedSlotKey>>(() => new Set());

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
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  // Re-evaluate live whenever item, profile, ascendancy, overrides, or priorities change
  const evaluation = useMemo(() => {
    if (!currentItem) return null;
    return evaluateItem(
      currentItem,
      profile,
      priorities,
      activeCharacter.ascendancy,
      ascendancyOverrides
    );
  }, [currentItem, profile, priorities, activeCharacter.ascendancy, ascendancyOverrides]);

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
    if (!evaluation || !comparisonSlotInfo.selectedKey) return null;
    const eqItem = equippedBySlot[comparisonSlotInfo.selectedKey];
    if (!eqItem || eqItem.rawText === evaluation.item.rawText) return null;
    const eqEval = evaluateItem(
      eqItem,
      profile,
      priorities,
      activeCharacter.ascendancy,
      ascendancyOverrides
    );
    return compareEvaluations(eqEval, evaluation, profile, priorities);
  }, [
    evaluation,
    comparisonSlotInfo.selectedKey,
    equippedBySlot,
    profile,
    priorities,
    activeCharacter.ascendancy,
    ascendancyOverrides,
  ]);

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

      updateActiveCharacter((c) => ({
        ...c,
        equipped: applyEquippedItem(c.equipped, target, parsed),
      }));

      if (fromScan) {
        setScannedSession((prev) => {
          const next = new Set(prev);
          next.add(target);
          return next;
        });
        setScanTargetSlot(null);
      }

      const twoHandNote =
        (target === 'weapon1' || target === 'weapon2') && parsed.isTwoHanded
          ? ' (2H — offhand cleared)'
          : '';
      showToast(`Pinned "${parsed.name}" → ${getSlotShortLabel(target)}${twoHandNote}`);
    },
    [
      scanWeaponSet,
      activeWeaponSet,
      equippedBySlot,
      scannedSession,
      updateActiveCharacter,
      showToast,
    ]
  );

  const handleParseRawText = useCallback(
    (rawText: string, asEquipped = false, forcedSlot?: EquippedSlotKey | null) => {
      const parsed = parsePoE2Item(rawText);
      if (!parsed) {
        showToast('Clipboard text does not look like a Path of Exile 2 item.');
        return;
      }

      if (asEquipped || scanMode) {
        pinItemToEquipped(parsed, forcedSlot ?? (scanMode ? scanTargetSlot : null), scanMode);
        return;
      }

      setCurrentItem(parsed);
      setCompareSlotOverride(null);
      setCoachResponse(null);
      const ev = evaluateItem(
        parsed,
        profile,
        priorities,
        activeCharacter.ascendancy,
        ascendancyOverrides
      );
      setHistory((prev) =>
        [ev, ...prev.filter((h) => h.item.rawText !== parsed.rawText)].slice(0, 15)
      );
    },
    [
      scanMode,
      scanTargetSlot,
      pinItemToEquipped,
      profile,
      priorities,
      activeCharacter.ascendancy,
      ascendancyOverrides,
      showToast,
    ]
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
      pinItemToEquipped(currentItem, forcedSlot, false);
    },
    [currentItem, pinItemToEquipped]
  );

  const handleStartScan = useCallback(() => {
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
      setActiveCharacterId(newChar.id);
      setCompareSlotOverride(null);
      showToast(`Created loadout "${newChar.name}".`);
    },
    [characters.length, showToast]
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
        setActiveCharacterId(remaining[0].id);
      }
      showToast('Deleted character loadout.');
    },
    [characters, activeCharacterId, showToast]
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

  const zoneSummary = useMemo(() => {
    const parts = [
      gameContext.actLabel,
      gameContext.currentZone,
      gameContext.areaLevel ? `Area Lv.${gameContext.areaLevel}` : null,
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' • ') : undefined;
  }, [gameContext]);

  const handleAskCoach = useCallback(
    async (customQuestion?: string) => {
      if (!evaluation) return;
      setCoachLoading(true);
      setCoachResponse(null);

      const eqItem = comparisonSlotInfo.selectedKey
        ? equippedBySlot[comparisonSlotInfo.selectedKey]
        : undefined;

      const classIdentity = formatClassIdentity(
        activeCharacter.poeClass,
        activeCharacter.ascendancy
      );
      const profileSummary = [
        classIdentity ? `Class: ${classIdentity}` : null,
        `Playstyle: ${profile.name}`,
        profile.description ? `(${profile.description})` : null,
      ]
        .filter(Boolean)
        .join(' — ');

      const res = await askAICoach(settings.ai, {
        candidateRaw: evaluation.item.rawText,
        equippedRaw:
          eqItem && eqItem.rawText !== evaluation.item.rawText ? eqItem.rawText : undefined,
        profileSummary,
        evaluationSummary: `Grade ${evaluation.grade} (${evaluation.score}/100): ${evaluation.verdict}. ${evaluation.summary}. Callouts: ${evaluation.callouts.map((c) => c.title).join('; ')}`,
        comparisonSummary: comparison
          ? `${comparison.verdict} (${comparison.scoreDelta >= 0 ? '+' : ''}${comparison.scoreDelta} pts): ${comparison.headline}`
          : undefined,
        characterLevel: priorities.characterLevel,
        zoneContext: zoneSummary,
        userQuestion: customQuestion,
      });

      setCoachResponse(res);
      setCoachLoading(false);
    },
    [
      evaluation,
      comparisonSlotInfo.selectedKey,
      equippedBySlot,
      activeCharacter.poeClass,
      activeCharacter.ascendancy,
      settings.ai,
      profile,
      comparison,
      priorities.characterLevel,
      zoneSummary,
    ]
  );

  const handleToggleMode = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      displayMode: prev.displayMode === 'overlay' ? 'companion' : 'overlay',
    }));
  }, []);

  // Listen to native Tauri global shortcuts & passive clipboard watcher
  useEffect(() => {
    const unlisteners: (() => void)[] = [];
    let cancelled = false;

    async function wire() {
      const u1 = await listenDesktopEvent('poe2-clipboard-item', (txt) => {
        if (txt) handleParseRawText(txt, false);
      });
      const u2 = await listenDesktopEvent('hotkey-inspect', (txt) => {
        if (txt) handleParseRawText(txt, false);
      });
      const u3 = await listenDesktopEvent('hotkey-pin-equipped', (txt) => {
        if (txt) handleParseRawText(txt, true);
      });
      const u4 = await listenDesktopEvent('hotkey-ask-coach', () => {
        handleAskCoach();
      });
      const u5 = await listenDesktopEvent('hotkey-toggle-mode', () => {
        handleToggleMode();
      });

      if (cancelled) {
        [u1, u2, u3, u4, u5].forEach((fn) => fn());
      } else {
        unlisteners.push(u1, u2, u3, u4, u5);
      }
    }

    wire();
    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [handleParseRawText, handleAskCoach, handleToggleMode]);

  // Escape closes modals -> exits Scan Mode -> hides Overlay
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
        } else if (settings.displayMode === 'overlay') {
          hideNativeWindow().catch(() => {});
        }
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
    settings.displayMode,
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
          coachLoading={coachLoading}
          coachResponse={coachResponse}
          onSelectCharacter={(id) => {
            setActiveCharacterId(id);
            setCompareSlotOverride(null);
          }}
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
          onInspectClipboard={handleInspectClipboard}
          onPinEquipped={() => handlePinCurrentItem()}
          onClearEquippedSlot={handleClearSlot}
          onAskCoach={handleAskCoach}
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
          history={history}
          coachLoading={coachLoading}
          coachResponse={coachResponse}
          onSelectCharacter={(id) => {
            setActiveCharacterId(id);
            setCompareSlotOverride(null);
          }}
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
          onParseRawText={handleParseRawText}
          onInspectClipboard={handleInspectClipboard}
          onPinEquipped={handlePinCurrentItem}
          onClearSlot={handleClearSlot}
          onSelectHistoryItem={(raw) => {
            setScanMode(false);
            handleParseRawText(raw, false);
          }}
          onAskCoach={handleAskCoach}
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
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-amber-500/40 bg-stone-900/95 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg max-w-[92%] truncate">
          {toast}
        </div>
      )}
    </div>
  );
}
