import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { CheckCircle2, Clock, Sparkles, XCircle, Ban, HelpCircle } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { DEFAULT_MONETIZATION_CONFIG } from '../lib/monetization';
import type {
  MonetizationApplication,
  MonetizationConfig,
  MonetizationStatus,
  UserProfile,
} from '../types';

interface MonetizationAdminPanelProps {
  ownerEmail: string;
  users: UserProfile[];
  onLogAction: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
  onInspectUser: (user: UserProfile) => void;
}

export function MonetizationAdminPanel({
  ownerEmail,
  users,
  onLogAction,
  onInspectUser,
}: MonetizationAdminPanelProps) {
  const [config, setConfig] = useState<MonetizationConfig>(DEFAULT_MONETIZATION_CONFIG);
  const [applications, setApplications] = useState<MonetizationApplication[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | MonetizationStatus>('all');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [savingCfg, setSavingCfg] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const u1 = onSnapshot(doc(db, 'monetization_config', 'global'), (s) => {
      if (s.exists()) setConfig({ ...DEFAULT_MONETIZATION_CONFIG, ...(s.data() as Partial<MonetizationConfig>) });
    }, () => {});
    const u2 = onSnapshot(query(collection(db, 'monetization_applications'), limit(100)), (s) => {
      setApplications(
        s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MonetizationApplication, 'id'>) }))
      );
    }, () => {});
    return () => {
      u1();
      u2();
    };
  }, []);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    setFeedback(null);
    try {
      await setDoc(doc(db, 'monetization_config', 'global'), {
        ...config,
        minFollowers: Math.max(0, Math.round(Number(config.minFollowers) || 0)),
        minAccountAgeDays: Math.max(0, Math.round(Number(config.minAccountAgeDays) || 0)),
        minQualifiedViews30d: Math.max(0, Math.round(Number(config.minQualifiedViews30d) || 0)),
        minEngagementPoints30d: Math.max(0, Math.round(Number(config.minEngagementPoints30d) || 0)),
        minOriginalPosts30d: Math.max(0, Math.round(Number(config.minOriginalPosts30d) || 0)),
        likePoints: Math.max(1, Math.min(10, Math.round(Number(config.likePoints) || 1))),
        commentPoints: Math.max(1, Math.min(10, Math.round(Number(config.commentPoints) || 2))),
        sharePoints: Math.max(1, Math.min(10, Math.round(Number(config.sharePoints) || 3))),
        updatedBy: ownerEmail,
        updatedAt: serverTimestamp(),
      });
      await onLogAction(
        'update_monetization_config',
        'monetization_config',
        'global',
        `Updated eligibility thresholds: ${config.minFollowers} followers, ${config.minAccountAgeDays}d age, ${config.minQualifiedViews30d} views, ${config.minEngagementPoints30d} pts.`
      );
      setFeedback({ type: 'success', text: 'Monetization eligibility requirements saved and synced live.' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'monetization_config/global');
      setFeedback({ type: 'error', text: 'Failed to save eligibility config.' });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleDecision = async (app: MonetizationApplication, status: MonetizationStatus) => {
    setBusyUid(app.id);
    setFeedback(null);
    const reason = (reasons[app.id] || '').trim().slice(0, 300);
    try {
      await updateDoc(doc(db, 'monetization_applications', app.id), {
        status,
        adminReason: reason,
        reviewedBy: ownerEmail,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', app.userId), {
        monetizationStatus: status,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await onLogAction(
        'monetization_decision',
        'monetization_application',
        app.userId,
        `Set monetization status "${status}" for ${app.userName}. ${reason ? `Reason: ${reason}` : ''}`
      );
      setFeedback({ type: 'success', text: `${app.userName} updated to "${status}".` });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `monetization_applications/${app.id}`);
      setFeedback({ type: 'error', text: 'Failed to update application status.' });
    } finally {
      setBusyUid(null);
    }
  };

  const counts = {
    total: applications.length,
    pending: applications.filter((a) => a.status === 'pending' || a.status === 'needs_info').length,
    approved: applications.filter((a) => a.status === 'approved').length,
    rejected: applications.filter((a) => a.status === 'rejected').length,
    suspended: applications.filter((a) => a.status === 'suspended').length,
  };

  const filtered = applications.filter((a) => statusFilter === 'all' || a.status === statusFilter);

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

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Applications', val: counts.total },
          { label: 'Pending / Info', val: counts.pending },
          { label: 'Approved Creators', val: counts.approved },
          { label: 'Rejected', val: counts.rejected },
          { label: 'Suspended', val: counts.suspended },
        ].map((k) => (
          <div key={k.label} className="glass-card rounded-xl p-4">
            <p className="text-[11px] text-[#94A3B8]">{k.label}</p>
            <p className="font-mono text-2xl font-bold text-[#111318] dark:text-white mt-1">{k.val}</p>
          </div>
        ))}
      </div>

      {/* Configurable Eligibility Requirements */}
      <form onSubmit={handleSaveConfig} className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#BAE6FD]/12">
          <Sparkles className="w-5 h-5 text-[#7DD3FC]" />
          <h3 className="font-display text-base font-bold text-[#111318] dark:text-white">
            Configurable Monetization Eligibility &amp; Points Weights
          </h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { key: 'minFollowers', label: 'Min Followers' },
            { key: 'minAccountAgeDays', label: 'Min Account Age (days)' },
            { key: 'minQualifiedViews30d', label: 'Min Qualified Views (30d)' },
            { key: 'minEngagementPoints30d', label: 'Min Points (30d)' },
            { key: 'minOriginalPosts30d', label: 'Min Original Posts (30d)' },
            { key: 'likePoints', label: 'Points per Like' },
            { key: 'commentPoints', label: 'Points per Comment' },
            { key: 'sharePoints', label: 'Points per Share' },
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-[11px] text-[#CBD5E1] mb-1">{f.label}</label>
              <input
                type="number"
                min={0}
                value={Number(config[f.key as keyof MonetizationConfig] ?? 0)}
                onChange={(e) => setConfig((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono"
              />
            </div>
          ))}
        </div>
        <button
          type="submit"
          disabled={savingCfg}
          className="glass-btn-primary px-5 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-50"
        >
          {savingCfg ? 'Saving...' : 'Save Requirements'}
        </button>
      </form>

      {/* Applications Queue */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#111318] dark:text-white">Manual Monetization Applications</h3>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'pending', 'needs_info', 'approved', 'rejected', 'suspended'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                  statusFilter === s ? 'glass-btn-primary' : 'glass-btn-secondary'
                }`}
              >
                {s.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No applications matching this filter yet.</p>
        ) : (
          <div className="space-y-3">
            {filtered.map((app) => {
              const matchedUser = users.find((u) => u.uid === app.userId);
              return (
                <div key={app.id} className="glass-card rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#111318] dark:text-white">
                        {app.userName} <span className="font-mono text-xs text-[#7DD3FC]">@{app.username}</span>
                      </p>
                      <p className="text-[11px] font-mono text-[#94A3B8]">
                        {app.snapshotFollowers} followers · {app.snapshotViews30d} views(30d) · {app.snapshotPoints30d} pts(30d) · {app.snapshotPosts30d} posts · {app.snapshotAccountAgeDays}d age
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {matchedUser && (
                        <button
                          type="button"
                          onClick={() => onInspectUser(matchedUser)}
                          className="glass-btn-secondary px-3 py-1 rounded-lg text-xs cursor-pointer"
                        >
                          Inspect Analytics
                        </button>
                      )}
                      <span className="px-2.5 py-1 rounded-lg bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] border border-[#0E8FA8]/15 text-[10px] font-bold uppercase">
                        {app.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>
                  {app.applicantNote && (
                    <p className="text-xs text-[#424B5A] dark:text-[#CBD5E1] bg-[#F4F7FA] dark:bg-white/5 border border-black/[0.05] dark:border-white/10 rounded-lg p-2.5">
                      Applicant note: {app.applicantNote}
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={reasons[app.id] ?? app.adminReason ?? ''}
                      onChange={(e) => setReasons((p) => ({ ...p, [app.id]: e.target.value }))}
                      placeholder="Decision reason / note..."
                      className="glass-input flex-1 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={busyUid === app.id} onClick={() => void handleDecision(app, 'approved')} className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button type="button" disabled={busyUid === app.id} onClick={() => void handleDecision(app, 'needs_info')} className="px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/35 text-sky-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <HelpCircle className="w-3.5 h-3.5" /> Request Info
                      </button>
                      <button type="button" disabled={busyUid === app.id} onClick={() => void handleDecision(app, 'rejected')} className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/35 text-rose-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button type="button" disabled={busyUid === app.id} onClick={() => void handleDecision(app, 'suspended')} className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/35 text-amber-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                        <Ban className="w-3.5 h-3.5" /> Suspend
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="text-[11px] text-[#94A3B8] flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#7DD3FC]" />
          Eligibility never guarantees monetization approval — every decision is controlled manually by the Owner.
        </div>
      </div>
    </div>
  );
}
