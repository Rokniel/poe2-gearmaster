import React, { useState } from 'react';
import {
  ClipboardPaste,
  Download,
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
import { BuildProfile, CharacterLoadout, LevelingPriorities, PoE2Class } from '../types/profile';
import { AppSettings, CoachResponse, GameContext } from '../types/settings';
import { getAscendanciesForClass, POE2_CLASSES } from '../engine/classes';
import { ALL_EQUIPPED_SLOTS, getSlotShortLabel } from '../engine/slots';
import { EvalCard } from './EvalCard';
import { ComparePanel } from './ComparePanel';
import { CoachPanel } from './CoachPanel';
import { GearScanBanner } from './GearScanBanner';

interface CompanionViewProps {
  settings: AppSettings;
  characters: CharacterLoadout[];
  activeCharacter: CharacterLoadout;
  profile: BuildProfile;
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
  history: ItemEvaluation[];
  coachLoading: boolean;
  coachResponse: CoachResponse | null;
  onSelectCharacter: (charId: string) => void;
  onCreateCharacter: (name: string, poeClass: PoE2Class, level: number) => void;
  onRenameCharacter: (name: string) => void;
  onDeleteCharacter: (charId: string) => void;
  onSelectClass: (poeClass: PoE2Class) => void;
  onSelectAscendancy: (ascendancy: string) => void;
  onSelectProfile: (profileId: string) => void;
  onUpdatePriorities: (next: LevelingPriorities) => void;
  onChangeActiveWeaponSet: (set: WeaponSet) => void;
  onSelectCompareSlot: (slot: EquippedSlotKey) => void;
  onStartScan: () => void;
  onStopScan: () => void;
  onChangeScanWeaponSet: (set: WeaponSet) => void;
  onSelectScanTargetSlot: (slot: EquippedSlotKey | null) => void;
  onParseRawText: (raw: string, asEquipped?: boolean, forcedSlot?: EquippedSlotKey | null) => void;
  onInspectClipboard: () => void;
  onPinEquipped: (forcedSlot?: EquippedSlotKey | null) => void;
  onClearSlot: (slot: EquippedSlotKey) => void;
  onSelectHistoryItem: (rawText: string) => void;
  onAskCoach: (q?: string) => void;
  onOpenProfileEditor: () => void;
  onOpenProfileImport: () => void;
  onSwitchToOverlay: () => void;
  onOpenSettings: () => void;
}

export const CompanionView: React.FC<CompanionViewProps> = ({
  settings,
  characters,
  activeCharacter,
  profile,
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
  history,
  coachLoading,
  coachResponse,
  onSelectCharacter,
  onCreateCharacter,
  onRenameCharacter,
  onDeleteCharacter,
  onSelectClass,
  onSelectAscendancy,
  onSelectProfile,
  onUpdatePriorities,
  onChangeActiveWeaponSet,
  onSelectCompareSlot,
  onStartScan,
  onStopScan,
  onChangeScanWeaponSet,
  onSelectScanTargetSlot,
  onParseRawText,
  onInspectClipboard,
  onPinEquipped,
  onClearSlot,
  onSelectHistoryItem,
  onAskCoach,
  onOpenProfileEditor,
  onOpenProfileImport,
  onSwitchToOverlay,
  onOpenSettings,
}) => {
  const [pasteText, setPasteText] = useState('');
  const [creatingChar, setCreatingChar] = useState(false);
  const [newCharName, setNewCharName] = useState('');
  const [newCharClass, setNewCharClass] = useState<PoE2Class>('Any');
  const [renamingChar, setRenamingChar] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  const availableAscendancies = getAscendanciesForClass(activeCharacter.poeClass);

  const togglePriority = (key: keyof LevelingPriorities) => {
    const val = priorities[key];
    if (typeof val === 'boolean') {
      onUpdatePriorities({ ...priorities, [key]: !val });
    }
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
          const blockedBy2H =
            (key === 'offhand1' && equippedBySlot.weapon1?.isTwoHanded) ||
            (key === 'offhand2' && equippedBySlot.weapon2?.isTwoHanded);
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
              <div className="min-w-0">
                <div className="text-[10px] text-stone-500">{shortLabel}</div>
                {eq ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onParseRawText(eq.rawText);
                    }}
                    className="truncate block text-left text-amber-200 hover:underline max-w-[165px]"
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
                  className="p-1 text-stone-500 hover:text-rose-400"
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
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 bg-stone-900/90 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-amber-400">PoE2 GearMaster</span>
              <span className="rounded bg-sky-500/15 border border-sky-400/30 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                Companion Mode
              </span>
              {(gameContext.actLabel || gameContext.currentZone) && (
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  <MapPin className="w-3 h-3" />
                  {[
                    gameContext.actLabel,
                    gameContext.currentZone,
                    gameContext.areaLevel ? `Area Lv.${gameContext.areaLevel}` : null,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-400">
              {settings.autoWatchClipboard
                ? 'Auto-watching Ctrl+C clipboard from Path of Exile 2'
                : 'Press Alt+D after Ctrl+C in-game to evaluate'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Character Loadout Switcher */}
          <div className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-xs">
            <User className="w-3.5 h-3.5 text-amber-400" />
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
              <select
                value={activeCharacter.id}
                onChange={(e) => onSelectCharacter(e.target.value)}
                className="bg-transparent text-xs font-semibold text-stone-100 focus:outline-none"
              >
                {characters.map((c) => (
                  <option key={c.id} value={c.id} className="bg-stone-900">
                    {c.name} (Lv.{c.priorities.characterLevel})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => {
                setRenameDraft(activeCharacter.name);
                setRenamingChar(true);
              }}
              title="Rename character loadout"
              className="p-0.5 text-stone-400 hover:text-amber-300"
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
              className="p-0.5 text-stone-400 hover:text-emerald-300"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            {characters.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteCharacter(activeCharacter.id)}
                title="Delete character loadout"
                className="p-0.5 text-stone-500 hover:text-rose-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Decoupled: Class -> Optional Ascendancy -> Playstyle + subtle Editor & Import */}
          <select
            value={activeCharacter.poeClass}
            onChange={(e) => onSelectClass(e.target.value as PoE2Class)}
            title="Character Class (optional)"
            className="rounded-md border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs font-medium text-stone-200 focus:border-amber-500/60 focus:outline-none"
          >
            {POE2_CLASSES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          {availableAscendancies.length > 0 && (
            <select
              value={activeCharacter.ascendancy}
              onChange={(e) => onSelectAscendancy(e.target.value)}
              title="Ascendancy (optional)"
              className="rounded-md border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs font-medium text-stone-200 focus:border-amber-500/60 focus:outline-none"
            >
              <option value="">No Ascendancy</option>
              {availableAscendancies.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex items-center gap-1">
            <select
              value={profile.id}
              onChange={(e) => onSelectProfile(e.target.value)}
              title="Playstyle Scoring Profile"
              className="rounded-md border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs font-medium text-stone-100 focus:border-amber-500/60 focus:outline-none"
            >
              {customProfiles.length > 0 && (
                <optgroup label="Custom Profiles">
                  {customProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      ★ {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Built-in Playstyles">
                {builtinProfiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            </select>

            <button
              type="button"
              onClick={onOpenProfileEditor}
              title="Open Profile Editor (customize & export)"
              className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 hover:bg-stone-800 hover:border-stone-700 px-2 py-1.5 text-[11px] text-stone-300 hover:text-amber-300 transition"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Editor</span>
            </button>
            <button
              type="button"
              onClick={onOpenProfileImport}
              title="Import shared profile string"
              className="inline-flex items-center gap-1 rounded-md border border-stone-800 bg-stone-900 hover:bg-stone-800 hover:border-stone-700 px-2 py-1.5 text-[11px] text-stone-300 hover:text-sky-300 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Import</span>
            </button>
          </div>

          {/* Character Level */}
          <label className="inline-flex items-center gap-1.5 rounded-md border border-stone-700 bg-stone-950 px-2.5 py-1 text-xs">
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
              className="w-11 bg-transparent text-center font-semibold text-amber-300 focus:outline-none"
            />
          </label>

          {/* Active Weapon Set Toggle */}
          <div className="inline-flex items-center rounded-md border border-stone-700 bg-stone-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onChangeActiveWeaponSet(1)}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                activeCharacter.activeWeaponSet === 1
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Set I
            </button>
            <button
              type="button"
              onClick={() => onChangeActiveWeaponSet(2)}
              className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                activeCharacter.activeWeaponSet === 2
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              Set II
            </button>
          </div>

          <button
            type="button"
            onClick={scanMode ? onStopScan : onStartScan}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition ${
              scanMode
                ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                : 'border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {scanMode ? 'Stop Scan' : 'Scan Gear'}
          </button>

          <button
            type="button"
            onClick={onInspectClipboard}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Check
          </button>

          <button
            type="button"
            onClick={onSwitchToOverlay}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-700 bg-stone-800 hover:bg-stone-700 px-2.5 py-1.5 text-xs font-medium text-stone-200 transition"
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            Overlay HUD
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-md border border-stone-700 bg-stone-800 hover:bg-stone-700 p-1.5 text-stone-300 transition"
            title="Settings"
          >
            <Settings2 className="w-4 h-4" />
          </button>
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
          className="flex flex-wrap items-center gap-2 border-b border-stone-800 bg-stone-900/95 px-4 py-2 text-xs"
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
          <select
            value={newCharClass}
            onChange={(e) => setNewCharClass(e.target.value as PoE2Class)}
            className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-xs text-stone-200"
          >
            {POE2_CLASSES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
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
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-800/80 bg-stone-950 px-4 py-1.5 text-[11px]">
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
            ['prioritizeSurvivability', 'Extra Life/Def', 'text-emerald-300 border-emerald-500/50 bg-emerald-500/15'],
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
        <span className="ml-auto text-[10px] text-stone-500 hidden md:inline">
          {profile.description}
        </span>
      </div>

      {/* 3-Column Companion Workspace */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Equipped Gear + Manual Paste / Samples */}
        <aside className="lg:col-span-3 border-r border-stone-800 overflow-y-auto p-3 space-y-4 bg-stone-950">
          {scanMode && (
            <GearScanBanner
              equipped={equippedBySlot}
              scannedSession={scannedSession}
              scanWeaponSet={scanWeaponSet}
              targetSlot={scanTargetSlot}
              onChangeWeaponSet={onChangeScanWeaponSet}
              onSelectTargetSlot={onSelectScanTargetSlot}
              onStopScan={onStopScan}
            />
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Equipped Gear (Item A)
              </h3>
              <button
                type="button"
                onClick={scanMode ? onStopScan : onStartScan}
                className="text-[10px] font-semibold text-emerald-400 hover:underline"
              >
                {scanMode ? 'Finish Scan' : 'Quick Scan'}
              </button>
            </div>

            {renderSlotGroup(
              'Weapon Set I',
              'set1',
              activeCharacter.activeWeaponSet === 1 ? (
                <span className="text-[9px] text-amber-300 font-semibold">ACTIVE</span>
              ) : null
            )}
            {renderSlotGroup(
              'Weapon Set II',
              'set2',
              activeCharacter.activeWeaponSet === 2 ? (
                <span className="text-[9px] text-amber-300 font-semibold">ACTIVE</span>
              ) : null
            )}
            {renderSlotGroup('Armour', 'armour')}
            {renderSlotGroup('Jewellery', 'jewellery')}
          </div>

          {/* Manual Paste Box */}
          <div className="space-y-1.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Manual Item Paste
            </h3>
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
          </div>
        </aside>

        {/* Center: Main Evaluation + A/B Comparison */}
        <main className="lg:col-span-5 border-r border-stone-800 overflow-y-auto p-4 space-y-3 bg-stone-950/70">
          {evaluation ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                  Candidate Evaluation (Item B)
                </span>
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
                            onPinEquipped(activeCharacter.activeWeaponSet === 1 ? 'offhand1' : 'offhand2')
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
                </div>
              </div>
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
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-3">
              <Sparkles className="w-10 h-10 text-amber-400/70" />
              <h2 className="text-base font-semibold text-stone-200">
                Copy any PoE 2 item to inspect it
              </h2>
              <p className="text-xs text-stone-400 max-w-sm leading-relaxed">
                Click <span className="text-emerald-300 font-semibold">Scan Gear</span> to sweep
                your currently worn items (including Weapon Set I &amp; II and both Rings), then{' '}
                <kbd className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-amber-300">
                  Ctrl+C
                </kbd>{' '}
                any ground drop to see instant upgrade deltas.
              </p>
            </div>
          )}
        </main>

        {/* Right: AI Coach + History */}
        <section className="lg:col-span-4 overflow-y-auto p-4 space-y-4 bg-stone-950">
          <CoachPanel
            provider={settings.ai.provider}
            loading={coachLoading}
            response={coachResponse}
            hasItem={Boolean(evaluation)}
            onAskCoach={onAskCoach}
            onOpenSettings={onOpenSettings}
          />

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              <History className="w-3.5 h-3.5" />
              Recent Inspected Items
            </div>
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
                      <div className="text-xs font-medium text-stone-200 truncate">
                        {h.item.name}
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
