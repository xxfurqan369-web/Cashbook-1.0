import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  Ban,
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldCheck,
  Unlock,
  X,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  daysSince,
  formatCurrencyAmount,
  formatWatchTime,
  toMillis,
} from '../lib/monetization';
import type {
  AccountStatus,
  IdentityVerificationRecord,
  ManualPaymentRecord,
  PointsLedgerEntry,
  PublicProfile,
  SocialPost,
  UserPointsSummary,
  UserProfile,
} from '../types';

type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | '90d' | '180d' | '365d' | 'all' | 'custom';

interface OwnerUserAnalyticsModalProps {
  user: UserProfile;
  publicProfile?: PublicProfile;
  posts: SocialPost[];
  pointsSummary?: UserPointsSummary;
  pointsLedger: PointsLedgerEntry[];
  payments: ManualPaymentRecord[];
  ownerUid: string;
  ownerEmail: string;
  onClose: () => void;
  onAccountStatusUpdated: (uid: string, status: AccountStatus, reason?: string) => Promise<void>;
  onOpenManualPayment: (user: UserProfile) => void;
  onLogAction: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
}

export function OwnerUserAnalyticsModal({
  user,
  publicProfile,
  posts,
  pointsSummary,
  pointsLedger,
  payments,
  ownerUid,
  ownerEmail,
  onClose,
  onAccountStatusUpdated,
  onOpenManualPayment,
  onLogAction,
}: OwnerUserAnalyticsModalProps) {
  const [range, setRange] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const [identityRec, setIdentityRec] = useState<IdentityVerificationRecord | null>(null);
  const [idNote, setIdNote] = useState('');
  const [idBusy, setIdBusy] = useState(false);

  const [pointsDelta, setPointsDelta] = useState('');
  const [pointsReason, setPointsReason] = useState('');
  const [pointsBusy, setPointsBusy] = useState(false);

  const [statusReason, setStatusReason] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    getDoc(doc(db, 'identity_verifications', user.uid))
      .then((snap) => setIdentityRec(snap.exists() ? (snap.data() as IdentityVerificationRecord) : null))
      .catch(() => setIdentityRec(null));
  }, [user.uid]);

  const { startMs, endMs } = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    if (range === 'today') return { startMs: todayMs, endMs: now };
    if (range === 'yesterday') return { startMs: todayMs - 86400_000, endMs: todayMs };
    if (range === '7d') return { startMs: now - 7 * 86400_000, endMs: now };
    if (range === '30d') return { startMs: now - 30 * 86400_000, endMs: now };
    if (range === '90d') return { startMs: now - 90 * 86400_000, endMs: now };
    if (range === '180d') return { startMs: now - 180 * 86400_000, endMs: now };
    if (range === '365d') return { startMs: now - 365 * 86400_000, endMs: now };
    if (range === 'custom') {
      return {
        startMs: customFrom ? new Date(customFrom).getTime() : 0,
        endMs: customTo ? new Date(customTo).getTime() + 86399_999 : now,
      };
    }
    return { startMs: 0, endMs: now };
  }, [range, customFrom, customTo]);

  const userPosts = useMemo(
    () =>
      posts.filter((p) => {
        if (p.authorId !== user.uid) return false;
        const ms = toMillis(p.createdAt);
        return !startMs || (ms >= startMs && ms <= endMs);
      }),
    [posts, user.uid, startMs, endMs]
  );

  const userLedger = useMemo(
    () =>
      pointsLedger.filter((l) => {
        if (l.userId !== user.uid) return false;
        const ms = toMillis(l.createdAt);
        return !startMs || (ms >= startMs && ms <= endMs);
      }),
    [pointsLedger, user.uid, startMs, endMs]
  );

  const userPayments = useMemo(
    () => payments.filter((p) => p.userId === user.uid),
    [payments, user.uid]
  );

  const photoPosts = userPosts.filter((p) => p.mediaType === 'image' && (!p.mediaUrls || p.mediaUrls.length <= 1)).length;
  const multiPhotoPosts = userPosts.filter((p) => (p.mediaUrls?.length || 0) > 1).length;
  const textPosts = userPosts.filter((p) => p.mediaType === 'none').length;
  const videoPosts = userPosts.filter((p) => p.mediaType === 'video');
  const totalLikes = userPosts.reduce((s, p) => s + Number(p.likesCount || 0), 0);
  const totalComments = userPosts.reduce((s, p) => s + Number(p.commentsCount || 0), 0);
  const totalShares = userPosts.reduce((s, p) => s + Number(p.sharesCount || 0), 0);
  const totalViews = userPosts.reduce((s, p) => s + Number(p.viewsCount || 0), 0);
  const totalQualifiedViews = userPosts.reduce((s, p) => s + Number(p.qualifiedViewsCount || p.viewsCount || 0), 0);
  const totalWatchSec = videoPosts.reduce((s, p) => s + Number(p.watchTimeSec || 0), 0);
  const avgWatchSec = videoPosts.length > 0 ? Math.round(totalWatchSec / videoPosts.length) : 0;

  const periodPoints = userLedger.reduce((s, l) => s + Number(l.pointsAwarded || 0), 0);
  const chartData = [
    { name: 'Likes', value: totalLikes },
    { name: 'Comments', value: totalComments },
    { name: 'Shares', value: totalShares },
    { name: 'Views', value: totalViews },
    { name: 'Points', value: periodPoints },
  ];

  const handleAdjustPoints = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const delta = Math.round(Number(pointsDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      setFeedback({ type: 'error', text: 'Enter a non-zero whole number (positive or negative).' });
      return;
    }
    if (pointsReason.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Provide a brief reason for this points adjustment.' });
      return;
    }

    setPointsBusy(true);
    const summaryRef = doc(db, 'user_points', user.uid);
    const ledgerRef = doc(db, 'points_ledger', `adj_${user.uid}_${Date.now()}`);
    try {
      let prevTotal = 0;
      let nextTotal = 0;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(summaryRef);
        const cur = snap.exists() ? (snap.data() as UserPointsSummary) : null;
        prevTotal = Number(cur?.totalPoints || 0);
        nextTotal = Math.max(0, prevTotal + delta);

        tx.set(summaryRef, {
          uid: user.uid,
          totalPoints: nextTotal,
          likesPoints: Number(cur?.likesPoints || 0),
          commentsPoints: Number(cur?.commentsPoints || 0),
          sharesPoints: Number(cur?.sharesPoints || 0),
          manualAdjustmentPoints: Number(cur?.manualAdjustmentPoints || 0) + delta,
          updatedAt: serverTimestamp(),
        });

        tx.set(ledgerRef, {
          userId: user.uid,
          actorUid: ownerUid,
          eventType: 'manual_adjustment',
          pointsAwarded: delta,
          previousPoints: prevTotal,
          newPoints: nextTotal,
          reason: pointsReason.trim().slice(0, 240),
          validationStatus: 'owner_adjusted',
          createdAt: serverTimestamp(),
        });
      });

      await onLogAction(
        'adjust_user_points',
        'user_points',
        user.uid,
        `Adjusted points for ${user.fullName}: ${prevTotal} → ${nextTotal} (${delta >= 0 ? '+' : ''}${delta}). Reason: ${pointsReason.trim()}`
      );
      setPointsDelta('');
      setPointsReason('');
      setFeedback({ type: 'success', text: `Points updated: ${prevTotal} → ${nextTotal}. Logged in audit trail.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `user_points/${user.uid}`);
      setFeedback({ type: 'error', text: 'Failed to adjust points.' });
    } finally {
      setPointsBusy(false);
    }
  };

  const handleReviewIdentity = async (status: 'verified' | 'rejected') => {
    setIdBusy(true);
    setFeedback(null);
    try {
      await setDoc(
        doc(db, 'identity_verifications', user.uid),
        {
          status,
          adminNote: idNote.trim().slice(0, 240),
          reviewedBy: ownerEmail,
          reviewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await updateDoc(doc(db, 'users', user.uid), {
        identityVerificationStatus: status,
        updatedAt: serverTimestamp(),
      });
      await onLogAction(
        'review_identity_verification',
        'identity_verification',
        user.uid,
        `Marked identity verification as ${status} for ${user.fullName}.`
      );
      setIdentityRec((prev) => (prev ? { ...prev, status, adminNote: idNote.trim() } : prev));
      setFeedback({ type: 'success', text: `Identity verification marked ${status}.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `identity_verifications/${user.uid}`);
      setFeedback({ type: 'error', text: 'Could not update identity verification.' });
    } finally {
      setIdBusy(false);
    }
  };

  const handleStatusChange = async (next: AccountStatus) => {
    setStatusBusy(true);
    setFeedback(null);
    try {
      await onAccountStatusUpdated(user.uid, next, statusReason.trim());
      setFeedback({ type: 'success', text: `Account status changed to ${next}.` });
      setStatusReason('');
    } catch {
      setFeedback({ type: 'error', text: 'Failed to update account status.' });
    } finally {
      setStatusBusy(false);
    }
  };

  const paidTotal = userPayments
    .filter((p) => p.status === 'paid')
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020612]/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] overflow-y-auto glass-panel rounded-2xl p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#BAE6FD]/14">
          <div className="flex items-center gap-3">
            {(publicProfile?.avatarUrl || user.avatarUrl) ? (
              <img
                src={publicProfile?.avatarUrl || user.avatarUrl}
                alt={user.fullName}
                className="w-12 h-12 rounded-full object-cover border border-[#7DD3FC]/40"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-[#11284B] border border-[#7DD3FC]/30 flex items-center justify-center text-[#7DD3FC] font-bold text-lg">
                {user.fullName.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <h2 className="font-display text-xl font-bold text-[#111318] dark:text-white flex items-center gap-2">
                {user.fullName}
                <span className="text-xs font-mono px-2 py-0.5 rounded-lg bg-[#11284B] text-[#7DD3FC] border border-[#7DD3FC]/25">
                  @{publicProfile?.handle || user.username || user.uid.slice(0, 6)}
                </span>
              </h2>
              <p className="text-xs text-[#94A3B8] font-mono">
                {user.email} · ID: {user.uid} · Age: {daysSince(user.createdAt)} days
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenManualPayment(user);
              }}
              className="glass-btn-primary px-4 py-2 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Issue Manual Payment
            </button>
            <button
              type="button"
              onClick={onClose}
              className="glass-btn-secondary w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer"
              aria-label="Close analytics"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-xl px-4 py-2.5 text-xs border ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                : 'bg-rose-500/10 border-rose-400/30 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['today', 'Today'],
              ['yesterday', 'Yesterday'],
              ['7d', '7 Days'],
              ['30d', '30 Days'],
              ['90d', '90 Days'],
              ['180d', '6 Months'],
              ['365d', '12 Months'],
              ['all', 'All Time'],
              ['custom', 'Custom'],
            ] as [DateRangePreset, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRange(id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                range === id ? 'glass-btn-primary' : 'glass-btn-secondary'
              }`}
            >
              {label}
            </button>
          ))}
          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="glass-input rounded-lg px-2 py-1 text-[11px]"
              />
              <span className="text-xs text-[#94A3B8]">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="glass-input rounded-lg px-2 py-1 text-[11px]"
              />
            </div>
          )}
        </div>

        {/* Real Statistics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Followers', val: (publicProfile?.followersCount || 0).toLocaleString() },
            { label: 'Following', val: (publicProfile?.followingCount || 0).toLocaleString() },
            { label: 'Posts (range)', val: userPosts.length.toLocaleString() },
            { label: 'Qualified Views', val: totalQualifiedViews.toLocaleString() },
            { label: 'Watch Time', val: formatWatchTime(totalWatchSec) },
            { label: 'Total Points', val: (pointsSummary?.totalPoints || 0).toLocaleString() },
          ].map((k) => (
            <div key={k.label} className="glass-card rounded-xl p-3">
              <p className="text-[10px] text-[#94A3B8]">{k.label}</p>
              <p className="font-mono text-base font-bold text-[#111318] dark:text-white mt-0.5">{k.val}</p>
            </div>
          ))}
        </div>

        {/* Breakdown & Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 glass-card rounded-xl p-4">
            <h3 className="text-xs font-bold text-[#111318] dark:text-white mb-3">
              Engagement &amp; Reach Breakdown (Actual Records)
            </h3>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(15,23,42,0.08)" />
                  <XAxis dataKey="name" stroke="#5E6673" fontSize={11} />
                  <YAxis stroke="#5E6673" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(255,255,255,0.96)',
                      border: '1px solid rgba(15,23,42,0.10)',
                      borderRadius: '12px',
                      color: '#111318',
                      fontSize: '12px',
                      boxShadow: '0 8px 24px rgba(15,23,42,0.10)',
                    }}
                  />
                  <Bar dataKey="value" fill="#0E8FA8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-5 glass-card rounded-xl p-4 space-y-2 text-xs text-[#CBD5E1]">
            <h3 className="text-xs font-bold text-[#111318] dark:text-white mb-2">Content &amp; Points Detail</h3>
            <div className="flex justify-between"><span>Text posts</span><span className="font-mono text-[#111318] dark:text-white">{textPosts}</span></div>
            <div className="flex justify-between"><span>Photo posts</span><span className="font-mono text-[#111318] dark:text-white">{photoPosts}</span></div>
            <div className="flex justify-between"><span>Multi-photo posts</span><span className="font-mono text-[#111318] dark:text-white">{multiPhotoPosts}</span></div>
            <div className="flex justify-between"><span>Video posts</span><span className="font-mono text-[#111318] dark:text-white">{videoPosts.length}</span></div>
            <div className="flex justify-between"><span>Avg video watch time</span><span className="font-mono text-[#111318] dark:text-white">{formatWatchTime(avgWatchSec)}</span></div>
            <div className="border-t border-[#BAE6FD]/12 pt-2 flex justify-between"><span>Likes pts / Comments pts / Shares pts</span><span className="font-mono text-[#7DD3FC]">{pointsSummary?.likesPoints || 0} / {pointsSummary?.commentsPoints || 0} / {pointsSummary?.sharesPoints || 0}</span></div>
            <div className="flex justify-between"><span>Manual adjustments</span><span className="font-mono text-[#111318] dark:text-white">{pointsSummary?.manualAdjustmentPoints || 0}</span></div>
            <div className="flex justify-between"><span>Total Paid Rewards</span><span className="font-mono text-emerald-300">{formatCurrencyAmount(paidTotal, userPayments[0]?.currency || 'PKR')}</span></div>
            <div className="flex justify-between"><span>Account Status</span><span className="font-mono text-amber-200 uppercase">{user.accountStatus}</span></div>
          </div>
        </div>

        {/* Account Controls & Manual Points Adjustment */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="glass-card rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-bold text-[#111318] dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#7DD3FC]" />
              Account Controls (Ban / Suspend / Unlock / Disable)
            </h3>
            <input
              type="text"
              maxLength={200}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Optional reason (logged in audit trail)..."
              className="glass-input w-full rounded-xl px-3 py-2 text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleStatusChange('verified')}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" /> Unlock / Activate
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleStatusChange('suspended')}
                className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" /> Suspend
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleStatusChange('banned')}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" /> Ban
              </button>
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleStatusChange('disabled')}
                className="px-3 py-1.5 rounded-lg bg-slate-500/20 border border-white/20 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" /> Disable Permanently
              </button>
            </div>
          </div>

          <form onSubmit={handleAdjustPoints} className="glass-card rounded-xl p-4 space-y-3">
            <h3 className="text-xs font-bold text-[#111318] dark:text-white">Manual Points Adjustment (Audited)</h3>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                required
                value={pointsDelta}
                onChange={(e) => setPointsDelta(e.target.value)}
                placeholder="+50 or -20"
                className="glass-input rounded-xl px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                required
                maxLength={240}
                value={pointsReason}
                onChange={(e) => setPointsReason(e.target.value)}
                placeholder="Reason for adjustment..."
                className="glass-input col-span-2 rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={pointsBusy}
              className="glass-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-50"
            >
              {pointsBusy ? 'Updating...' : 'Apply Audited Adjustment'}
            </button>
          </form>
        </div>

        {/* Restricted Identity Verification Review */}
        {identityRec && (
          <div className="glass-card rounded-xl p-4 space-y-3 border-[#7DD3FC]/30">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-[#111318] dark:text-white">
                Private Identity Verification Review (Owner Restricted Access)
              </h3>
              <span className="text-[11px] font-mono text-[#7DD3FC]">
                Status: {identityRec.status} · Delete by {new Date(identityRec.scheduledDeleteAt).toLocaleDateString('en-PK')}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              {identityRec.verificationImageDataUrl && (
                <img
                  src={identityRec.verificationImageDataUrl}
                  alt="Restricted identity verification"
                  className="w-28 h-28 rounded-xl object-cover border border-[#7DD3FC]/30 shrink-0"
                />
              )}
              <div className="flex-1 space-y-2.5 text-xs text-[#CBD5E1]">
                <p>
                  Consent given: <strong className="text-[#111318] dark:text-white">{identityRec.consentGiven ? 'Yes' : 'No'}</strong> ({identityRec.consentTimestamp}) · Method: {identityRec.verificationMethod}
                </p>
                <input
                  type="text"
                  maxLength={240}
                  value={idNote}
                  onChange={(e) => setIdNote(e.target.value)}
                  placeholder="Optional reviewer note..."
                  className="glass-input w-full rounded-xl px-3 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={idBusy}
                    onClick={() => void handleReviewIdentity('verified')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve ID
                  </button>
                  <button
                    type="button"
                    disabled={idBusy}
                    onClick={() => void handleReviewIdentity('rejected')}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject ID
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
