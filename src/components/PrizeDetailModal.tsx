import { useEffect } from 'react';
import { X, ShieldCheck, Clock, Users, CheckCircle2, Info, Building2 } from 'lucide-react';
import {
  formatCompactNumber,
  formatPkr,
  formatPrizeStatus,
  prizeStatusColorClass,
} from '../lib/validation';
import { PrizeImage } from './PrizeImage';
import type { CustomPaymentMethod, PaymentSettings, PrizeItem } from '../types';

interface PrizeDetailModalProps {
  prize: PrizeItem | null;
  paymentSettings: PaymentSettings;
  paymentMethods?: CustomPaymentMethod[];
  onClose: () => void;
  onRegisterInterest: (prize: PrizeItem) => void;
  onGoVerify: () => void;
  alreadyRegistered: boolean;
  isSubmitting: boolean;
  isAuthenticated: boolean;
  isFullyVerified: boolean;
}

export function PrizeDetailModal({
  prize,
  paymentSettings,
  paymentMethods = [],
  onClose,
  onRegisterInterest,
  onGoVerify,
  alreadyRegistered,
  isSubmitting,
  isAuthenticated,
  isFullyVerified,
}: PrizeDetailModalProps) {
  useEffect(() => {
    if (!prize) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [prize, onClose]);

  if (!prize) return null;

  const isFull =
    prize.status === 'full' ||
    (prize.maxParticipants > 0 && prize.participantCount >= prize.maxParticipants);
  const canReserve =
    !isFull && (prize.status === 'pre_launch' || prize.status === 'active');

  const pct = Math.min(
    100,
    prize.maxParticipants > 0 ? Math.round((prize.participantCount / prize.maxParticipants) * 100) : 0
  );
  const specsList = (prize.specs || '')
    .split('·')
    .map((s) => s.trim())
    .filter(Boolean);

  const activeMethods = paymentMethods
    .filter((m) => m.enabled)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="prize-modal-title"
    >
      <div
        className="cb-popover cb-modal-in w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative aspect-[16/9] w-full bg-[#F1F4F8] dark:bg-[#191D24] overflow-hidden">
          <PrizeImage
            src={prize.imageUrl}
            alt={prize.title}
            category={prize.category}
            className="w-full h-full"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-white/70 via-transparent to-black/15 dark:from-[#1B1E24] dark:via-transparent dark:to-black/35" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prize details"
            className="absolute top-4 right-4 w-9 h-9 rounded-full cb-chrome-btn text-[#111318] dark:text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-medium mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[#0E8FA8] dark:text-[#63C8DC] font-semibold">
                {prize.category} · {prize.cycleLabel}
              </span>
              <span className={prizeStatusColorClass(isFull ? 'full' : prize.status)}>
                {formatPrizeStatus(isFull ? 'full' : prize.status)}
              </span>
            </p>
            <h2
              id="prize-modal-title"
              className="font-display text-2xl font-bold text-[#111318] dark:text-white text-balance"
            >
              {prize.title}
            </h2>
            {(prize.brand || prize.model) && (
              <p className="mt-1 text-xs text-[#5E6673] dark:text-[#A6B0BE]">
                {prize.brand ? `Brand: ${prize.brand}` : ''}
                {prize.brand && prize.model ? ' · ' : ''}
                {prize.model ? `Model: ${prize.model}` : ''}
              </p>
            )}
            <p className="mt-3 text-sm text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
              {prize.description}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-black/[0.06] dark:border-white/10">
            <div>
              <span className="text-xs text-[#5E6673] dark:text-[#A6B0BE] block">Market Value</span>
              <span className="font-mono tabular-nums text-base font-semibold text-[#111318] dark:text-white mt-0.5 block">
                {formatPkr(prize.marketValuePkr)}
              </span>
            </div>
            <div>
              <span className="text-xs text-[#5E6673] dark:text-[#A6B0BE] block">Planned Entry Price</span>
              <span className="font-mono tabular-nums text-base font-semibold text-[#0E8FA8] dark:text-[#63C8DC] mt-0.5 block">
                {formatPkr(prize.entryFeePkr)}
              </span>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <span className="text-xs text-[#5E6673] dark:text-[#A6B0BE] block">Participant Limit</span>
              <span className="font-mono tabular-nums text-base font-semibold text-[#111318] dark:text-white mt-0.5 block">
                {formatCompactNumber(prize.participantCount)} / {formatCompactNumber(prize.maxParticipants)}
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-[#5E6673] dark:text-[#A6B0BE] mb-2">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#0E8FA8] dark:text-[#63C8DC]" />
                Registered participants
              </span>
              <span className="font-mono tabular-nums text-[#111318] dark:text-[#E2E8F0]">{pct}% filled</span>
            </div>
            <div className="h-2 rounded-full bg-black/[0.06] dark:bg-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#0E8FA8] to-[#129E86] transition-all duration-300"
                style={{ width: `${Math.max(pct, prize.participantCount > 0 ? 2 : 0)}%` }}
              />
            </div>
          </div>

          {specsList.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-[#111318] dark:text-[#E2E8F0] mb-2.5">
                Specifications
              </h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {specsList.map((spec) => (
                  <li
                    key={spec}
                    className="flex items-start gap-2 text-xs text-[#424B5A] dark:text-[#CBD5E1]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0 mt-0.5" />
                    <span>{spec}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Honest Pre-Launch / Freeze Notice + Configured Bank Summary */}
          <div className="rounded-2xl bg-[#F4F7FA] dark:bg-white/5 border border-black/[0.06] dark:border-white/10 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <Info className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0 mt-0.5" />
              <div className="text-xs text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
                <span className="font-semibold text-[#111318] dark:text-white">
                  {paymentSettings.globalFreeze ? 'Payments frozen.' : 'Paid entries inactive.'}
                </span>{' '}
                {paymentSettings.maintenanceMessage} Registering interest charges <span className="font-mono font-semibold text-[#111318] dark:text-white">PKR 0</span> and requires both verified Gmail and verified Pakistani mobile.
              </div>
            </div>

            {!paymentSettings.globalFreeze && activeMethods.length > 0 && (
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 space-y-1.5">
                <p className="text-[11px] font-semibold text-[#0E8FA8] dark:text-[#63C8DC] flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5" />
                  Configured Receiving Methods (awaiting live launch approval)
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeMethods.slice(0, 6).map((m) => (
                    <span
                      key={m.id}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-white/10 border border-black/[0.06] dark:border-white/10 text-[11px] text-[#111318] dark:text-[#E2E8F0]"
                    >
                      {m.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="glass-btn-secondary px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer whitespace-nowrap"
            >
              Close
            </button>

            {alreadyRegistered ? (
              <div className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#11284B] border border-[#7DD3FC]/40 text-[#BAE6FD] text-sm font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                Interest Registered
              </div>
            ) : isAuthenticated && !isFullyVerified ? (
              <button
                type="button"
                onClick={onGoVerify}
                className="glass-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4" />
                Complete Verification First
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting || !canReserve}
                onClick={() => onRegisterInterest(prize)}
                className="glass-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Clock className="w-4 h-4" />
                {isSubmitting
                  ? 'Saving...'
                  : !canReserve
                  ? formatPrizeStatus(isFull ? 'full' : prize.status)
                  : isAuthenticated
                  ? 'Register Free Interest'
                  : 'Sign In to Register Interest'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
