import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  increment,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import type { MonetizationConfig, PointsEventType } from '../types';

export const DEFAULT_MONETIZATION_CONFIG: MonetizationConfig = {
  minFollowers: 1000,
  minAccountAgeDays: 30,
  minQualifiedViews30d: 10000,
  minEngagementPoints30d: 500,
  minOriginalPosts30d: 5,
  requireNoViolations: true,
  likePoints: 1,
  commentPoints: 2,
  sharePoints: 3,
  updatedBy: 'xxfurqan369@gmail.com',
};

export function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const t = new Date(val).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  return 0;
}

export function daysSince(val: unknown): number {
  const ms = toMillis(val);
  if (!ms) return 0;
  return Math.max(0, Math.floor((Date.now() - ms) / (1000 * 60 * 60 * 24)));
}

export function formatWatchTime(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function friendRequestDocId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export function followDocId(followerId: string, followingId: string): string {
  return `${followerId}_${followingId}`;
}

export function generateManualTxId(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CB-PAY-${stamp}-${rand}`;
}

export function formatCurrencyAmount(amount: number, currency: 'PKR' | 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(safe);
  }
  return `PKR ${new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 }).format(safe)}`;
}

/**
 * Neutralizes spreadsheet formula-injection characters before writing CSV cells.
 */
function sanitizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Awards engagement points with deterministic ledger IDs so duplicate likes/comments/shares
 * cannot inflate creator points. Non-blocking on failure.
 */
export async function recordOrganicPointsEvent(params: {
  recipientUid: string;
  actorUid: string;
  relatedPostId: string;
  eventType: Exclude<PointsEventType, 'manual_adjustment'>;
  deterministicEventId: string;
  pointsAwarded: number;
}): Promise<void> {
  if (!params.recipientUid || !params.actorUid) return;
  if (params.recipientUid === params.actorUid) return; // no self-engagement farming

  const ledgerRef = doc(db, 'points_ledger', params.deterministicEventId);
  const summaryRef = doc(db, 'user_points', params.recipientUid);

  try {
    await runTransaction(db, async (tx) => {
      const existingLedger = await tx.get(ledgerRef);
      if (existingLedger.exists()) return; // already awarded — prevents duplicate spam!

      const summarySnap = await tx.get(summaryRef);
      const prevTotal = summarySnap.exists()
        ? Number((summarySnap.data() as { totalPoints?: number }).totalPoints || 0)
        : 0;
      const prevLikes = summarySnap.exists()
        ? Number((summarySnap.data() as { likesPoints?: number }).likesPoints || 0)
        : 0;
      const prevComments = summarySnap.exists()
        ? Number((summarySnap.data() as { commentsPoints?: number }).commentsPoints || 0)
        : 0;
      const prevShares = summarySnap.exists()
        ? Number((summarySnap.data() as { sharesPoints?: number }).sharesPoints || 0)
        : 0;
      const prevManual = summarySnap.exists()
        ? Number((summarySnap.data() as { manualAdjustmentPoints?: number }).manualAdjustmentPoints || 0)
        : 0;

      const delta = Math.max(1, Math.min(10, Math.round(params.pointsAwarded)));

      tx.set(ledgerRef, {
        userId: params.recipientUid,
        actorUid: params.actorUid,
        relatedPostId: params.relatedPostId,
        eventType: params.eventType,
        pointsAwarded: delta,
        validationStatus: 'verified',
        createdAt: serverTimestamp(),
      });

      tx.set(summaryRef, {
        uid: params.recipientUid,
        totalPoints: prevTotal + delta,
        likesPoints: prevLikes + (params.eventType === 'like_received' ? delta : 0),
        commentsPoints: prevComments + (params.eventType === 'comment_received' ? delta : 0),
        sharesPoints: prevShares + (params.eventType === 'share_received' ? delta : 0),
        manualAdjustmentPoints: prevManual,
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-blocking: social action succeeds even if ledger write is rate/rule-skipped
  }
}

/**
 * Automatically follows the official Cashbook owner account upon registration.
 * Users can unfollow anytime from their feed, profile, or Following list.
 */
export async function autoFollowOfficialOwner(newUserUid: string, newUserName: string): Promise<boolean> {
  if (!newUserUid) return false;
  try {
    const siteSnap = await getDoc(doc(db, 'site_settings', 'global'));
    if (!siteSnap.exists()) return false;
    const ownerUid = (siteSnap.data() as { officialOwnerUid?: string }).officialOwnerUid || '';
    if (!ownerUid || ownerUid === newUserUid) return false;

    const ownerProfileSnap = await getDoc(doc(db, 'public_profiles', ownerUid));
    if (!ownerProfileSnap.exists()) return false;

    const fId = followDocId(newUserUid, ownerUid);
    const fRef = doc(db, 'user_follows', fId);
    const existingFollow = await getDoc(fRef);
    if (existingFollow.exists()) return true;

    await setDoc(fRef, {
      followerId: newUserUid,
      followingId: ownerUid,
      createdAt: serverTimestamp(),
    });

    // Update counts best-effort
    await Promise.allSettled([
      setDoc(
        doc(db, 'public_profiles', ownerUid),
        { followersCount: increment(1), updatedAt: serverTimestamp() },
        { merge: true }
      ),
      setDoc(
        doc(db, 'notifications', `welcome_follow_${newUserUid}`),
        {
          userId: newUserUid,
          title: 'Following Official Cashbook',
          message: `Welcome ${newUserName}! You are automatically following the official Cashbook owner account for platform updates. You can unfollow anytime.`,
          type: 'social',
          read: false,
          createdAt: serverTimestamp(),
        }
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}
