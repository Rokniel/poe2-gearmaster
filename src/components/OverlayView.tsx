import React, { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Download,
  GripHorizontal,
  Hammer,
  MapPin,
  Monitor,
  Pin,
  Radio,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ComparisonResult, EquippedSlotKey, ItemEvaluation, WeaponSet } from '../types/item';
import { BuildProfile, BuildSetup, CharacterLoadout, LevelingPriorities } from '../types/profile';
import { AppSettings, GameContext, HotkeyMap } from '../types/settings';
import { formatClassIdentity } from '../engine/classes';
import { CraftPlan, CraftStepSnapshot } from '../engine/crafting';
import { EvalCard } from './EvalCard';
import { ComparePanel } from './ComparePanel';
import { GearScanBanner } from './GearScanBanner';
import { CraftingPanel } from './CraftingPanel';
import { BuildSetupControls, isBuildSetupChanged } from './BuildSetupControls';
import { Dropdown, DropdownItem } from './Dropdown';
import { useDismiss } from '../lib/useDismiss';
import { VendorSearch } from '../engine/vendorSearch';
import { VendorSearchButton } from './VendorSearchButton';

interface OverlayViewProps {
  settings: AppSettings;
  hotkeys: HotkeyMap;
  characters: CharacterLoadout[];
  activeCharacter: CharacterLoadout;
  /** The playstyle as saved, before the character's build setup. */
  profile: BuildProfile;
  builtinProfiles: BuildProfile[];
  customProfiles: BuildProfile[];
  priorities: LevelingPriorities;
  /** A vendor search for the build's main stats. */
  vendorSearch: VendorSearch;
  gameContext: GameContext;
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
  onSelectCharacter: (charId: string) => void;
  onSelectProfile: (profileId: string) => void;
  onUpdateBuildSetup: (setup: BuildSetup) => void;
  onUpdateLevel: (level: number) => void;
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
  onInspectClipboard: () => void;
  onPinEquipped: () => void;
  onClearEquippedSlot: (slot: EquippedSlotKey) => void;
  onOpenProfileEditor: () => void;
  onOpenProfileImport: () => void;
  onSwitchToCompanion: () => void;
  onOpenSettings: () => void;
  onHideOverlay: () => void;
}

