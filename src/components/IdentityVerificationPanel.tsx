import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { doc, onSnapshot, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import {
  Camera,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  Upload,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile } from '../lib/media';
import type { IdentityVerificationRecord, IdentityVerificationStatus, UserProfile } from '../types';

interface IdentityVerificationPanelProps {
  profile: UserProfile;
  onStatusChanged?: (status: IdentityVerificationStatus) => void;
}

const DISCLOSURE_VERSION = '2026-12-v1';

export function IdentityVerificationPanel({
  profile,
  onStatusChanged,
}: IdentityVerificationPanelProps) {
  const [record, setRecord] = useState<IdentityVerificationRecord | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [capturedPreview, setCapturedPreview] = useState('');
  const [method, setMethod] = useState<'consent_camera_capture' | 'consent_selfie_upload'>(
    'consent_selfie_upload'
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'identity_verifications', profile.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as IdentityVerificationRecord;
          setRecord(data);
        } else {
          setRecord(null);
        }
      },
      (err) => {
        console.error('identity_verifications listener:', err);
      }
    );
    return () => unsub();
  }, [profile.uid]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const handleStartCamera = async () => {
    setCameraError('');
    setFeedback(null);
    if (!consentChecked) {
      setCameraError('Please check the explicit consent box before opening the camera.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera is unavailable in this browser. Please upload a clear selfie photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      setCameraError('Camera access was blocked or unavailable. You can upload a verification selfie instead.');
    }
  };

  const handleCaptureSnapshot = () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const w = Math.min(640, video.videoWidth || 640);
    const h = Math.min(480, video.videoHeight || 480);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    setCapturedPreview(dataUrl);
    setMethod('consent_camera_capture');
    stopCamera();
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    if (!consentChecked) {
      setFeedback({
        type: 'error',
        text: 'Please read and check the explicit consent box before selecting a verification image.',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    try {
      const dataUrl = await compressImageFile(file, 640, 640, 180000);
      setCapturedPreview(dataUrl);
      setMethod('consent_selfie_upload');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not process image.',
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    setFeedback(null);
    if (!consentChecked) {
      setFeedback({ type: 'error', text: 'Explicit consent is required before submitting.' });
      return;
    }
    if (!capturedPreview) {
      setFeedback({
        type: 'error',
        text: 'Capture a live photo or upload a selfie verification image first.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const deleteDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await setDoc(doc(db, 'identity_verifications', profile.uid), {
        uid: profile.uid,
        fullName: profile.fullName,
        email: profile.email,
        consentGiven: true,
        consentTimestamp: new Date().toISOString(),
        purposeDisclosureVersion: DISCLOSURE_VERSION,
        verificationMethod: method,
        verificationImageDataUrl: capturedPreview,
        status: 'pending_review',
        scheduledDeleteAt: deleteDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', profile.uid), {
        identityVerificationStatus: 'pending_review',
        updatedAt: serverTimestamp(),
      });
      setCapturedPreview('');
      onStatusChanged?.('pending_review');
      setFeedback({
        type: 'success',
        text: 'Consent-based verification submitted privately for Owner review. It will never be shown as your profile picture or visible to other users.',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `identity_verifications/${profile.uid}`);
      setFeedback({ type: 'error', text: 'Failed to submit verification. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const status = record?.status || profile.identityVerificationStatus || 'not_submitted';

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#BAE6FD]/14">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 border border-[#7DD3FC]/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-[#7DD3FC]" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-[#111318] dark:text-white">
              Consent-Based Identity Verification
            </h3>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Protects Cashbook from duplicate accounts, fake profiles, and underage signups.
            </p>
          </div>
        </div>
        <span
          className={`px-3 py-1 rounded-xl text-xs font-bold shrink-0 inline-flex items-center gap-1.5 ${
            status === 'verified'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
              : status === 'pending_review'
              ? 'bg-amber-500/15 text-amber-200 border border-amber-400/30'
              : status === 'rejected'
              ? 'bg-rose-500/15 text-rose-200 border border-rose-400/30'
              : 'bg-[#11284B] text-[#BAE6FD] border border-[#7DD3FC]/25'
          }`}
        >
          {status === 'verified' && <CheckCircle2 className="w-3.5 h-3.5" />}
          {status === 'pending_review' && <Clock className="w-3.5 h-3.5" />}
          {status === 'rejected' && <XCircle className="w-3.5 h-3.5" />}
          {status === 'verified'
            ? 'Verified'
            : status === 'pending_review'
            ? 'Pending Review'
            : status === 'rejected'
            ? 'Needs Resubmission'
            : 'Not Submitted'}
        </span>
      </div>

      {/* Transparency & Privacy Notice */}
      <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#0E8FA8]/10 border border-[#0E8FA8]/20 p-4 space-y-2 text-xs text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
        <p className="font-semibold text-[#111318] dark:text-white flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#0E8FA8] dark:text-[#63C8DC]" />
          Privacy Guarantee &amp; Limited Access Disclosure
        </p>
        <ul className="space-y-1 list-disc pl-5 text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
          <li>Verification is strictly voluntary and never captured secretly. Camera access starts only after your explicit consent.</li>
          <li>Your verification photo is <strong className="text-[#111318] dark:text-[#E0F2FE]">never</strong> used as your profile picture and <strong className="text-[#111318] dark:text-[#E0F2FE]">never</strong> visible to other users.</li>
          <li>Only the authorized Cashbook Owner account has restricted review access. Production deployments are designed to pair a trusted KYC provider that returns a pass/fail token without retaining raw biometric images.</li>
          <li>Temporary submitted verification images carry a <strong className="text-[#111318] dark:text-[#E0F2FE]">30-day scheduled deletion date</strong> once reviewed.</li>
        </ul>
      </div>

      {record?.adminNote && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-100">
          <strong>Reviewer Note:</strong> {record.adminNote}
        </div>
      )}

      {status === 'verified' ? (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-4 flex items-center gap-3 text-xs text-emerald-200">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <div>
            Your identity verification is complete. You can continue using your own separate profile picture anytime.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#F7F9FC] dark:bg-white/5 border border-black/[0.06] dark:border-white/10 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="w-4 h-4 mt-0.5 accent-[#38BDF8] shrink-0"
            />
            <span className="text-xs text-[#CBD5E1] leading-relaxed">
              I give explicit consent to submit a facial verification photo solely for age and one-person-one-account confirmation on Cashbook. I understand only the authorized Owner can temporarily review it under restricted access with a 30-day deletion schedule.
            </span>
          </label>

          {cameraError && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 flex items-start gap-2 text-xs text-amber-100">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {cameraActive && (
            <div className="space-y-3 rounded-xl overflow-hidden bg-[#F4F7FA] dark:bg-[#171A20] p-3 border border-black/[0.08] dark:border-white/15">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full max-w-sm mx-auto rounded-lg"
              />
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  className="glass-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer"
                >
                  Capture Photo
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="glass-btn-secondary px-4 py-2 rounded-xl text-xs cursor-pointer"
                >
                  Cancel Camera
                </button>
              </div>
            </div>
          )}

          {capturedPreview && (
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl bg-[#F4F8FB] dark:bg-white/5 border border-[#0E8FA8]/20">
              <img
                src={capturedPreview}
                alt="Private verification preview"
                className="w-28 h-28 rounded-xl object-cover border border-[#BAE6FD]/25"
              />
              <div className="text-xs text-[#CBD5E1] space-y-2 flex-1">
                <p className="font-semibold text-[#111318] dark:text-white">Private preview ready (not public)</p>
                <p className="text-[11px] text-[#94A3B8]">
                  Submitting stores this separately in restricted verification records and keeps your chosen profile picture untouched.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="glass-btn-primary px-4 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'Submitting...' : 'Submit Private Verification'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCapturedPreview('')}
                    className="glass-btn-secondary px-3 py-2 rounded-xl text-xs cursor-pointer"
                  >
                    Retake / Remove
                  </button>
                </div>
              </div>
            </div>
          )}

          {!cameraActive && !capturedPreview && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleStartCamera}
                className="glass-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                Use Camera (With Consent)
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="glass-btn-secondary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Verification Selfie
              </button>
            </div>
          )}

          {record?.scheduledDeleteAt && status === 'pending_review' && (
            <p className="text-[11px] text-[#94A3B8]">
              Submitted under version <span className="font-mono">{record.purposeDisclosureVersion}</span> · Scheduled deletion by{' '}
              <span className="font-mono">{new Date(record.scheduledDeleteAt).toLocaleDateString('en-PK')}</span>.
            </p>
          )}
        </div>
      )}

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
    </div>
  );
}
