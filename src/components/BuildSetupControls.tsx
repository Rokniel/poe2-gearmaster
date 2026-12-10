import React, { useRef, useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { EquippedSlotKey, ParsedItem } from '../types/item';
import { BuildProfile, BuildSetup } from '../types/profile';
import { ALL_WEAPON_CLASSES } from '../engine/classes';
import {
  DAMAGE_TYPES,
  DAMAGE_TYPE_LABELS,
  DELIVERIES,
  DELIVERY_LABELS,
  damageTypeOf,
  deliveryOf,
  sameWeapons,
} from '../engine/buildSetup';
import { useDismiss } from '../lib/useDismiss';

interface BuildSetupControlsProps {
  /** The playstyle as saved, before the character's changes. */
  profile: BuildProfile;
  /** The character's changes to the playstyle's weapons, delivery and damage type. */
  setup: BuildSetup | undefined;
  equipped: Partial<Record<EquippedSlotKey, ParsedItem>>;
  onChange: (setup: BuildSetup) => void;
  /** `row` for the companion header, `stack` for the overlay's Build panel. */
  layout: 'row' | 'stack';
}

/** True when the character plays the playstyle with a changed weapon, delivery or damage type. */
export function isBuildSetupChanged(setup: BuildSetup | undefined): boolean {
  return (
    setup?.weapons !== undefined || setup?.delivery !== undefined || setup?.damageType !== undefined
  );
}

/**
 * The Weapon, Delivery and Damage type selects that fit a playstyle to the character's real build.
 * A changed setting shows amber; picking the playstyle's own value, or Reset, clears it.
 */
export const BuildSetupControls: React.FC<BuildSetupControlsProps> = ({
  profile,
  setup = {},
  equipped,
  onChange,
  layout,
}) => {
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLDivElement>(null);
  useDismiss(helpRef, helpOpen, () => setHelpOpen(false));

  const stacked = layout === 'stack';
  const ownDelivery = deliveryOf(profile);
  const ownDamageType = damageTypeOf(profile);
  const delivery = setup.delivery ?? ownDelivery;
  const weapons = setup.weapons ?? profile.preferredWeapons;
  const equippedWeaponClasses = new Set(
    Object.values(equipped)
      .filter((it): it is ParsedItem => Boolean(it?.isWeapon))
      .map((it) => it.itemClass)
  );
  // A playstyle with several weapons is summed up as "Playstyle"; its weapons are listed as rows in the
  // dropdown, which keeps the button and the open list narrow.
  const ownWeapons = profile.preferredWeapons;
  const weaponSummary = ownWeapons.length === 0 ? 'Any weapon' : ownWeapons.length === 1 ? ownWeapons[0] : 'Playstyle';
  const weaponOption = (w: string) => (
    <option key={w} value={w}>
      {w}
      {equippedWeaponClasses.has(w) ? ' (equipped)' : ''}
    </option>
  );

  const updateSetup = (patch: BuildSetup) => {
    const next: BuildSetup = { ...setup, ...patch };
    // Picking the playstyle's own value clears the change.
    if (next.weapons === undefined || sameWeapons(next.weapons, profile.preferredWeapons)) delete next.weapons;
    if (next.delivery === undefined || next.delivery === ownDelivery) delete next.delivery;
    if (next.damageType === undefined || next.damageType === ownDamageType) delete next.damageType;
    onChange(next);
  };

  // Each setting is one chip: a short caption, then the select.
  const field = (caption: string, changed: boolean, select: (className: string) => React.ReactNode) => (
    <label
      className={`relative flex items-center rounded-md border transition focus-within:border-amber-500/60 ${
        stacked ? 'gap-1.5 pl-2' : 'shrink-0 gap-1 pl-1.5'
      } ${
        changed
          ? 'border-amber-400/40 bg-amber-400/10'
          : 'border-stone-700 bg-stone-950 hover:border-stone-600'
      }`}
    >
      <span className={`text-[10px] ${stacked ? 'w-[72px] shrink-0' : ''} ${changed ? 'text-amber-300/70' : 'text-stone-500'}`}>
        {caption}
      </span>
      {select(
        `cursor-pointer appearance-none bg-transparent py-1.5 text-[11px] font-medium focus:outline-none [&_option]:bg-stone-900 [&_option]:text-stone-200 [&_optgroup]:bg-stone-900 [&_optgroup]:text-stone-500 ${
          stacked ? 'min-w-0 flex-1 pr-5' : 'pr-4 [field-sizing:content]'
        } ${changed ? 'text-amber-200' : 'text-stone-300'}`
      )}
      <ChevronDown className="pointer-events-none absolute right-1 h-3 w-3 text-stone-500" />
    </label>
  );

  return (
    <div
      ref={helpRef}
      role="group"
      aria-label="Build setup"
      className={stacked ? 'flex flex-col gap-1.5' : 'relative flex min-w-0 flex-wrap items-center gap-1'}
    >
      {stacked && (
        <p className="text-[10px] leading-snug text-stone-400">
          Fit the playstyle to how your character plays. Amber = changed.
        </p>
      )}

      {!stacked && (
        <>
          <button
            type="button"
            onClick={() => setHelpOpen((v) => !v)}
            aria-label="What do Weapon, Delivery and Damage do?"
            aria-expanded={helpOpen}
            title="What do these do?"
            className={`-mx-0.5 shrink-0 rounded-full p-1 transition hover:text-amber-300 ${
              helpOpen ? 'text-amber-300' : 'text-stone-500'
            }`}
          >
            <Info className="h-3.5 w-3.5" />
          </button>
          {helpOpen && (
            <div
              role="note"
              className="absolute left-0 top-full z-30 mt-2 w-80 max-w-full space-y-1.5 rounded-lg border border-stone-700 bg-stone-900 p-3 text-[11px] leading-snug text-stone-300 shadow-xl shadow-black/60"
            >
              <p className="font-semibold text-stone-100">Fit the playstyle to your actual build</p>
              <p>
                <span className="font-semibold text-stone-100">Weapon</span>: which weapon types are
                right for this build. Other types score much lower.
              </p>
              <p>
                <span className="font-semibold text-stone-100">Delivery</span>: attacks, spells,
                minions or both. Decides which gear stats count as damage.
              </p>
              <p>
                <span className="font-semibold text-stone-100">Damage</span>: physical, elemental,
                both, or chaos / damage over time. Decides which damage stats and skill levels count.
              </p>
              <p className="text-stone-400">
                <span className="text-amber-300">Amber</span> means changed from {profile.name}'s own
                setting. Reset, or pick the playstyle's value again, to clear it. Choosing another
                playstyle resets all three.
              </p>
            </div>
          )}
        </>
      )}

      {field('Weapon', setup.weapons !== undefined, (className) => (
        <select
          aria-label="Weapon"
          value={setup.weapons === undefined ? '' : setup.weapons.length === 0 ? 'any' : setup.weapons[0]}
          onChange={(e) => {
            const v = e.target.value;
            updateSetup({ weapons: v === '' ? undefined : v === 'any' ? [] : [v] });
          }}
          title={`Weapons that fit this build: ${weapons.length === 0 ? 'any' : weapons.join(', ')}. Other weapon types score much lower.`}
          className={className}
        >
          <optgroup label="Playstyle's weapons">
            <option value="">{weaponSummary}</option>
            {ownWeapons.length > 1 && ownWeapons.map(weaponOption)}
          </optgroup>
          <optgroup label={ownWeapons.length > 1 ? 'Other weapons' : 'Use only'}>
            {ALL_WEAPON_CLASSES.filter((w) => ownWeapons.length > 1 ? !ownWeapons.includes(w) : true).map(weaponOption)}
            {ownWeapons.length > 0 && <option value="any">Any weapon</option>}
          </optgroup>
        </select>
      ))}

      {field('Delivery', setup.delivery !== undefined, (className) => (
        <select
          aria-label="Delivery"
          value={delivery}
          onChange={(e) => updateSetup({ delivery: e.target.value as BuildSetup['delivery'] })}
          title={`How the build deals damage. ${profile.name} uses ${DELIVERY_LABELS[ownDelivery]}.`}
          className={className}
        >
          {DELIVERIES.map((d) => (
            <option key={d} value={d}>
              {DELIVERY_LABELS[d]}
            </option>
          ))}
        </select>
      ))}

      {delivery !== 'minion' &&
        field('Damage', setup.damageType !== undefined, (className) => (
          <select
            aria-label="Damage type"
            value={setup.damageType ?? ownDamageType}
            onChange={(e) => updateSetup({ damageType: e.target.value as BuildSetup['damageType'] })}
            title={`The build's damage type. ${profile.name} uses ${DAMAGE_TYPE_LABELS[ownDamageType]}.`}
            className={className}
          >
            {DAMAGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {DAMAGE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        ))}

      {isBuildSetupChanged(setup) && (
        <button
          type="button"
          onClick={() => onChange({})}
          title={`Back to ${profile.name}'s own weapon, delivery and damage type`}
          className={`rounded px-1 py-0.5 text-[10px] font-semibold text-amber-300 underline-offset-2 hover:text-amber-200 hover:underline ${
            stacked ? 'self-end' : 'shrink-0'
          }`}
        >
          Reset
        </button>
      )}
    </div>
  );
};
