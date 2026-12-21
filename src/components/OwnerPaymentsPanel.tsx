import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Download,
  Search,
  ShieldAlert,
  Wallet,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  daysSince,
  exportRowsToCsv,
  formatCurrencyAmount,
  formatWatchTime,
  generateManualTxId,
  toMillis,
} from '../lib/monetization';
import type {
  CreatorWallet,
  ManualPaymentMethod,
  ManualPaymentReason,
  ManualPaymentRecord,
  ManualPaymentStatus,
  PublicProfile,
  SocialPost,
  UserPointsSummary,
  UserProfile,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';

const REASONS: ManualPaymentReason[] = [
  'Monthly creator reward',
  'Performance reward',
  'Followers milestone reward',
  'Watch-time reward',
  'Engagement reward',
  'Special creator bonus',
  'Manual owner reward',
  'Other',
];

const METHODS: { id: ManualPaymentMethod; label: string }[] = [
  { id: 'BankTransfer', label: 'Bank Transfer' },
  { id: 'Easypaisa', label: 'Easypaisa' },
  { id: 'JazzCash', label: 'JazzCash' },
  { id: 'Other', label: 'Other' },
];

interface OwnerPaymentsPanelProps {
  ownerEmail: string;
  users: UserProfile[];
  publicProfilesMap: Map<string, PublicProfile>;
  posts: SocialPost[];
  pointsMap: Map<string, UserPointsSummary>;
  preselectedUser?: UserProfile | null;
  onClearPreselected?: () => void;
  onLogAction: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
}

export function OwnerPaymentsPanel({
  ownerEmail,
  users,
  publicProfilesMap,
  posts,
  pointsMap,
  preselectedUser,
  onClearPreselected,
  onLogAction,
}: OwnerPaymentsPanelProps) {
  const [payments, setPayments] = useState<ManualPaymentRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);

  const [userSearch, setUserSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(preselectedUser?.uid || '');

  // Manual Payment Form (NO automatic calculation!)
  const [amountInput, setAmountInput] = useState('');
  const [currency, setCurrency] = useState<'PKR' | 'USD'>('PKR');
  const [reason, setReason] = useState<ManualPaymentReason>('Monthly creator reward');
  const [periodLabel, setPeriodLabel] = useState(
    new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  );
  const [paymentMethod, setPaymentMethod] = useState<ManualPaymentMethod>('Easypaisa');
  const [paymentReference, setPaymentReference] = useState('');
  const [receiptNote, setReceiptNote] = useState('');
  const [ownerNotes, setOwnerNotes] = useState('');
  const [creditWallet, setCreditWallet] = useState(true);
  const [busy, setBusy] = useState(false);

  // Payment History Filters
  const [historyFilter, setHistoryFilter] = useState<'all' | ManualPaymentStatus>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [wNotes, setWNotes] = useState<Record<string, string>>({});
  const [wRefs, setWRefs] = useState<Record<string, string>>({});

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (preselectedUser?.uid) {
      setSelectedUserId(preselectedUser.uid);
      onClearPreselected?.();
    }
  }, [preselectedUser, onClearPreselected]);

  useEffect(() => {
    const u1 = onSnapshot(query(collection(db, 'manual_payments'), limit(200)), (s) => {
      setPayments(
        s.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<ManualPaymentRecord, 'id'>) }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      );
    }, () => {});
    const u2 = onSnapshot(query(collection(db, 'withdrawal_requests'), limit(150)), (s) => {
      setWithdrawals(
        s.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalRequest, 'id'>) }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      );
    }, () => {});
    return () => {
      u1();
      u2();
    };
  }, []);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users.slice(0, 20);
    return users
      .filter((u) => {
        const pub = publicProfilesMap.get(u.uid);
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q) ||
          (pub?.handle || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 20);
  }, [users, userSearch, publicProfilesMap]);

  const selectedUser = useMemo(
    () => users.find((u) => u.uid === selectedUserId) || null,
    [users, selectedUserId]
  );

  const selectedStats = useMemo(() => {
    if (!selectedUser) return null;
    const pub = publicProfilesMap.get(selectedUser.uid);
    const pts = pointsMap.get(selectedUser.uid);
    const userPosts = posts.filter((p) => p.authorId === selectedUser.uid);
    const videos = userPosts.filter((p) => p.mediaType === 'video');
    const watchSec = videos.reduce((s, p) => s + Number(p.watchTimeSec || 0), 0);
    const qualifiedViews = userPosts.reduce((s, p) => s + Number(p.qualifiedViewsCount || p.viewsCount || 0), 0);
    const likes = userPosts.reduce((s, p) => s + Number(p.likesCount || 0), 0);
    const comments = userPosts.reduce((s, p) => s + Number(p.commentsCount || 0), 0);
    const shares = userPosts.reduce((s, p) => s + Number(p.sharesCount || 0), 0);
    const prevPayments = payments.filter((p) => p.userId === selectedUser.uid);
    return {
      handle: pub?.handle || selectedUser.uid.slice(0, 8),
      followers: pub?.followersCount || 0,
      points: pts?.totalPoints || 0,
      views: qualifiedViews,
      watchSec,
      avgWatchSec: videos.length > 0 ? Math.round(watchSec / videos.length) : 0,
      likes,
      comments,
      shares,
      postsCount: userPosts.length,
      ageDays: daysSince(selectedUser.createdAt),
      paidSum: prevPayments.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0),
      pendingSum: prevPayments.filter((p) => p.status === 'pending' || p.status === 'approved').reduce((s, p) => s + p.amount, 0),
    };
  }, [selectedUser, publicProfilesMap, pointsMap, posts, payments]);

  const handleCreatePayment = async (targetStatus: ManualPaymentStatus) => {
    setFeedback(null);
    if (!selectedUser) {
      setFeedback({ type: 'error', text: 'Select a creator first.' });
      return;
    }
    const amt = Number(amountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFeedback({ type: 'error', text: 'Manually enter a valid payment amount greater than 0.' });
      return;
    }
    if (targetStatus === 'paid' && !paymentReference.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter the actual transfer reference/receipt ID before marking a payment as Paid.',
      });
      return;
    }

    const txId = generateManualTxId();
    const pub = publicProfilesMap.get(selectedUser.uid);
    setBusy(true);
    try {
      const payRef = doc(db, 'manual_payments', txId);
      const walletRef = doc(db, 'creator_wallets', selectedUser.uid);

      const payload: Omit<ManualPaymentRecord, 'id'> = {
        transactionId: txId,
        userId: selectedUser.uid,
        userName: selectedUser.fullName,
        username: pub?.handle || selectedUser.uid.slice(0, 8),
        amount: amt,
        currency,
        reason,
        periodLabel: periodLabel.trim().slice(0, 60) || 'Manual Reward',
        paymentMethod,
        paymentReference: paymentReference.trim().slice(0, 100),
        receiptNote: receiptNote.trim().slice(0, 240),
        ownerNotes: ownerNotes.trim().slice(0, 400),
        status: targetStatus,
        creditToWallet: creditWallet,
        createdBy: ownerEmail,
        approvedBy: targetStatus === 'approved' || targetStatus === 'paid' ? ownerEmail : '',
        paidBy: targetStatus === 'paid' ? ownerEmail : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...(targetStatus === 'paid' ? { paidAt: serverTimestamp() } : {}),
      };

      if (targetStatus === 'paid' && creditWallet) {
        await runTransaction(db, async (tx) => {
          const wSnap = await tx.get(walletRef);
          const cur = wSnap.exists() ? (wSnap.data() as CreatorWallet) : null;
          tx.set(payRef, payload);
          tx.set(walletRef, {
            uid: selectedUser.uid,
            currency,
            availableBalance: Number(cur?.availableBalance || 0) + amt,
            pendingBalance: Number(cur?.pendingBalance || 0),
            totalRewardsCredited: Number(cur?.totalRewardsCredited || 0) + amt,
            totalPaidOut: Number(cur?.totalPaidOut || 0),
            updatedBy: ownerEmail,
            updatedAt: serverTimestamp(),
          });
        });
      } else {
        await setDoc(payRef, payload);
      }

      await onLogAction(
        'manual_payment_create',
        'manual_payment',
        txId,
        `Created ${targetStatus} manual payment ${txId}: ${formatCurrencyAmount(amt, currency)} to ${selectedUser.fullName} (${reason}).`
      );
      setAmountInput('');
      setPaymentReference('');
      setReceiptNote('');
      setOwnerNotes('');
      setFeedback({
        type: 'success',
        text: `Manual payment ${txId} saved as "${targetStatus}" (${formatCurrencyAmount(amt, currency)}).`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `manual_payments/${txId}`);
      setFeedback({ type: 'error', text: 'Failed to save manual payment record.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTransitionPayment = async (p: ManualPaymentRecord, nextStatus: ManualPaymentStatus) => {
    if (p.status === 'paid') {
      setFeedback({ type: 'error', text: 'Completed (Paid) records are immutable and cannot be changed.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const payRef = doc(db, 'manual_payments', p.id);
      const walletRef = doc(db, 'creator_wallets', p.userId);
      if (nextStatus === 'paid' && p.creditToWallet !== false) {
        await runTransaction(db, async (tx) => {
          const livePay = await tx.get(payRef);
          if (!livePay.exists() || (livePay.data() as ManualPaymentRecord).status === 'paid') {
            throw new Error('ALREADY_PAID');
          }
          const wSnap = await tx.get(walletRef);
          const cur = wSnap.exists() ? (wSnap.data() as CreatorWallet) : null;
          tx.update(payRef, {
            status: 'paid',
            paidBy: ownerEmail,
            paidAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(walletRef, {
            uid: p.userId,
            currency: p.currency,
            availableBalance: Number(cur?.availableBalance || 0) + p.amount,
            pendingBalance: Number(cur?.pendingBalance || 0),
            totalRewardsCredited: Number(cur?.totalRewardsCredited || 0) + p.amount,
            totalPaidOut: Number(cur?.totalPaidOut || 0),
            updatedBy: ownerEmail,
            updatedAt: serverTimestamp(),
          });
        });
      } else {
        await updateDoc(payRef, {
          status: nextStatus,
          ...(nextStatus === 'approved' ? { approvedBy: ownerEmail } : {}),
          updatedAt: serverTimestamp(),
        });
      }
      await onLogAction(
        'manual_payment_transition',
        'manual_payment',
        p.id,
        `Updated manual payment ${p.transactionId} from ${p.status} → ${nextStatus}.`
      );
      setFeedback({ type: 'success', text: `Payment ${p.transactionId} marked ${nextStatus}.` });
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_PAID') {
        setFeedback({ type: 'error', text: 'This payment was already marked Paid.' });
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `manual_payments/${p.id}`);
        setFeedback({ type: 'error', text: 'Could not update payment status.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleWithdrawalTransition = async (req: WithdrawalRequest, nextStatus: WithdrawalStatus) => {
    if (req.status === 'paid' || req.status === 'rejected') {
      setFeedback({ type: 'error', text: 'Completed or rejected withdrawals cannot be processed twice.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    const reqRef = doc(db, 'withdrawal_requests', req.id);
    const walletRef = doc(db, 'creator_wallets', req.userId);
    const note = (wNotes[req.id] || '').trim().slice(0, 240);
    const ref = (wRefs[req.id] || req.paymentReference || '').trim().slice(0, 100);

    try {
      await runTransaction(db, async (tx) => {
        const liveReqSnap = await tx.get(reqRef);
        if (!liveReqSnap.exists()) throw new Error('NOT_FOUND');
        const liveReq = liveReqSnap.data() as WithdrawalRequest;
        if (liveReq.status === 'paid' || liveReq.status === 'rejected') {
          throw new Error('ALREADY_FINALIZED');
        }

        const wSnap = await tx.get(walletRef);
        const wallet = wSnap.exists() ? (wSnap.data() as CreatorWallet) : null;
        const curAvail = Number(wallet?.availableBalance || 0);
        const curPending = Number(wallet?.pendingBalance || 0);
        const curPaidOut = Number(wallet?.totalPaidOut || 0);

        const wasReserved = ['approved', 'processing'].includes(liveReq.status);

        if ((nextStatus === 'approved' || nextStatus === 'processing') && !wasReserved) {
          if (curAvail < liveReq.amount) throw new Error('INSUFFICIENT_BALANCE');
          tx.set(walletRef, {
            uid: liveReq.userId,
            currency: liveReq.currency,
            availableBalance: curAvail - liveReq.amount,
            pendingBalance: curPending + liveReq.amount,
            totalRewardsCredited: Number(wallet?.totalRewardsCredited || 0),
            totalPaidOut: curPaidOut,
            updatedBy: ownerEmail,
            updatedAt: serverTimestamp(),
          });
        } else if (nextStatus === 'paid') {
          if (!wasReserved && curAvail < liveReq.amount) throw new Error('INSUFFICIENT_BALANCE');
          tx.set(walletRef, {
            uid: liveReq.userId,
            currency: liveReq.currency,
            availableBalance: wasReserved ? curAvail : curAvail - liveReq.amount,
            pendingBalance: wasReserved ? Math.max(0, curPending - liveReq.amount) : curPending,
            totalRewardsCredited: Number(wallet?.totalRewardsCredited || 0),
            totalPaidOut: curPaidOut + liveReq.amount,
            updatedBy: ownerEmail,
            updatedAt: serverTimestamp(),
          });
        } else if (nextStatus === 'rejected' && wasReserved) {
          tx.set(walletRef, {
            uid: liveReq.userId,
            currency: liveReq.currency,
            availableBalance: curAvail + liveReq.amount,
            pendingBalance: Math.max(0, curPending - liveReq.amount),
            totalRewardsCredited: Number(wallet?.totalRewardsCredited || 0),
            totalPaidOut: curPaidOut,
            updatedBy: ownerEmail,
            updatedAt: serverTimestamp(),
          });
        }

        tx.update(reqRef, {
          status: nextStatus,
          adminNote: note,
          paymentReference: ref,
          reviewedBy: ownerEmail,
          updatedAt: serverTimestamp(),
        });
      });

      await onLogAction(
        'withdrawal_transition',
        'withdrawal_request',
        req.id,
        `Withdrawal ${req.id} (${formatCurrencyAmount(req.amount, req.currency)}) → ${nextStatus} for ${req.userName}.`
      );
      setFeedback({ type: 'success', text: `Withdrawal marked "${nextStatus}".` });
    } catch (err) {
      const m = err instanceof Error ? err.message : '';
      if (m === 'INSUFFICIENT_BALANCE') {
        setFeedback({ type: 'error', text: 'Insufficient creator wallet balance for this withdrawal.' });
      } else if (m === 'ALREADY_FINALIZED') {
        setFeedback({ type: 'error', text: 'Withdrawal was already finalized and cannot be processed twice.' });
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `withdrawal_requests/${req.id}`);
        setFeedback({ type: 'error', text: 'Could not update withdrawal request.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return payments.filter((p) => {
      if (historyFilter !== 'all' && p.status !== historyFilter) return false;
      if (!q) return true;
      return (
        p.userName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.transactionId.toLowerCase().includes(q) ||
        p.periodLabel.toLowerCase().includes(q)
      );
    });
  }, [payments, historyFilter, historySearch]);

  const handleExportCsv = () => {
    exportRowsToCsv(
      `cashbook-manual-payments-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Transaction ID', 'Creator', 'Username', 'User ID', 'Amount', 'Currency', 'Reason', 'Period', 'Method', 'Reference', 'Status', 'Owner Notes'],
      filteredHistory.map((p) => [
        p.transactionId,
        p.userName,
        p.username,
        p.userId,
        p.amount,
        p.currency,
        p.reason,
        p.periodLabel,
        p.paymentMethod,
        p.paymentReference,
        p.status,
        p.ownerNotes || '',
      ])
    );
  };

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

      {/* Owner Manual Payment Management */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#BAE6FD]/14">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 border border-[#7DD3FC]/30 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5 text-[#7DD3FC]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#111318] dark:text-white">
                Owner Payment Management (100% Manual Control)
              </h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Inspect a creator&apos;s real stats below and manually enter the exact reward amount you decide. Zero automatic payout formulas are ever applied.
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#0E8FA8]/10 border border-[#0E8FA8]/20 px-4 py-2.5 flex items-center gap-2 text-xs text-[#424B5A] dark:text-[#CBD5E1]">
          <ShieldAlert className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0" />
          <span>
            <strong className="text-[#111318] dark:text-white">Drafts</strong> never modify creator wallets. <strong className="text-[#111318] dark:text-white">Approved</strong> does not mark money transferred. <strong className="text-[#111318] dark:text-white">Paid</strong> is permanent &amp; immutable.
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* User Selector + Stats Evaluation Card */}
          <div className="lg:col-span-5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-2.5" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search user by name, @handle, email, or ID..."
                className="glass-input w-full rounded-xl pl-9 pr-3 py-2 text-xs"
              />
            </div>

            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="glass-input w-full rounded-xl px-3 py-2 text-xs"
            >
              <option value="">Select a creator to evaluate...</option>
              {filteredUsers.map((u) => (
                <option key={u.uid} value={u.uid}>
                  {u.fullName} ({u.email})
                </option>
              ))}
            </select>

            {selectedUser && selectedStats && (
              <div className="glass-card rounded-xl p-4 space-y-2 text-xs">
                <p className="font-bold text-[#111318] dark:text-white text-sm">
                  {selectedUser.fullName}{' '}
                  <span className="font-mono text-[11px] text-[#7DD3FC]">@{selectedStats.handle}</span>
                </p>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-[#CBD5E1] pt-1">
                  <span>Followers: <strong className="text-[#111318] dark:text-white">{selectedStats.followers}</strong></span>
                  <span>Points: <strong className="text-[#7DD3FC]">{selectedStats.points}</strong></span>
                  <span>Qualified Views: <strong className="text-[#111318] dark:text-white">{selectedStats.views}</strong></span>
                  <span>Watch Time: <strong className="text-[#111318] dark:text-white">{formatWatchTime(selectedStats.watchSec)}</strong></span>
                  <span>Likes / Com / Shr: <strong className="text-[#111318] dark:text-white">{selectedStats.likes}/{selectedStats.comments}/{selectedStats.shares}</strong></span>
                  <span>Posts / Age: <strong className="text-[#111318] dark:text-white">{selectedStats.postsCount} / {selectedStats.ageDays}d</strong></span>
                  <span>Paid Previously: <strong className="text-emerald-300">{selectedStats.paidSum}</strong></span>
                  <span>Pending: <strong className="text-amber-200">{selectedStats.pendingSum}</strong></span>
                </div>
                <p className="text-[10px] text-[#94A3B8] pt-1 border-t border-[#BAE6FD]/12">
                  Statistics are strictly for your evaluation. You decide the final amount.
                </p>
              </div>
            )}
          </div>

          {/* Manual Payment Entry Form */}
          <div className="lg:col-span-7 glass-card rounded-xl p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-[#CBD5E1] mb-1">Amount (Manual Entry) *</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="Enter exact amount"
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#CBD5E1] mb-1">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as 'PKR' | 'USD')}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  <option value="PKR">PKR</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#CBD5E1] mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as ManualPaymentMethod)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  {METHODS.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#CBD5E1] mb-1">Payment Reason</label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value as ManualPaymentReason)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs"
                >
                  {REASONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#CBD5E1] mb-1">Payment Period</label>
                <input
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Transfer reference / receipt ID (required for Paid)"
                className="glass-input rounded-xl px-3 py-2 text-xs font-mono"
              />
              <input
                type="text"
                value={ownerNotes}
                onChange={(e) => setOwnerNotes(e.target.value)}
                placeholder="Optional owner notes..."
                className="glass-input rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={creditWallet}
                onChange={(e) => setCreditWallet(e.target.checked)}
                className="w-4 h-4 accent-[#38BDF8]"
              />
              <span>Credit creator wallet balance when marked as Paid</span>
            </label>

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" disabled={busy} onClick={() => void handleCreatePayment('draft')} className="glass-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer">
                Save as Draft
              </button>
              <button type="button" disabled={busy} onClick={() => void handleCreatePayment('approved')} className="px-3.5 py-2 rounded-xl bg-sky-500/20 border border-sky-400/40 text-sky-200 text-xs font-semibold cursor-pointer">
                Approve Payment
              </button>
              <button type="button" disabled={busy} onClick={() => void handleCreatePayment('paid')} className="glass-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer">
                Mark as Paid
              </button>
              <button type="button" disabled={busy} onClick={() => void handleCreatePayment('rejected')} className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold cursor-pointer">
                Reject
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Complete Manual Payment History + CSV Export */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold text-[#111318] dark:text-white">Owner Payment History (Immutable Completed Records)</h3>
          <button
            type="button"
            onClick={handleExportCsv}
            className="glass-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search creator, TX ID, period..."
            className="glass-input rounded-xl px-3 py-1.5 text-xs flex-1 min-w-[200px]"
          />
          {(['all', 'draft', 'pending', 'approved', 'paid', 'rejected', 'cancelled'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setHistoryFilter(s)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                historyFilter === s ? 'glass-btn-primary' : 'glass-btn-secondary'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#BAE6FD]/12 text-[#94A3B8]">
                <th className="py-2 pr-3">TX ID</th>
                <th className="py-2 pr-3">Creator</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Reason / Period</th>
                <th className="py-2 pr-3">Method / Ref</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#BAE6FD]/10">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#94A3B8]">No payment records yet.</td>
                </tr>
              ) : (
                filteredHistory.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-[#7DD3FC]">{p.transactionId}</td>
                    <td className="py-2.5 pr-3 text-[#111318] dark:text-white font-medium">{p.userName}</td>
                    <td className="py-2.5 pr-3 font-mono font-bold text-[#111318] dark:text-white">{formatCurrencyAmount(p.amount, p.currency)}</td>
                    <td className="py-2.5 pr-3 text-[#CBD5E1]">{p.reason}<br /><span className="text-[10px] text-[#94A3B8]">{p.periodLabel}</span></td>
                    <td className="py-2.5 pr-3 text-[#94A3B8] font-mono text-[11px]">{p.paymentMethod}<br />{p.paymentReference || '—'}</td>
                    <td className="py-2.5 pr-3 uppercase font-bold text-[10px] text-[#BAE6FD]">{p.status}</td>
                    <td className="py-2.5">
                      {p.status === 'paid' ? (
                        <span className="text-[10px] text-emerald-300 font-semibold">Immutable Paid</span>
                      ) : p.status === 'cancelled' || p.status === 'rejected' ? (
                        <span className="text-[10px] text-[#94A3B8]">Closed</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {p.status !== 'approved' && (
                            <button type="button" onClick={() => void handleTransitionPayment(p, 'approved')} className="px-2 py-1 rounded bg-sky-500/20 text-sky-200 text-[10px] cursor-pointer">
                              Approve
                            </button>
                          )}
                          <button type="button" onClick={() => void handleTransitionPayment(p, 'paid')} className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-200 text-[10px] cursor-pointer">
                            Mark Paid
                          </button>
                          <button type="button" onClick={() => void handleTransitionPayment(p, 'cancelled')} className="px-2 py-1 rounded bg-rose-500/20 text-rose-200 text-[10px] cursor-pointer">
                            Cancel
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Withdrawal Requests Queue */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <h3 className="font-display text-base font-bold text-[#111318] dark:text-white">
          Creator Withdrawal Requests (Atomic Balance Reservation)
        </h3>
        {withdrawals.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No withdrawal requests submitted yet.</p>
        ) : (
          <div className="space-y-3">
            {withdrawals.map((req) => (
              <div key={req.id} className="glass-card rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-[#111318] dark:text-white">
                      {req.userName} · <span className="font-mono text-[#7DD3FC]">{formatCurrencyAmount(req.amount, req.currency)}</span>
                    </p>
                    <p className="text-[11px] font-mono text-[#94A3B8]">
                      {req.method} · {req.accountTitle} · {req.accountNumber} {req.bankNameOrIban ? `· ${req.bankNameOrIban}` : ''}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#11284B] text-[10px] font-bold uppercase text-[#BAE6FD]">
                    {req.status.replace('_', ' ')}
                  </span>
                </div>

                {req.status !== 'paid' && req.status !== 'rejected' && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={wRefs[req.id] ?? req.paymentReference ?? ''}
                      onChange={(e) => setWRefs((p) => ({ ...p, [req.id]: e.target.value }))}
                      placeholder="Transfer reference (for Paid)"
                      className="glass-input rounded-xl px-3 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={wNotes[req.id] ?? req.adminNote ?? ''}
                      onChange={(e) => setWNotes((p) => ({ ...p, [req.id]: e.target.value }))}
                      placeholder="Owner note..."
                      className="glass-input flex-1 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={busy} onClick={() => void handleWithdrawalTransition(req, 'under_review')} className="glass-btn-secondary px-2.5 py-1 rounded-lg text-[11px] cursor-pointer">Review</button>
                      <button type="button" disabled={busy} onClick={() => void handleWithdrawalTransition(req, 'approved')} className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-200 text-[11px] font-semibold cursor-pointer">Approve</button>
                      <button type="button" disabled={busy} onClick={() => void handleWithdrawalTransition(req, 'processing')} className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200 text-[11px] font-semibold cursor-pointer">Processing</button>
                      <button type="button" disabled={busy} onClick={() => void handleWithdrawalTransition(req, 'paid')} className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <CheckCircle2 className="w-3 h-3" /> Paid
                      </button>
                      <button type="button" disabled={busy} onClick={() => void handleWithdrawalTransition(req, 'rejected')} className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <XCircle className="w-3 h-3" /> Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
