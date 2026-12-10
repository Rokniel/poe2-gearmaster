import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardPaste, Download, X } from 'lucide-react';
import { AscendancyOverride, BuildProfile } from '../types/profile';
import { importProfileFromString } from '../engine/profileCodec';
import { formatNudgeLabel } from '../engine/ascendancies';
import { readClipboardProfileCode } from '../lib/bridge';
import { useModalFocus } from '../lib/useModalFocus';

interface ProfileImportModalProps {
  onImportProfile: (
    profile: BuildProfile,
    applySuggestedClass: boolean,
    ascendancyOverride?: AscendancyOverride
  ) => void;
  onClose: () => void;
}

export const ProfileImportModal: React.FC<ProfileImportModalProps> = ({
  onImportProfile,
  onClose,
}) => {
  const dialogRef = useModalFocus<HTMLDivElement>();
  const [rawCode, setRawCode] = useState('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [applyClass, setApplyClass] = useState(true);
  const [applyAscOverride, setApplyAscOverride] = useState(true);

  const decoded = useMemo(() => {
    if (!rawCode.trim()) return null;
    return importProfileFromString(rawCode);
  }, [rawCode]);

  const handlePaste = async () => {
    const txt = await readClipboardProfileCode();
    if (txt) {
      setPasteNotice(null);
      setRawCode(txt.trim());
    } else {
      setPasteNotice('No POE2GM1:... profile string on the clipboard.');
    }
  };

  const handleConfirm = () => {
    if (!decoded || !decoded.ok) return;
    onImportProfile(
      decoded.profile,
      applyClass,
      applyAscOverride ? decoded.ascendancyOverride : undefined
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-import-title"
        tabIndex={-1}
        className="w-full max-w-lg rounded-xl border border-stone-700 bg-stone-950 text-stone-100 shadow-2xl overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-sky-400" />
            <div>
              <h2 id="profile-import-title" className="text-sm font-bold text-amber-300">
                Import Playstyle Profile
              </h2>
              <p className="text-[11px] text-stone-400">
                Paste a shared <code className="text-sky-300">POE2GM1:...</code> profile string
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import"
            className="rounded-md p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handlePaste}
              className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-900 hover:bg-stone-800 px-2 py-1 text-[11px] text-stone-200"
            >
              <ClipboardPaste className="w-3 h-3 text-amber-400" />
              Paste from Clipboard
            </button>
          </div>

          <textarea
            rows={4}
            data-autofocus
            value={rawCode}
            onChange={(e) => {
              setPasteNotice(null);
              setRawCode(e.target.value);
            }}
            placeholder="POE2GM1:eyJ2IjoxLC..."
            className="w-full rounded-lg border border-stone-700 bg-stone-900 p-2.5 font-mono text-[11px] text-stone-100 placeholder:text-stone-600 focus:border-amber-500/60 focus:outline-none"
          />

          {pasteNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-2.5 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{pasteNotice}</span>
            </div>
          )}

          {decoded && !decoded.ok && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 p-2.5 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{decoded.error}</span>
            </div>
          )}

          {decoded && decoded.ok && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-3 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                Valid Profile Ready to Import
              </div>
              <div>
                <div className="text-sm font-bold text-stone-100">{decoded.profile.name}</div>
                {decoded.profile.description && (
                  <div className="text-[11px] text-stone-400 mt-0.5">
                    {decoded.profile.description}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px]">
                <span className="rounded bg-stone-800 px-2 py-0.5 text-amber-200">
                  {decoded.profile.damageStyle.replace(/_/g, ' ')}
                </span>
                <span className="rounded bg-stone-800 px-2 py-0.5 text-sky-200">
                  {decoded.profile.defenseStyle.replace(/_/g, ' ')}
                </span>
                <span className="rounded bg-stone-800 px-2 py-0.5 text-stone-300">
                  Weapons:{' '}
                  {decoded.profile.preferredWeapons.length > 0
                    ? decoded.profile.preferredWeapons.join(', ')
                    : 'Any'}
                </span>
                <span className="rounded bg-stone-800 px-2 py-0.5 text-stone-300">
                  Skills:{' '}
                  {decoded.profile.skillTags.length > 0
                    ? decoded.profile.skillTags.join(', ')
                    : 'Any'}
                </span>
              </div>

              {decoded.profile.suggestedClass && decoded.profile.suggestedClass !== 'Any' && (
                <label className="flex items-center gap-2 pt-1 text-[11px] text-stone-200">
                  <input
                    type="checkbox"
                    checked={applyClass}
                    onChange={(e) => setApplyClass(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Also set character Class to{' '}
                  <span className="font-semibold text-amber-300">
                    {decoded.profile.suggestedClass}
                    {decoded.profile.suggestedAscendancy
                      ? ` (${decoded.profile.suggestedAscendancy})`
                      : ''}
                  </span>
                </label>
              )}

              {decoded.ascendancyOverride && decoded.profile.suggestedAscendancy && (
                <div className="rounded border border-stone-800 bg-stone-950/70 p-2 space-y-1">
                  <label className="flex items-center gap-2 text-[11px] text-stone-200">
                    <input
                      type="checkbox"
                      checked={applyAscOverride}
                      onChange={(e) => setApplyAscOverride(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Also import custom{' '}
                    <span className="font-semibold text-emerald-300">
                      {decoded.profile.suggestedAscendancy}
                    </span>{' '}
                    Ascendancy nudges
                  </label>
                  {decoded.ascendancyOverride.weightDeltas.length > 0 && (
                    <div className="flex flex-wrap gap-1 pl-5">
                      {decoded.ascendancyOverride.weightDeltas.map((d) => (
                        <span
                          key={d.key}
                          className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-emerald-200"
                        >
                          {formatNudgeLabel(d.key, d.delta)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-stone-800 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-stone-700 bg-stone-900 hover:bg-stone-800 px-3 py-1.5 text-xs text-stone-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!decoded || !decoded.ok}
            onClick={handleConfirm}
            className="rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-40 px-4 py-1.5 text-xs font-bold text-stone-950 transition"
          >
            Import &amp; Use
          </button>
        </div>
      </div>
    </div>
  );
};
