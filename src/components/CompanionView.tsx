import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Download,
  Hammer,
  History,
  Layers,
  MapPin,
  Pencil,
  Pin,
  Plus,
  Radio,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  ComparisonResult,
  EquippedSlotKey,
  ItemEvaluation,
  ParsedItem,
  WeaponSet,
} from '../types/item';
import { BuildProfile, BuildSetup, CharacterLoadout, FocusKey, LevelingPriorities, PoE2Class, StatWeights } from '../types/profile';
import { AppSettings, GameContext, HotkeyMap } from '../types/settings';
import { FOCUS_STATS, MAX_BUILD_FOCUS, describePlaystyleValues, focusAddsNothing, statLabel } from '../engine/ascendancies';
import { getAscendanciesForClass, POE2_CLASSES } from '../engine/classes';
import { ALL_EQUIPPED_SLOTS, getSlotShortLabel } from '../engine/slots';
import { CraftPlan, CraftStepSnapshot } from '../engine/crafting';
import { isOffhandBlockedByTwoHand } from '../lib/offhandSlot';
import { EvalCard } from './EvalCard';
import { ComparePanel } from './ComparePanel';
import { GearScanBanner } from './GearScanBanner';
import { CraftingPanel } from './CraftingPanel';
import { BuildSetupControls } from './BuildSetupControls';
import { Dropdown, DropdownItem, DropdownOption } from './Dropdown';
import { VendorSearch } from '../engine/vendorSearch';
import { VendorSearchButton } from './VendorSearchButton';

const CLASS_ITEMS = POE2_CLASSES.map((c) => ({ value: c.id, label: c.label }));

interface CompanionViewProps {
  settings: AppSettings;
  hotkeys: HotkeyMap;
  characters: CharacterLoadout[];
  activeCharacter: CharacterLoadout;
  profile: BuildProfile;
  /** The playstyle's weights after the ascendancy and the build focus. */
  playstyleWeights: StatWeights;
  /** The playstyle's weights before the build focus, to tell which picks would change nothing. */
  preFocusWeights: StatWeights;
  /** A vendor search for the build's main stats. */
  vendorSearch: VendorSearch;
  builtinProfiles: BuildProfile[];
  customProfiles: BuildProfile[];
  priorities: LevelingPriorities;
  gameContext: GameContext;
  equippedBySlot: Partial<Record<EquippedSlotKey, ParsedItem>>;
  evaluation: ItemEvaluation | null;
  comparison: ComparisonResult | null;
  comparedSlotKey: EquippedSlotKey | null;
  availableCompareSlots: EquippedSlotKey[];
  scanMode: boolean;
  scanWeaponSet: WeaponSet;
  scanTargetSlot: EquippedSlotKey | null;
  scannedSession: Set<EquippedSlotKey>;
  craftMode: boolean;
  craftSteps: CraftStepSnapshot[];
  craftPlan: CraftPlan | null;
  history: ItemEvaluation[];
  onSelectCharacter: (charId: string) => void;
  onCreateCharacter: (name: string, poeClass: PoE2Class, level: number) => void;
  onRenameCharacter: (name: string) => void;
  onDeleteCharacter: (charId: string) => void;
  onSelectClass: (poeClass: PoE2Class) => void;
  onSelectAscendancy: (ascendancy: string) => void;
  onSelectProfile: (profileId: string) => void;
  onUpdateBuildSetup: (setup: BuildSetup) => void;
  onUpdatePriorities: (next: LevelingPriorities) => void;
  onChangeActiveWeaponSet: (set: WeaponSet) => void;
  onSelectCompareSlot: (slot: EquippedSlotKey) => void;
  onStartScan: () => void;
  onStopScan: () => void;
  onChangeScanWeaponSet: (set: WeaponSet) => void;
  onSelectScanTargetSlot: (slot: EquippedSlotKey | null) => void;
  onStartCraft: () => void;
  onCraftCurrentItem: () => void;
  onResetCraft: () => void;
  onStopCraft: () => void;
  onParseRawText: (raw: string, asEquipped?: boolean, forcedSlot?: EquippedSlotKey | null) => void;
  onInspectSavedItem: (raw: string) => void;
  onInspectClipboard: () => void;
  onPinEquipped: (forcedSlot?: EquippedSlotKey | null) => void;
  onClearSlot: (slot: EquippedSlotKey) => void;
  onSelectHistoryItem: (rawText: string) => void;
  onOpenProfileEditor: () => void;
  onOpenProfileImport: () => void;
  onSwitchToOverlay: () => void;
  onOpenSettings: () => void;
  updateAvailable?: boolean;
}

