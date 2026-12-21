import { useEffect, useState, type FormEvent } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Award,
  CheckCircle2,
  Clock,
  DollarSign,
  Send,
  Sparkles,
  Wallet,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_MONETIZATION_CONFIG,
  daysSince,
  formatCurrencyAmount,
  toMillis,
} from '../lib/monetization';
import type {
  CreatorWallet,
  ManualPaymentRecord,
  MonetizationApplication,
  MonetizationConfig,
  PointsLedgerEntry,
  PublicProfile,
  SocialPost,
  UserPointsSummary,
  UserProfile,
  WithdrawalRequest,
} from '../types';

interface CreatorMonetizationPanelProps {
  profile: UserProfile;
}

export function CreatorMonetizationPanel({ profile }: CreatorMonetizationPanelProps) {
  const [config, setConfig] = useState<MonetizationConfig>(DEFAULT_MONETIZATION_CONFIG);
  const [pointsSummary, setPointsSummary] = useState<UserPointsSummary | null>(null);
  const [ledger, setLedger] = useState<PointsLedgerEntry[]>([]);
  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [myPosts, setMyPosts] = useState<SocialPost[]>([]);
  const [application, setApplication] = useState<MonetizationApplication | null>(null);
  const [wallet, setWallet] = useState<CreatorWallet | null>(null);
  const [payments, setPayments] = useState<ManualPaymentRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);

  const [applyNote, setApplyNote] = useState('');
  const [applying, setApplying] = useState(false);

  const [wMethod, setWMethod] = useState<'BankTransfer' | 'Easypaisa' | 'JazzCash'>('Easypaisa');
  const [wTitle, setWTitle] = useState(profile.fullName);
  const [wNumber, setWNumber] = useState('');
  const [wBankOrIban, setWBankOrIban] = useState('');
  const [wAmount, setWAmount] = useState('');
  const [wBusy, setWBusy] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const uid = profile.uid;
    const unsubs = [
      onSnapshot(doc(db, 'monetization_config', 'global'), (s) => {
        if (s.exists()) setConfig({ ...DEFAULT_MONETIZATION_CONFIG, ...(s.data() as Partial<MonetizationConfig>) });
      }, () => {}),
      onSnapshot(doc(db, 'user_points', uid), (s) => {
        setPointsSummary(s.exists() ? (s.data() as UserPointsSummary) : null);
      }, () => {}),
      onSnapshot(query(collection(db, 'points_ledger'), where('userId', '==', uid), limit(50)), (s) => {
        const rows = s.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PointsLedgerEntry, 'id'>) }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setLedger(rows);
      }, () => {}),
      onSnapshot(doc(db, 'public_profiles', uid), (s) => {
        setPublicProfile(s.exists() ? (s.data() as PublicProfile) : null);
      }, () => {}),
      onSnapshot(query(collection(db, 'social_posts'), where('authorId', '==', uid), limit(100)), (s) => {
        setMyPosts(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialPost, 'id'>) })));
      }, () => {}),
      onSnapshot(doc(db, 'monetization_applications', uid), (s) => {
        setApplication(s.exists() ? ({ id: s.id, ...(s.data() as Omit<MonetizationApplication, 'id'>) }) : null);
      }, () => {}),
      onSnapshot(doc(db, 'creator_wallets', uid), (s) => {
        setWallet(s.exists() ? (s.data() as CreatorWallet) : null);
      }, () => {}),
      onSnapshot(query(collection(db, 'manual_payments'), where('userId', '==', uid), limit(50)), (s) => {
        setPayments(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ManualPaymentRecord, 'id'>) }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }, () => {}),
      onSnapshot(query(collection(db, 'withdrawal_requests'), where('userId', '==', uid), limit(30)), (s) => {
        setWithdrawals(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalRequest, 'id'>) }))
            .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
        );
      }, () => {}),
    ];
    return () => unsubs.forEach((u) => u());
  }, [profile.uid]);

  const cutoff30d = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const currentFollowers = publicProfile?.followersCount || 0;
  const currentAgeDays = daysSince(profile.createdAt);
  const posts30d = myPosts.filter((p) => p.status === 'active' && toMillis(p.createdAt) >= cutoff30d).length;
  const views30d = myPosts
    .filter((p) => toMillis(p.createdAt) >= cutoff30d)
    .reduce((acc, p) => acc + Number(p.qualifiedViewsCount || p.viewsCount || 0), 0);
  const points30d = ledger
    .filter((e) => toMillis(e.createdAt) >= cutoff30d)
    .reduce((acc, e) => acc + Number(e.pointsAwarded || 0), 0);
  const totalPoints = pointsSummary?.totalPoints || 0;

  const criteria = [
    { label: 'Followers', current: currentFollowers, required: config.minFollowers },
    { label: 'Account Age (days)', current: currentAgeDays, required: config.minAccountAgeDays },
    { label: 'Qualified Views (30d)', current: views30d, required: config.minQualifiedViews30d },
    { label: 'Engagement Points (30d)', current: points30d, required: config.minEngagementPoints30d },
    { label: 'Original Posts (30d)', current: posts30d, required: config.minOriginalPosts30d },
  ];
  const meetsAllCriteria = criteria.every((c) => c.current >= c.required);

  const openWithdrawalsTotal = withdrawals
    .filter((w) => ['pending', 'under_review', 'approved', 'processing'].includes(w.status))
    .reduce((sum, w) => sum + Number(w.amount || 0), 0);

  const walletCurrency = wallet?.currency || 'PKR';
  const availableBal = Number(wallet?.availableBalance || 0);
  const maxWithdrawable = Math.max(0, availableBal - openWithdrawalsTotal);

  const handleApply = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setApplying(true);
    try {
      await setDoc(doc(db, 'monetization_applications', profile.uid), {
        userId: profile.uid,
        userName: profile.fullName,
        username: publicProfile?.handle || profile.username || profile.uid.slice(0, 8),
        email: profile.email,
        status: 'pending',
        snapshotFollowers: currentFollowers,
        snapshotViews30d: views30d,
        snapshotPoints30d: points30d,
        snapshotPosts30d: posts30d,
        snapshotAccountAgeDays: currentAgeDays,
        applicantNote: applyNote.trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setApplyNote('');
      setFeedback({
        type: 'success',
        text: 'Monetization application submitted. The Owner will review your real statistics manually — eligibility does not automatically guarantee approval.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `monetization_applications/${profile.uid}`);
      setFeedback({ type: 'error', text: 'Could not submit application right now.' });
    } finally {
      setApplying(false);
    }
  };

  const handleWithdrawalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amount = Number(wAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFeedback({ type: 'error', text: 'Enter a valid withdrawal amount greater than 0.' });
      return;
    }
    if (amount > maxWithdrawable) {
      setFeedback({
        type: 'error',
        text: `Requested amount exceeds your withdrawable balance (${formatCurrencyAmount(maxWithdrawable, walletCurrency)}).`,
      });
      return;
    }
    if (wTitle.trim().length < 2 || wNumber.trim().length < 6) {
      setFeedback({ type: 'error', text: 'Enter a valid account title and account number.' });
      return;
    }

    setWBusy(true);
    try {
      await addDoc(collection(db, 'withdrawal_requests'), {
        userId: profile.uid,
        userName: profile.fullName,
        email: profile.email,
        amount,
        currency: walletCurrency,
        method: wMethod,
        accountTitle: wTitle.trim().slice(0, 120),
        accountNumber: wNumber.trim().slice(0, 80),
        bankNameOrIban: wBankOrIban.trim().slice(0, 120),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setWAmount('');
      setWNumber('');
      setWBankOrIban('');
      setFeedback({
        type: 'success',
        text: 'Withdrawal request submitted for manual Owner review. Funds are never marked paid until actual transfer confirmation.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'withdrawal_requests');
      setFeedback({ type: 'error', text: 'Failed to submit withdrawal request.' });
    } finally {
      setWBusy(false);
    }
  };

  const paidRewardsTotal = payments
    .filter((p) => p.status === 'paid')
    .reduce((acc, p) => acc + Number(p.amount || 0), 0);
  const pendingRewardsTotal = payments
    .filter((p) => p.status === 'pending' || p.status === 'approved')
    .reduce((acc, p) => acc + Number(p.amount || 0), 0);

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 text-xs border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
              : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Creator Wallet Overview */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#BAE6FD]/14">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 border border-[#7DD3FC]/30 flex items-center justify-center">
              <Wallet className="w-5 h-5 text-[#7DD3FC]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#111318] dark:text-white">Creator Wallet</h3>
              <p className="text-xs text-[#94A3B8]">
                Balances update only when the Cashbook Owner manually authorizes and confirms rewards.
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-xl bg-[#11284B] border border-[#7DD3FC]/25 text-xs font-semibold text-[#BAE6FD]">
            Manual Owner Rewards Only
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Available Balance', value: formatCurrencyAmount(availableBal, walletCurrency), accent: 'text-[#7DD3FC]' },
            { label: 'Pending / Approved', value: formatCurrencyAmount(pendingRewardsTotal, walletCurrency), accent: 'text-amber-200' },
            { label: 'Total Paid Rewards', value: formatCurrencyAmount(paidRewardsTotal, walletCurrency), accent: 'text-emerald-300' },
            { label: 'Engagement Points', value: `${totalPoints.toLocaleString()} pts`, accent: 'text-[#111318] dark:text-white' },
          ].map((stat) => (
            <div key={stat.label} className="glass-card rounded-xl p-4">
              <p className="text-[11px] text-[#94A3B8]">{stat.label}</p>
              <p className={`font-mono text-lg font-bold mt-1 ${stat.accent}`}>{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Withdrawal Request Form */}
        <form onSubmit={handleWithdrawalSubmit} className="pt-4 border-t border-[#BAE6FD]/12 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display text-sm font-bold text-[#111318] dark:text-white flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-[#7DD3FC]" />
              Request Manual Withdrawal
            </h4>
            <span className="text-[11px] font-mono text-[#94A3B8]">
              Withdrawable now: {formatCurrencyAmount(maxWithdrawable, walletCurrency)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={wMethod}
              onChange={(e) => setWMethod(e.target.value as typeof wMethod)}
              className="glass-input rounded-xl px-3 py-2 text-xs"
            >
              <option value="Easypaisa">Easypaisa</option>
              <option value="JazzCash">JazzCash</option>
              <option value="BankTransfer">Bank Transfer</option>
            </select>
            <input
              type="text"
              required
              value={wTitle}
              onChange={(e) => setWTitle(e.target.value)}
              placeholder="Account title"
              className="glass-input rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="text"
              required
              value={wNumber}
              onChange={(e) => setWNumber(e.target.value)}
              placeholder="Account / Mobile No."
              className="glass-input rounded-xl px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              value={wBankOrIban}
              onChange={(e) => setWBankOrIban(e.target.value)}
              placeholder="Bank name / IBAN (optional)"
              className="glass-input rounded-xl px-3 py-2 text-xs"
            />
            <input
              type="number"
              min={1}
              step="0.01"
              required
              value={wAmount}
              onChange={(e) => setWAmount(e.target.value)}
              placeholder={`Amount (${walletCurrency})`}
              className="glass-input rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={wBusy || maxWithdrawable <= 0}
            className="glass-btn-primary px-5 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
            {wBusy ? 'Submitting...' : maxWithdrawable <= 0 ? 'No Withdrawable Balance Yet' : 'Submit Withdrawal Request'}
          </button>
        </form>
      </div>

      {/* Monetization Eligibility Dashboard */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#BAE6FD]/14">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 border border-[#7DD3FC]/30 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-[#7DD3FC]" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#111318] dark:text-white">Monetization Eligibility</h3>
              <p className="text-xs text-[#94A3B8]">
                Live progress against platform thresholds. Final approval is always made manually by the Owner.
              </p>
            </div>
          </div>
          {application && (
            <span
              className={`px-3 py-1 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                application.status === 'approved'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                  : application.status === 'pending' || application.status === 'needs_info'
                  ? 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
                  : 'bg-rose-500/15 text-rose-200 border border-rose-400/30'
              }`}
            >
              {application.status === 'approved' ? <CheckCircle2 className="w-3.5 h-3.5" /> : application.status === 'rejected' ? <XCircle className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
              {application.status.replace('_', ' ')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          {criteria.map((c) => {
            const pct = c.required > 0 ? Math.min(100, Math.round((c.current / c.required) * 100)) : 100;
            const met = c.current >= c.required;
            return (
              <div key={c.label} className="glass-card rounded-xl p-3.5 space-y-2">
                <p className="text-[11px] text-[#94A3B8]">{c.label}</p>
                <p className={`font-mono text-sm font-bold ${met ? 'text-emerald-300' : 'text-[#111318] dark:text-white'}`}>
                  {c.current.toLocaleString()} / {c.required.toLocaleString()}
                </p>
                <div className="h-1.5 rounded-full bg-[#11284B] overflow-hidden">
                  <div
                    className={`h-full rounded-full ${met ? 'bg-emerald-400' : 'bg-[#38BDF8]'}`}
                    style={{ width: `${Math.max(pct, c.current > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {application?.adminReason && (
          <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#0E8FA8]/10 border border-[#0E8FA8]/20 p-3 text-xs text-[#424B5A] dark:text-[#CBD5E1]">
            <strong className="text-[#111318] dark:text-white">Owner Decision Note:</strong> {application.adminReason}
          </div>
        )}

        {(!application || application.status === 'rejected' || application.status === 'needs_info') && (
          <form onSubmit={handleApply} className="flex flex-col sm:flex-row gap-3 pt-2">
            <input
              type="text"
              maxLength={400}
              value={applyNote}
              onChange={(e) => setApplyNote(e.target.value)}
              placeholder="Optional note about your content & audience..."
              className="glass-input flex-1 rounded-xl px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={applying || !meetsAllCriteria}
              className="glass-btn-primary px-5 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {applying
                ? 'Submitting...'
                : meetsAllCriteria
                ? 'Apply for Monetization'
                : 'Keep Growing to Unlock'}
            </button>
          </form>
        )}
      </div>

      {/* Points Ledger & Payment History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <h4 className="font-display text-sm font-bold text-[#111318] dark:text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-[#7DD3FC]" />
            Recent Points History
          </h4>
          {ledger.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">
              No engagement points recorded yet. Likes (+{config.likePoints}), comments (+{config.commentPoints}), and shares (+{config.sharePoints}) from other members earn verified points.
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {ledger.slice(0, 20).map((entry) => (
                <div key={entry.id} className="rounded-xl bg-[#F4F7FA] dark:bg-white/5 border border-black/[0.05] dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-[#111318] dark:text-white font-medium">{entry.eventType.replace('_', ' ')}</p>
                    {entry.reason && <p className="text-[11px] text-[#94A3B8]">{entry.reason}</p>}
                  </div>
                  <span className={`font-mono font-bold ${entry.pointsAwarded >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                    {entry.pointsAwarded >= 0 ? `+${entry.pointsAwarded}` : entry.pointsAwarded} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <h4 className="font-display text-sm font-bold text-[#111318] dark:text-white">Manual Reward History</h4>
          {payments.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">No creator payments issued yet.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {payments.map((p) => (
                <div key={p.id} className="rounded-xl bg-[#F4F7FA] dark:bg-white/5 border border-black/[0.05] dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="text-[#111318] dark:text-white font-semibold truncate">{p.reason}</p>
                    <p className="text-[10px] font-mono text-[#94A3B8]">{p.transactionId} · {p.periodLabel}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono font-bold text-[#7DD3FC]">{formatCurrencyAmount(p.amount, p.currency)}</p>
                    <p className="text-[10px] uppercase text-[#CBD5E1]">{p.status}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