export const OverlayView: React.FC<OverlayViewProps> = ({
  settings,
  hotkeys,
  characters,
  activeCharacter,
  profile,
  builtinProfiles,
  customProfiles,
  priorities,
  vendorSearch,
  gameContext,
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
  onSelectCharacter,
  onSelectProfile,
  onUpdateBuildSetup,
  onUpdateLevel,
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
  onInspectClipboard,
  onPinEquipped,
  onClearEquippedSlot,
  onOpenProfileEditor,
  onOpenProfileImport,
  onSwitchToCompanion,
  onOpenSettings,
  onHideOverlay,
}) => {
  const [buildOpen, setBuildOpen] = useState(false);
  const buildRef = useRef<HTMLDivElement>(null);
  const buildButtonRef = useRef<HTMLButtonElement>(null);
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
  useDismiss(buildRef, buildOpen, (reason) => {
    setBuildOpen(false);
    // Escape leaves keyboard focus where it started; an outside click keeps the clicked target's.
    if (reason === 'escape') buildButtonRef.current?.focus();
  });
  useEffect(() => {
    if (buildOpen) buildRef.current?.querySelector<HTMLElement>('[role="dialog"] [aria-haspopup="listbox"]')?.focus();
  }, [buildOpen]);
  const buildChanged = isBuildSetupChanged(activeCharacter.buildSetup);

  const locationParts = [
    gameContext.actLabel,
    gameContext.currentZone,
    gameContext.areaLevel ? `Area ${gameContext.areaLevel}` : null,
  ].filter(Boolean);
  const classIdentity = formatClassIdentity(
    activeCharacter.poeClass,
    activeCharacter.ascendancy
  );

  return (
    <div
      style={{ opacity: settings.overlayOpacity }}
      className="h-full w-full flex flex-col rounded-xl border border-amber-500/35 bg-stone-950/92 shadow-[0_12px_40px_rgba(0,0,0,0.75)] overflow-hidden backdrop-blur-md transition-opacity duration-75"
    >
      {/* Slim Draggable HUD Header: "deep" drags from anywhere in it except its buttons and selects */}
      <div
        data-tauri-drag-region="deep"
        className="flex items-center justify-between gap-2 border-b border-stone-800/90 bg-stone-950/75 px-3 py-2 cursor-move select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-stone-500 shrink-0" />
          <span className="text-xs font-bold tracking-wide text-amber-400 truncate">
            PoE2 GearMaster
          </span>
          {characters.length > 1 && (
            <Dropdown
              label="Character loadout"
              value={activeCharacter.id}
              items={characters.map((c) => ({ value: c.id, label: c.name }))}
              onChoose={onSelectCharacter}
              className="ml-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-0.5 text-[10px] font-medium text-stone-200 focus:outline-none"
            />
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={scanMode ? onStopScan : onStartScan}
            aria-pressed={scanMode}
            title={
              scanMode
                ? 'Click to exit Quick Gear Scan'
                : 'Quick Gear Scan — Ctrl+C worn items to save equipped gear'
            }
            className={`inline-flex items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition w-[54px] ${
              scanMode
                ? 'border-emerald-400 bg-emerald-500/30 text-emerald-100 ring-1 ring-emerald-400/50'
                : 'border-stone-700 bg-stone-800/80 text-emerald-300 hover:bg-stone-700'
            }`}
          >
            <Radio className={`w-3 h-3 shrink-0 ${scanMode ? 'animate-pulse' : ''}`} />
            <span>Scan</span>
          </button>
          <button
            type="button"
            onClick={craftMode ? onStopCraft : onStartCraft}
            aria-pressed={craftMode}
            title={
              craftMode
                ? 'Click to exit Crafting Mode'
                : 'Crafting Mode — step-by-step orb & rune guidance as you craft'
            }
            className={`inline-flex items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition w-[54px] ${
              craftMode
                ? 'border-violet-400 bg-violet-500/30 text-violet-100 ring-1 ring-violet-400/50'
                : 'border-stone-700 bg-stone-800/80 text-violet-300 hover:bg-stone-700'
            }`}
          >
            <Hammer className="w-3 h-3 shrink-0" />
            <span>Craft</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToCompanion}
            title={`Switch to Dual-Monitor Companion Mode (${hotkeys.toggleMode})`}
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-sky-300 transition"
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-amber-300 transition"
          >
            <Settings2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onHideOverlay}
            title="Hide Overlay (Esc)"
            className="rounded p-1 text-stone-400 hover:bg-rose-900/50 hover:text-rose-200 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Compact Playstyle + Level + Weapon Set Strip */}
      <div className="relative border-b border-stone-800/70 bg-stone-900/40 px-3 py-1.5 space-y-1">
        <div className="flex items-center justify-between gap-1">
          <Dropdown
            label="Playstyle Profile"
            title="Playstyle Profile"
            value={profile.id}
            items={profileItems}
            onChoose={onSelectProfile}
            className="flex-1 min-w-0 rounded border border-stone-800 bg-stone-950/90 px-2 py-1 text-[11px] font-medium text-stone-200 focus:border-amber-500/50 focus:outline-none"
          />
          <button
            type="button"
            onClick={onOpenProfileEditor}
            title="Edit or Export Playstyle Profiles"
            className="rounded border border-stone-800 bg-stone-950/90 hover:border-stone-700 p-1 text-stone-400 hover:text-amber-300 shrink-0 transition"
          >
            <SlidersHorizontal className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onOpenProfileImport}
            title="Import Playstyle Profile String"
            className="rounded border border-stone-800 bg-stone-950/90 hover:border-stone-700 p-1 text-stone-400 hover:text-sky-300 shrink-0 transition"
          >
            <Download className="w-3 h-3" />
          </button>
          <VendorSearchButton search={vendorSearch} compact />
          {/* Build setup lives behind this button: it is set once, not while looting */}
          <div ref={buildRef} className="shrink-0">
            <button
              ref={buildButtonRef}
              type="button"
              onClick={() => setBuildOpen((v) => !v)}
              aria-expanded={buildOpen}
              aria-haspopup="dialog"
              title="Build setup: weapon, delivery and damage type for this character"
              className={`rounded border px-1.5 py-1 text-[11px] font-medium transition ${
                buildOpen || buildChanged
                  ? 'border-amber-400/40 bg-amber-400/10 text-amber-200'
                  : 'border-stone-800 bg-stone-950/90 text-stone-400 hover:border-stone-700 hover:text-stone-200'
              }`}
            >
              Build
            </button>
            {buildOpen && (
              <div
                role="dialog"
                aria-label="Build setup"
                className="absolute inset-x-3 top-full z-20 mt-1 rounded-lg border border-stone-700 bg-stone-900 p-2.5 shadow-xl shadow-black/70"
              >
                <BuildSetupControls
                  layout="stack"
                  profile={profile}
                  setup={activeCharacter.buildSetup}
                  equipped={activeCharacter.equipped}
                  onChange={onUpdateBuildSetup}
                />
              </div>
            )}
          </div>
          <label
            title="Your character level for item benchmarks"
            className="inline-flex items-center gap-0.5 rounded border border-stone-800 bg-stone-950/90 px-1.5 py-1 text-[11px] shrink-0"
          >
            <span className="text-stone-500">Lv</span>
            <input
              type="number"
              min={1}
              max={100}
              value={priorities.characterLevel}
              onChange={(e) =>
                onUpdateLevel(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
              }
              className="w-7 bg-transparent text-center font-semibold text-amber-300 focus:outline-none"
            />
          </label>
          <div
            title={`Active Weapon Set for comparisons & ${hotkeys.pinEquipped} pinning`}
            className="inline-flex rounded border border-stone-800 bg-stone-950/90 p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeActiveWeaponSet(1)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                activeCharacter.activeWeaponSet === 1
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-stone-500 hover:text-stone-300'
              }`}
            >
              I
            </button>
            <button
              type="button"
              onClick={() => onChangeActiveWeaponSet(2)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition ${
                activeCharacter.activeWeaponSet === 2
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-stone-500 hover:text-stone-300'
              }`}
            >
              II
            </button>
          </div>
          {/* Auto-watch already reads every copied item; the Inspect hotkey keeps working either way */}
          {!settings.autoWatchClipboard && (
            <button
              type="button"
              onClick={onInspectClipboard}
              title={`Read Clipboard (${hotkeys.inspectItem})`}
              className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800/80 hover:bg-stone-700 px-1.5 py-1 text-[11px] text-stone-200 shrink-0"
            >
              <ClipboardPaste className="w-3 h-3 text-amber-400" />
            </button>
          )}
        </div>

        {(locationParts.length > 0 || classIdentity) && (
          <div className="flex items-center justify-between gap-2 text-[10px] truncate">
            {locationParts.length > 0 ? (
              <div className="flex items-center gap-1 text-emerald-300/90 truncate">
                <MapPin className="w-3 h-3 shrink-0 text-emerald-400" />
                <span className="truncate">{locationParts.join(' • ')}</span>
              </div>
            ) : (
              <span />
            )}
            {classIdentity && (
              <span className="text-stone-400 shrink-0">{classIdentity}</span>
            )}
          </div>
        )}
      </div>

      {/* Main Scrollable HUD Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {scanMode && (
          <GearScanBanner
            equipped={activeCharacter.equipped}
            ascendancy={activeCharacter.ascendancy}
            scannedSession={scannedSession}
            scanWeaponSet={scanWeaponSet}
            targetSlot={scanTargetSlot}
            onChangeWeaponSet={onChangeScanWeaponSet}
            onSelectTargetSlot={onSelectScanTargetSlot}
            onStopScan={onStopScan}
          />
        )}

        {craftMode && (
          <CraftingPanel
            steps={craftSteps}
            plan={craftPlan}
            comparison={comparison}
            currentEvaluation={evaluation}
            onUseCurrentItem={evaluation ? onCraftCurrentItem : undefined}
            onResetCraft={onResetCraft}
            onStopCraft={onStopCraft}
            onPinCraftedItem={onPinEquipped}
            compact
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
                compact
              />
            )}
            <EvalCard evaluation={evaluation} compact />
          </>
        ) : !scanMode && !craftMode ? (
          <div className="flex flex-col items-center justify-center text-center py-8 px-3 space-y-3">
            <Sparkles className="w-8 h-8 text-amber-400/80" />
            <div>
              <div className="text-sm font-semibold text-stone-100">Ready for Loot</div>
              <p className="text-xs text-stone-400 mt-1 leading-relaxed">
                Click <span className="text-emerald-300 font-semibold">Scan Equipped Gear</span>,
                open your inventory, and press{' '}
                <kbd className="rounded bg-stone-800 px-1 py-0.5 font-mono text-amber-300">
                  Ctrl+C
                </kbd>{' '}
                on each item you wear, then click{' '}
                <span className="text-emerald-300 font-semibold">Done</span> to exit scan mode.
                Once finished, press{' '}
                <kbd className="rounded bg-stone-800 px-1 py-0.5 font-mono text-amber-300">
                  Ctrl+C
                </kbd>{' '}
                on any dropped or vendor item to evaluate and compare it.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartScan}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition"
            >
              <Radio className="w-3.5 h-3.5" />
              Scan Equipped Gear
            </button>
          </div>
        ) : null}
      </div>

      {/* Bottom Action Bar */}
      <div className="flex items-center justify-between gap-2 border-t border-stone-800/90 bg-stone-950/85 px-3 py-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          {evaluation &&
          (evaluation.assessment ||
            evaluation.item.slot === 'jewel' ||
            evaluation.item.slot === 'flask' ||
            evaluation.item.slot === 'charm' ||
            evaluation.item.slot === 'other') ? (
            <span className="text-[10px] text-stone-400">Standalone evaluation</span>
          ) : (
            <button
              type="button"
              disabled={!evaluation}
              onClick={onPinEquipped}
              className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800/80 hover:bg-stone-700 disabled:opacity-40 px-2 py-1 font-medium text-stone-200 transition"
            >
              <Pin className="w-3 h-3 text-emerald-400" />
              Pin Equipped ({hotkeys.pinEquipped})
            </button>
          )}
          {evaluation && !craftMode && !evaluation.item.corrupted && (
            <button
              type="button"
              onClick={onCraftCurrentItem}
              title="Open Crafting Mode with this item"
              className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 hover:bg-violet-500/25 px-2 py-1 font-medium text-violet-200 transition"
            >
              <Hammer className="w-3 h-3" />
              Craft
            </button>
          )}
          {comparison && comparedSlotKey && (
            <button
              type="button"
              onClick={() => onClearEquippedSlot(comparedSlotKey)}
              title={`Unpin ${comparison.equipped.item.name}`}
              className="rounded border border-stone-800 bg-stone-900 hover:text-rose-300 p-1 text-stone-400 transition"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
        <span className="text-[10px] text-stone-500">Esc hide • {hotkeys.toggleVisibility} toggle</span>
      </div>
    </div>
  );
};