export const CompanionView: React.FC<CompanionViewProps> = ({
  settings,
  hotkeys,
  characters,
  activeCharacter,
  profile,
  playstyleWeights,
  preFocusWeights,
  vendorSearch,
  builtinProfiles,
  customProfiles,
  priorities,
  gameContext,
  equippedBySlot,
  evaluation,
  comparison,
  comparedSlotKey,
  availableCompareSlots,
  scanMode,
  scanWeaponSet,
  scanTargetSlot,
  scannedSession,
  craftMode,
  craftSteps,
  craftPlan,
  history,
  onSelectCharacter,
  onCreateCharacter,
  onRenameCharacter,
  onDeleteCharacter,
  onSelectClass,
  onSelectAscendancy,
  onSelectProfile,
  onUpdateBuildSetup,
  onUpdatePriorities,
  onChangeActiveWeaponSet,
  onSelectCompareSlot,
  onStartScan,
  onStopScan,
  onChangeScanWeaponSet,
  onSelectScanTargetSlot,
  onStartCraft,
  onCraftCurrentItem,
  onResetCraft,
  onStopCraft,
  onParseRawText,
  onInspectSavedItem,
  onInspectClipboard,
  onPinEquipped,
  onClearSlot,
  onSelectHistoryItem,
  onOpenProfileEditor,
  onOpenProfileImport,
  onSwitchToOverlay,
  onOpenSettings,
  updateAvailable = false,
}) => {
  const [pasteText, setPasteText] = useState('');
  const [creatingChar, setCreatingChar] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharClass, setNewCharClass] = useState<PoE2Class>('Any');
  const [renamingChar, setRenamingChar] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  // Collapsible states for narrow / vertically stacked mode (<lg)
  const [equippedCollapsed, setEquippedCollapsed] = useState(false);
  const [evalCollapsed, setEvalCollapsed] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [pasteCollapsed, setPasteCollapsed] = useState(true);

  const availableAscendancies = getAscendanciesForClass(activeCharacter.poeClass);
  const equippedCount = Object.keys(equippedBySlot).length;

  // The two header groups. Alone on a line a group fills it; side by side, Build takes the spare room.
  const headerGroup =
    'flex min-w-0 max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-stone-800 bg-stone-950/40 px-2 py-1';
  const groupCaption = 'text-[9px] font-semibold uppercase tracking-wider text-stone-500';
  const headerSelect =
    'rounded-md border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs font-medium text-stone-200 focus:border-amber-500/60 focus:outline-none';

  const profileItems: DropdownItem[] = [
    ...(customProfiles.length > 0
      ? [
          { heading: 'Custom Profiles' },
          ...customProfiles.map((p) => ({ value: p.id, label: `★ ${p.name}` })),
        ]
      : []),
    { heading: 'Built-in Playstyles' },
    ...builtinProfiles.map((p) => ({ value: p.id, label: p.name })),
  ];

  const setBuildFocus = (slot: number, value: string) => {
    const picks = [...priorities.buildFocus];
    if (value === 'none') picks.splice(slot, 1);
    else picks[slot] = value as keyof StatWeights;
    onUpdatePriorities({ ...priorities, buildFocus: picks.filter(Boolean) });
  };
  const playstyleValues = describePlaystyleValues(playstyleWeights, priorities.buildFocus);

  const togglePriority = (key: keyof LevelingPriorities) => {
    const val = priorities[key];
    if (typeof val === 'boolean') {
      onUpdatePriorities({ ...priorities, [key]: !val });
    }
  };

  const renderWeaponSetAction = (setNum: WeaponSet) => {
    const isActive = activeCharacter.activeWeaponSet === setNum;
    if (isActive) {
      return (
        <span className="rounded bg-amber-500/15 border border-amber-400/40 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-amber-300">
          ACTIVE
        </span>
      );
    }
    return (
      <button
        type="button"
        onClick={() => onChangeActiveWeaponSet(setNum)}
        className="rounded border border-stone-700 bg-stone-800 hover:border-amber-400/50 hover:bg-amber-500/15 hover:text-amber-200 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-stone-300 transition"
      >
        ACTIVATE
      </button>
    );
  };

  const renderSlotGroup = (
    title: string,
    group: 'set1' | 'set2' | 'armour' | 'jewellery',
    badge?: React.ReactNode
  ) => {
    const slots = ALL_EQUIPPED_SLOTS.filter((s) => s.group === group);
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between pt-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            {title}
          </span>
          {badge}
        </div>
        {slots.map(({ key, shortLabel }) => {
          const eq = equippedBySlot[key];
          const blockedBy2H = isOffhandBlockedByTwoHand(key, equippedBySlot, activeCharacter.ascendancy);
          const isTargeted = scanMode && scanTargetSlot === key;

          return (
            <div
              key={key}
              onClick={() => {
                if (scanMode) {
                  onSelectScanTargetSlot(isTargeted ? null : key);
                }
              }}
              className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs transition ${
                isTargeted
                  ? 'border-amber-400 bg-amber-500/15 cursor-pointer'
                  : scanMode
                    ? 'border-stone-800 bg-stone-900/60 hover:border-emerald-500/50 cursor-pointer'
                    : 'border-stone-800/90 bg-stone-900/60'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="text-[10px] text-stone-500">{shortLabel}</div>
                {eq ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInspectSavedItem(eq.rawText);
                    }}
                    className="truncate block text-left text-amber-200 hover:underline w-full"
                  >
                    {eq.name}
                  </button>
                ) : blockedBy2H ? (
                  <div className="text-[11px] text-stone-600 italic">Occupied by 2H weapon</div>
                ) : (
                  <div className="text-[11px] text-stone-600 italic">Empty</div>
                )}
              </div>
              {eq && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClearSlot(key);
                  }}
                  className="p-1 text-stone-500 hover:text-rose-400 shrink-0"
                  title="Unpin slot"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="h-full w-full flex flex-col bg-stone-950 text-stone-100 overflow-hidden">
      {/* Header: app title and app-level actions, then the Character and Build groups */}
      <header className="shrink-0 space-y-1.5 border-b border-stone-800 bg-stone-900/90 px-3 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-sm font-bold text-amber-400">PoE2 GearMaster</span>
            {(gameContext.actLabel || gameContext.currentZone) && (
              <span className="inline-flex min-w-0 items-center gap-1 rounded bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {[
                    gameContext.actLabel,
                    gameContext.currentZone,
                    gameContext.areaLevel ? `Area Lv.${gameContext.areaLevel}` : null,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              </span>
            )}
            <p className="hidden min-w-0 truncate text-[11px] text-stone-500 sm:block">
              {settings.autoWatchClipboard
                ? 'Auto-watching Ctrl+C clipboard from Path of Exile 2'
                : `Press ${hotkeys.inspectItem} after Ctrl+C in-game to evaluate`}
            </p>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={craftMode ? onStopCraft : onStartCraft}
              aria-pressed={craftMode}
              title={
                craftMode
                  ? 'Click to exit Crafting Mode'
                  : 'Crafting Mode — step-by-step orb & rune guidance as you craft'
              }
              className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition shrink-0 w-[104px] ${
                craftMode
                  ? 'border-violet-400 bg-violet-500/30 text-violet-100 ring-1 ring-violet-400/50'
                  : 'border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 text-violet-200'
              }`}
            >
              <Hammer className="w-3.5 h-3.5 shrink-0" />
              <span>Craft Mode</span>
            </button>

            {/* Auto-watch already checks every copied item, so the manual check is only for when it's off */}
            {!settings.autoWatchClipboard && (
              <button
                type="button"
                onClick={onInspectClipboard}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition shrink-0"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Check
              </button>
            )}

            <button
              type="button"
              onClick={onSwitchToOverlay}
              className="inline-flex items-center gap-1.5 rounded-md border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2.5 py-1.5 text-xs font-medium text-stone-200 transition shrink-0"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              Overlay HUD
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="relative rounded-md border border-stone-700 bg-stone-800 hover:bg-stone-700 p-1.5 text-stone-300 transition shrink-0"
              title={updateAvailable ? 'Settings (Update available)' : 'Settings'}
            >
              <Settings2 className="w-4 h-4" />
              {updateAvailable && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-400"
                />
              )}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-stretch gap-1.5">
          {/* Character: who is playing */}
          <div
            role="group"
            aria-label="Character"
            className={`${headerGroup} grow`}
          >
            <span className={groupCaption}>Character</span>
            <div className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-xs max-w-full">
              <User className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              {renamingChar ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onRenameCharacter(renameDraft);
                    setRenamingChar(false);
                  }}
                  className="flex items-center gap-1"
                >
                  <input
                    type="text"
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      onRenameCharacter(renameDraft);
                      setRenamingChar(false);
                    }}
                    className="w-28 bg-stone-900 px-1 text-xs text-stone-100 rounded focus:outline-none"
                  />
                </form>
              ) : (
                <Dropdown
                  label="Character loadout"
                  value={activeCharacter.id}
                  items={characters.map((c) => ({
                    value: c.id,
                    label: `${c.name} (Lv.${c.priorities.characterLevel})`,
                  }))}
                  onChoose={onSelectCharacter}
                  className="max-w-[160px] bg-transparent text-xs font-semibold text-stone-100 focus:outline-none"
                />
              )}
              <button
                type="button"
                onClick={() => {
                  setRenameDraft(activeCharacter.name);
                  setRenamingChar(true);
                }}
                title="Rename character loadout"
                className="p-0.5 text-stone-400 hover:text-amber-300 shrink-0"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingChar((v) => !v);
                  setNewCharName('');
                }}
                title="Create new character loadout"
                className="p-0.5 text-stone-400 hover:text-emerald-300 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {characters.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteCharacter(activeCharacter.id)}
                  title="Delete character loadout"
                  className="p-0.5 text-stone-500 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Class -> optional ascendancy -> level */}
            <div className="flex min-w-0 items-center gap-1.5">
              <Dropdown
                label="Character Class (optional)"
                title="Character Class (optional)"
                value={activeCharacter.poeClass}
                items={CLASS_ITEMS}
                onChoose={(v) => onSelectClass(v as PoE2Class)}
                className={`${headerSelect} min-w-0 max-w-[150px]`}
              />

              {availableAscendancies.length > 0 && (
                <Dropdown
                  label="Ascendancy (optional)"
                  title="Ascendancy (optional)"
                  value={activeCharacter.ascendancy}
                  items={[
                    { value: '', label: 'No Ascendancy' },
                    ...availableAscendancies.map((a) => ({ value: a, label: a })),
                  ]}
                  onChoose={onSelectAscendancy}
                  className={`${headerSelect} min-w-0 max-w-[160px]`}
                />
              )}

              <label
                title="Your character level for item benchmarks"
                className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-xs shrink-0"
              >
                <span className="text-stone-400">Lv.</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={priorities.characterLevel}
                  onChange={(e) =>
                    onUpdatePriorities({
                      ...priorities,
                      characterLevel: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-10 bg-transparent text-center font-semibold text-amber-300 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Build: the playstyle that scores items, then how this character plays it */}
          <div
            role="group"
            aria-label="Build"
            className={`${headerGroup} grow-[999]`}
          >
            <span className={groupCaption}>Build</span>
            <div className="flex min-w-0 max-w-full items-center gap-1">
              <Dropdown
                label="Playstyle Scoring Profile"
                title="Playstyle Scoring Profile"
                value={profile.id}
                items={profileItems}
                onChoose={onSelectProfile}
                className={`${headerSelect} min-w-0 max-w-[210px] sm:max-w-[250px] text-stone-100`}
              />

              <button
                type="button"
                onClick={onOpenProfileEditor}
                title="Open Profile Editor (customize & export)"
                className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 hover:bg-stone-800 hover:border-stone-700 px-2 py-1.5 text-[11px] text-stone-300 hover:text-amber-300 transition shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Editor</span>
              </button>
              <button
                type="button"
                onClick={onOpenProfileImport}
                title="Import shared profile string"
                className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 hover:bg-stone-800 hover:border-stone-700 px-2 py-1.5 text-[11px] text-stone-300 hover:text-sky-300 transition shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Import</span>
              </button>
              <VendorSearchButton search={vendorSearch} />
            </div>

            <BuildSetupControls
              layout="row"
              profile={profile}
              setup={activeCharacter.buildSetup}
              equipped={equippedBySlot}
              onChange={onUpdateBuildSetup}
            />
          </div>
        </div>
      </header>

      {/* Inline New Character Creator Bar */}
      {creatingChar && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateCharacter(newCharName, newCharClass, 1);
            setCreatingChar(false);
          }}
          className="shrink-0 flex flex-wrap items-center gap-2 border-b border-stone-800 bg-stone-900/95 px-4 py-2 text-xs"
        >
          <span className="text-stone-300 font-medium">New Character Loadout:</span>
          <input
            type="text"
            autoFocus
            value={newCharName}
            onChange={(e) => setNewCharName(e.target.value)}
            placeholder="e.g. Frost Monk or Act 2 Witch"
            className="rounded border border-stone-700 bg-stone-950 px-2.5 py-1 text-xs text-stone-100 focus:border-amber-500/60 focus:outline-none w-52"
          />
          <Dropdown
            label="Class"
            value={newCharClass}
            items={CLASS_ITEMS}
            onChoose={(v) => setNewCharClass(v as PoE2Class)}
            className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs text-stone-200"
          />
          <button
            type="submit"
            className="rounded bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/40 px-3 py-1 text-xs font-semibold text-emerald-100"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setCreatingChar(false)}
            className="rounded border border-stone-700 bg-stone-800 px-2.5 py-1 text-xs text-stone-300"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Leveling Priority Strip */}
      <div className="shrink-0 flex flex-wrap items-center gap-2 border-b border-stone-800/80 bg-stone-950 px-3 py-1.5 text-[11px]">
        <span className="inline-flex items-center gap-1 text-stone-400 font-medium">
          <ShieldAlert className="w-3.5 h-3.5 text-amber-400/80" />
          Need right now:
        </span>
        {(
          [
            ['needFireRes', 'Fire Res', 'text-orange-300 border-orange-500/50 bg-orange-500/15'],
            ['needColdRes', 'Cold Res', 'text-sky-300 border-sky-500/50 bg-sky-500/15'],
            ['needLightningRes', 'Light Res', 'text-yellow-300 border-yellow-500/50 bg-yellow-500/15'],
            ['needChaosRes', 'Chaos Res', 'text-purple-300 border-purple-500/50 bg-purple-500/15'],
            [
              'prioritizeSurvivability',
              'Extra Life/Def',
              'text-emerald-300 border-emerald-500/50 bg-emerald-500/15',
            ],
          ] as const
        ).map(([key, label, activeCls]) => {
          const active = Boolean(priorities[key]);
          return (
            <button
              key={key}
              type="button"
              onClick={() => togglePriority(key)}
              className={`rounded-full border px-2 py-0.5 transition ${
                active
                  ? activeCls
                  : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700'
              }`}
            >
              {label}
            </button>
          );
        })}
        {/* What the playstyle values, then the build focus picks. Wraps onto its own line when narrow;
            the values text shortens, the picks stay. */}
        <div className="ml-auto flex min-w-0 max-w-full lg:max-w-[50%] items-center gap-1.5">
          <span
            className="min-w-0 truncate text-[10px] text-stone-500"
            title={`${profile.name} values: ${playstyleValues}

${profile.description}`}
          >
            <span className="text-stone-400">{profile.name} values:</span> {playstyleValues}
          </span>
          {Array.from({ length: MAX_BUILD_FOCUS }, (_, slot) => {
            const pick = priorities.buildFocus[slot];
            const others = priorities.buildFocus.filter((_, i) => i !== slot);
            // A stat picked in another slot isn't offered again. One that would change no score
            // (already a main stat, or lifted by the other pick) is listed apart and can't be picked,
            // except this slot's own pick, which stays so it can be cleared.
            const offered = FOCUS_STATS.filter((k) => !others.includes(k));
            const idle = offered.filter((k) => k !== pick && focusAddsNothing(preFocusWeights, others, k));
            const option = (k: FocusKey, disabled = false): DropdownOption => ({
              value: k,
              label: statLabel(k),
              disabled,
              hint: k === pick && focusAddsNothing(preFocusWeights, others, k) ? 'already main' : undefined,
            });
            return (
              <Dropdown
                key={slot}
                label={`Build focus ${slot + 1}`}
                title={
                  pick
                    ? `Your build likes ${statLabel(pick)}: it scores like a main stat. Pick None to clear.`
                    : 'Add a stat your build likes: it scores like a main stat.'
                }
                value={pick ?? ''}
                placeholder="+"
                chevron={false}
                items={[
                  { value: 'none', label: 'None' },
                  ...offered.filter((k) => !idle.includes(k)).map((k) => option(k)),
                  ...(idle.length > 0 ? [{ heading: 'Already a main stat' }, ...idle.map((k) => option(k, true))] : []),
                ]}
                onChoose={(v) => setBuildFocus(slot, v)}
                className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-center text-[11px] transition ${
                  pick
                    ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
                    : 'border-dashed border-stone-700 bg-stone-900 text-stone-500 hover:border-stone-500 hover:text-stone-300'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* Main Workspace: single smooth scroll on <lg with collapsible sections; 3 independent columns on lg+ */}
      <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden flex flex-col lg:grid lg:grid-cols-12">
        {/* Column 1: Equipped Gear + Manual Paste */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-stone-800 lg:overflow-y-auto p-3 space-y-3 bg-stone-950 shrink-0">
          {/* Section Header (collapsible on narrow / vertical layout) */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setEquippedCollapsed((v) => !v)}
              className="flex items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-stone-300 lg:pointer-events-none"
            >
              <span className="lg:hidden">
                {equippedCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                )}
              </span>
              <span>Equipped Gear</span>
              <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-normal text-stone-400 normal-case">
                {equippedCount}/12
              </span>
            </button>
            <button
              type="button"
              onClick={scanMode ? onStopScan : onStartScan}
              aria-pressed={scanMode}
              title={scanMode ? 'Click to exit Quick Gear Scan' : 'Quick Gear Scan — Ctrl+C worn items'}
              className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider transition ${
                scanMode
                  ? 'border-emerald-400 bg-emerald-500/30 text-emerald-100 ring-1 ring-emerald-400/50'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              <Radio className={`h-2.5 w-2.5 shrink-0 ${scanMode ? 'animate-pulse' : ''}`} />
              {scanMode ? 'Finish Scan' : 'Scan Gear'}
            </button>
          </div>

          <div className={`${equippedCollapsed ? 'hidden lg:block' : 'block'} space-y-4`}>
            {scanMode && (
              <GearScanBanner
                equipped={equippedBySlot}
                ascendancy={activeCharacter.ascendancy}
                scannedSession={scannedSession}
                scanWeaponSet={scanWeaponSet}
                targetSlot={scanTargetSlot}
                onChangeWeaponSet={onChangeScanWeaponSet}
                onSelectTargetSlot={onSelectScanTargetSlot}
                onStopScan={onStopScan}
              />
            )}

            <div className="space-y-2">
              {renderSlotGroup('Weapon Set I', 'set1', renderWeaponSetAction(1))}
              {renderSlotGroup('Weapon Set II', 'set2', renderWeaponSetAction(2))}
              {renderSlotGroup('Armour', 'armour')}
              {renderSlotGroup('Jewellery', 'jewellery')}
            </div>

            {/* Collapsible Manual Paste Box */}
            <div className="border-t border-stone-800/80 pt-2 space-y-1.5">
              <button
                type="button"
                onClick={() => setPasteCollapsed((v) => !v)}
                className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-stone-400 hover:text-stone-200"
              >
                {pasteCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                Manual Item Paste
              </button>
              {!pasteCollapsed && (
                <>
                  <textarea
                    rows={4}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Paste PoE 2 Ctrl+C or Ctrl+Alt+C item text here..."
                    className="w-full rounded-md border border-stone-800 bg-stone-900 p-2 text-[11px] font-mono text-stone-200 placeholder:text-stone-600 focus:border-amber-500/50 focus:outline-none"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      onClick={() => {
                        onParseRawText(pasteText, false);
                        setPasteText('');
                      }}
                      className="flex-1 rounded bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 border border-amber-500/40 py-1 text-xs font-semibold text-amber-200"
                    >
                      Evaluate
                    </button>
                    <button
                      type="button"
                      disabled={!pasteText.trim()}
                      onClick={() => {
                        onParseRawText(pasteText, true);
                        setPasteText('');
                      }}
                      className="rounded bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 border border-emerald-500/35 px-2.5 py-1 text-xs font-medium text-emerald-200"
                    >
                      Pin
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </aside>

        {/* Column 2: Main Evaluation + A/B Comparison */}
        <main className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-stone-800 lg:overflow-y-auto p-4 space-y-3 bg-stone-950/70 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setEvalCollapsed((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-stone-300 font-semibold lg:pointer-events-none"
            >
              <span className="lg:hidden">
                {evalCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                )}
              </span>
              <span>Candidate Evaluation</span>
              {evalCollapsed && evaluation && (
                <span className="lg:hidden rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 normal-case">
                  {evaluation.item.name} · {evaluation.grade} ({evaluation.score})
                </span>
              )}
            </button>

            {evaluation && !evalCollapsed && (
              <div className="flex flex-wrap items-center gap-1">
                {evaluation.item.slot === 'weapon' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('weapon1')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-200"
                    >
                      <Pin className="w-3 h-3" />
                      Pin Wep I
                    </button>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('weapon2')}
                      className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2 py-1 text-[11px] font-medium text-stone-200"
                    >
                      Pin Wep II
                    </button>
                    {!evaluation.item.isTwoHanded && (
                      <button
                        type="button"
                        onClick={() =>
                          onPinEquipped(
                            activeCharacter.activeWeaponSet === 1 ? 'offhand1' : 'offhand2'
                          )
                        }
                        className="rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2 py-1 text-[11px] font-medium text-stone-200"
                      >
                        Pin Off {activeCharacter.activeWeaponSet === 1 ? 'I' : 'II'}
                      </button>
                    )}
                  </>
                ) : evaluation.item.slot === 'offhand' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('offhand1')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-200"
                    >
                      <Pin className="w-3 h-3" />
                      Pin Off I
                    </button>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('offhand2')}
                      className="rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2 py-1 text-[11px] font-medium text-stone-200"
                    >
                      Pin Off II
                    </button>
                  </>
                ) : evaluation.item.slot === 'ring' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('ring1')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-200"
                    >
                      <Pin className="w-3 h-3" />
                      Pin Ring 1
                    </button>
                    <button
                      type="button"
                      onClick={() => onPinEquipped('ring2')}
                      className="rounded border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2 py-1 text-[11px] font-medium text-stone-200"
                    >
                      Pin Ring 2
                    </button>
                  </>
                ) : evaluation.assessment ||
                  evaluation.item.slot === 'jewel' ||
                  evaluation.item.slot === 'flask' ||
                  evaluation.item.slot === 'charm' ||
                  evaluation.item.slot === 'other' ? (
                  <span className="rounded bg-stone-900 border border-stone-800 px-2 py-1 text-[10px] text-stone-400">
                    Standalone Eval
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onPinEquipped()}
                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-200"
                  >
                    <Pin className="w-3 h-3" />
                    Pin Equipped ({getSlotShortLabel(evaluation.item.slot as EquippedSlotKey)})
                  </button>
                )}
                {!craftMode && !evaluation.item.corrupted && (
                  <button
                    type="button"
                    onClick={onCraftCurrentItem}
                    title="Start Crafting Mode with this item"
                    className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 px-2 py-1 text-[11px] font-medium text-violet-200 transition"
                  >
                    <Hammer className="w-3 h-3" />
                    Craft
                  </button>
                )}
              </div>
            )}
          </div>

          <div className={`${evalCollapsed ? 'hidden lg:block' : 'block'} space-y-3`}>
            {craftMode && (
              <CraftingPanel
                steps={craftSteps}
                plan={craftPlan}
                comparison={comparison}
                currentEvaluation={evaluation}
                onUseCurrentItem={evaluation ? onCraftCurrentItem : undefined}
                onResetCraft={onResetCraft}
                onStopCraft={onStopCraft}
                onPinCraftedItem={() => onPinEquipped()}
              />
            )}

            {evaluation ? (
              <>
                {comparison && comparedSlotKey && (
                  <ComparePanel
                    comparison={comparison}
                    comparedSlotKey={comparedSlotKey}
                    availableSlotKeys={availableCompareSlots}
                    onSelectCompareSlot={onSelectCompareSlot}
                  />
                )}
                <EvalCard evaluation={evaluation} />
              </>
            ) : !craftMode ? (
              <div className="py-10 flex flex-col items-center justify-center text-center px-4 space-y-3">
                <Sparkles className="w-10 h-10 text-amber-400/70" />
                <h2 className="text-base font-semibold text-stone-200">
                  Copy any PoE 2 item to inspect it
                </h2>
                <p className="text-xs text-stone-400 max-w-sm leading-relaxed">
                  Click <span className="text-emerald-300 font-semibold">Scan Gear</span>, open your
                  inventory, and press{' '}
                  <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-amber-300">
                    Ctrl+C
                  </kbd>{' '}
                  on each item you wear, then click{' '}
                  <span className="text-emerald-300 font-semibold">Done</span> to exit scan mode.
                  Once finished, press{' '}
                  <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-amber-300">
                    Ctrl+C
                  </kbd>{' '}
                  on any dropped or vendor item for instant scoring and comparisons.
                </p>
              </div>
            ) : null}
          </div>
        </main>

        {/* Column 3: Recent Inspected History */}
        <section className="lg:col-span-3 lg:overflow-y-auto p-4 space-y-3 bg-stone-950 shrink-0">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setHistoryCollapsed((v) => !v)}
              className="flex items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-wider text-stone-300 lg:pointer-events-none"
            >
              <span className="lg:hidden">
                {historyCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 text-stone-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-stone-400" />
                )}
              </span>
              <History className="w-3.5 h-3.5 text-stone-400" />
              <span>Recent Items</span>
              {history.length > 0 && (
                <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] font-normal text-stone-400 normal-case">
                  {history.length}
                </span>
              )}
            </button>
          </div>

          <div className={`${historyCollapsed ? 'hidden lg:block' : 'block'} space-y-2`}>
            {history.length === 0 ? (
              <div className="text-xs text-stone-500 italic">No items inspected yet.</div>
            ) : (
              <div className="space-y-1.5">
                {history.map((h) => (
                  <button
                    key={h.item.id}
                    type="button"
                    onClick={() => onSelectHistoryItem(h.item.rawText)}
                    className="w-full flex items-center justify-between gap-2 rounded-md border border-stone-800 bg-stone-900/60 hover:border-stone-700 px-2.5 py-2 text-left transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-medium text-stone-200 truncate">
                          {h.item.name}
                        </span>
                        {h.keepForOthers && (
                          <span className="shrink-0 rounded bg-cyan-500/20 border border-cyan-400/40 px-1 py-0 text-[9px] font-semibold text-cyan-200">
                            {h.keepForOthers.kind === 'alt_upgrade' ? 'Alt' : 'Trade/Alt'}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-stone-400 truncate">{h.summary}</div>
                    </div>
                    <span className="shrink-0 rounded bg-stone-800 px-2 py-0.5 text-xs font-bold text-amber-300">
                      {h.grade} · {h.score}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
