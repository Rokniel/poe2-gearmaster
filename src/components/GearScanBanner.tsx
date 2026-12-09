import React from 'react';
import { Check, Radio, X } from 'lucide-react';
import { EquippedSlotKey, ParsedItem, WeaponSet } from '../types/item';
import { ALL_EQUIPPED_SLOTS } from '../engine/slots';

interface GearScanBannerProps {
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>;
  scannedSession: Set<EquippedSlotKey>;
  scanWeaponSet: WeaponSet;
  targetSlot: EquippedSlotKey | null;
  onChangeWeaponSet: (set: WeaponSet) => void;
  onSelectTargetSlot: (slot: EquippedSlotKey | null) => void;
  onStopScan: () => void;
}

export const GearScanBanner: React.FC<GearScanBannerProps> = ({
  equipped,
  scannedSession,
  scanWeaponSet,
  targetSlot,
  onChangeWeaponSet,
  onSelectTargetSlot,
  onStopScan,
}) => {
  const set1TwoHand = Boolean(equipped.weapon1?.isTwoHanded);
  const set2TwoHand = Boolean(equipped.weapon2?.isTwoHanded);

  return (
    <div className="rounded-lg border border-emerald-400/50 bg-emerald-950/35 p-2.5 space-y-2 shadow-[0_0_20px_rgba(16,185,129,0.12)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse shrink-0" />
          <span className="text-xs font-bold text-emerald-200 truncate">
            Quick Gear Scan Active
          </span>
        </div>
        <button
          type="button"
          onClick={onStopScan}
          className="inline-flex items-center gap-1 rounded bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/40 px-2 py-0.5 text-[11px] font-semibold text-emerald-100 transition shrink-0"
        >
          <X className="w-3 h-3" />
          Done
        </button>
      </div>

      <p className="text-[11px] text-emerald-100/80 leading-snug">
        Open your PoE 2 inventory and press{' '}
        <kbd className="rounded bg-stone-900 px-1 py-0.5 font-mono text-[10px] text-amber-300">
          Ctrl+C
        </kbd>{' '}
        on each equipped item you want to save. Click any slot below to target it directly, and
        click <span className="font-semibold text-emerald-200">Done</span> when finished to return
        to normal evaluation.
      </p>

      {/* Weapon Set I / II toggle while scanning */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-stone-300">Scanning Weapon Set:</span>
        <div className="inline-flex rounded-md border border-stone-700 bg-stone-950 p-0.5">
          <button
            type="button"
            onClick={() => onChangeWeaponSet(1)}
            className={`rounded px-2 py-0.5 text-[11px] font-semibold transition ${
              scanWeaponSet === 1
                ? 'bg-amber-500/25 text-amber-200'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            Set I
          </button>
          <button
            type="button"
            onClick={() => onChangeWeaponSet(2)}
            className={`rounded px-2 py-0.5 text-[11px] font-semibold transition ${
              scanWeaponSet === 2
                ? 'bg-amber-500/25 text-amber-200'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            Set II
          </button>
        </div>
      </div>

      {/* Interactive Slot Checklist */}
      <div className="grid grid-cols-4 gap-1">
        {ALL_EQUIPPED_SLOTS.map((slot) => {
          const isOccupiedBy2H =
            (slot.key === 'offhand1' && set1TwoHand) || (slot.key === 'offhand2' && set2TwoHand);
          const hasItem = Boolean(equipped[slot.key]);
          const justScanned = scannedSession.has(slot.key);
          const isTargeted = targetSlot === slot.key;

          return (
            <button
              key={slot.key}
              type="button"
              onClick={() => onSelectTargetSlot(isTargeted ? null : slot.key)}
              title={
                isOccupiedBy2H
                  ? `${slot.label} (occupied by Two-Handed weapon)`
                  : equipped[slot.key]
                    ? `${slot.label}: ${equipped[slot.key]!.name} (click to overwrite next)`
                    : `${slot.label}: empty (click to target next)`
              }
              className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 text-[10px] font-medium transition ${
                isTargeted
                  ? 'border-amber-400 bg-amber-500/25 text-amber-100 ring-1 ring-amber-400/50'
                  : justScanned
                    ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-100'
                    : hasItem
                      ? 'border-emerald-500/35 bg-stone-900/90 text-emerald-200/90'
                      : isOccupiedBy2H
                        ? 'border-stone-800 bg-stone-950/50 text-stone-600'
                        : 'border-stone-800 bg-stone-950/80 text-stone-400 hover:border-stone-600'
              }`}
            >
              <span className="truncate">{slot.shortLabel}</span>
              {justScanned || hasItem ? (
                <Check className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
              ) : isOccupiedBy2H ? (
                <span className="text-[9px] text-stone-600">2H</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
};
