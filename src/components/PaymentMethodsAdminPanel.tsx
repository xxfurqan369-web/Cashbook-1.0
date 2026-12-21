import { useState, useRef, type ChangeEvent, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import {
  Building2,
  Edit3,
  Plus,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  Zap,
  CreditCard,
  CheckCircle2,
  Power,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { DEFAULT_PAYMENT_METHODS } from '../lib/seedData';
import { compressImageFile } from '../lib/media';
import { sanitizeImageUrl } from '../lib/validation';
import type { CustomPaymentMethod, PaymentMethodType } from '../types';

interface PaymentMethodsAdminPanelProps {
  paymentMethods: CustomPaymentMethod[];
  globalFreeze: boolean;
  adminEmail: string;
  isFromFirestore: boolean;
  onLogAction: (
    action: string,
    targetType: string,
    targetId: string,
    summary: string
  ) => Promise<void>;
  onNotify: (kind: 'success' | 'error', text: string) => void;
}

const TYPE_OPTIONS: { id: PaymentMethodType; label: string }[] = [
  { id: 'wallet', label: 'Mobile Wallet (JazzCash / Easypaisa / SadaPay / NayaPay)' },
  { id: 'bank', label: 'Bank Account (Meezan, HBL, UBL, MCB, Allied, Alfalah, etc.)' },
  { id: 'raast', label: 'Raast Instant Transfer' },
  { id: 'other', label: 'Other Payment Method' },
];

function slugifyId(raw: string): string {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return s || `method-${Date.now().toString(36)}`;
}

function typeBadgeLabel(t: PaymentMethodType): string {
  if (t === 'wallet') return 'Wallet';
  if (t === 'bank') return 'Bank';
  if (t === 'raast') return 'Raast';
  return 'Other';
}

function TypeIcon({ type }: { type: PaymentMethodType }) {
  if (type === 'bank') return <Building2 className="w-5 h-5 text-[#7DD3FC]" />;
  if (type === 'raast') return <Zap className="w-5 h-5 text-[#7DD3FC]" />;
  if (type === 'wallet') return <Smartphone className="w-5 h-5 text-[#7DD3FC]" />;
  return <CreditCard className="w-5 h-5 text-[#7DD3FC]" />;
}

export function PaymentMethodsAdminPanel({
  paymentMethods,
  globalFreeze,
  adminEmail,
  isFromFirestore,
  onLogAction,
  onNotify,
}: PaymentMethodsAdminPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<PaymentMethodType>('bank');
  const [logoUrl, setLogoUrl] = useState('');
  const [accountTitle, setAccountTitle] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [instructions, setInstructions] = useState('');
  const [sortOrder, setSortOrder] = useState('10');
  const [enabled, setEnabled] = useState(false);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const sortedMethods = [...paymentMethods].sort((a, b) => a.sortOrder - b.sortOrder);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setProviderType('bank');
    setLogoUrl('');
    setAccountTitle('');
    setAccountNumber('');
    setIban('');
    setBranchName('');
    setBranchCode('');
    setInstructions('');
    setSortOrder(String(sortedMethods.length + 1));
    setEnabled(false);
    setFormOpen(false);
  };

  const openCreate = () => {
    resetForm();
    setSortOrder(String(sortedMethods.length + 1));
    setFormOpen(true);
  };

  const openEdit = (m: CustomPaymentMethod) => {
    setEditingId(m.id);
    setName(m.name);
    setProviderType(m.providerType);
    setLogoUrl(m.logoUrl || '');
    setAccountTitle(m.accountTitle || '');
    setAccountNumber(m.accountNumber || '');
    setIban(m.iban || '');
    setBranchName(m.branchName || '');
    setBranchCode(m.branchCode || '');
    setInstructions(m.instructions || '');
    setSortOrder(String(m.sortOrder ?? 10));
    setEnabled(Boolean(m.enabled));
    setFormOpen(true);
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      for (const m of DEFAULT_PAYMENT_METHODS) {
        const ref = doc(db, 'payment_methods', m.id);
        batch.set(ref, {
          name: m.name,
          providerType: m.providerType,
          logoUrl: m.logoUrl,
          accountTitle: m.accountTitle,
          accountNumber: m.accountNumber,
          iban: m.iban,
          branchName: m.branchName,
          branchCode: m.branchCode,
          instructions: m.instructions,
          enabled: m.enabled,
          sortOrder: m.sortOrder,
          updatedBy: adminEmail,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await onLogAction(
        'seed_payment_methods',
        'payment_method',
        'defaults',
        `Initialized ${DEFAULT_PAYMENT_METHODS.length} default Pakistani payment methods.`
      );
      onNotify(
        'success',
        'Default payment providers initialized (JazzCash, Easypaisa, SadaPay, NayaPay, Raast, Bank Transfer).'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'payment_methods');
      onNotify('error', 'Failed to initialize default payment providers.');
    } finally {
      setSeeding(false);
    }
  };

  const handleLogoFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const compressed = await compressImageFile(file, 320, 320, 140000);
      setLogoUrl(compressed);
      onNotify('success', 'Bank/wallet logo attached and compressed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not process logo image.');
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      onNotify('error', 'Provider / Bank name must be between 2 and 80 characters.');
      return;
    }

    const safeLogo = logoUrl.trim()
      ? logoUrl.trim().startsWith('data:image/')
        ? logoUrl.trim()
        : sanitizeImageUrl(logoUrl.trim())
      : '';

    const parsedOrder = Math.max(0, Math.min(1000, Math.round(Number(sortOrder) || 0)));
    const targetId = editingId || `${slugifyId(trimmedName)}-${Date.now().toString(36).slice(-4)}`;

    const payload = {
      name: trimmedName,
      providerType,
      logoUrl: safeLogo,
      accountTitle: accountTitle.trim().slice(0, 120),
      accountNumber: accountNumber.trim().slice(0, 80),
      iban: iban.trim().toUpperCase().slice(0, 64),
      branchName: branchName.trim().slice(0, 120),
      branchCode: branchCode.trim().slice(0, 32),
      instructions: instructions.trim().slice(0, 800),
      enabled: Boolean(enabled),
      sortOrder: parsedOrder,
      updatedBy: adminEmail,
      updatedAt: serverTimestamp(),
    };

    setSaving(true);
    try {
      await setDoc(doc(db, 'payment_methods', targetId), payload);
      await onLogAction(
        editingId ? 'update_payment_method' : 'add_payment_method',
        'payment_method',
        targetId,
        `${editingId ? 'Updated' : 'Added'} payment method "${trimmedName}" (${enabled ? 'enabled' : 'disabled'}).`
      );
      onNotify(
        'success',
        `${editingId ? 'Updated' : 'Added'} "${trimmedName}". Public Prizes & Payment Instructions updated live.`
      );
      resetForm();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `payment_methods/${targetId}`);
      onNotify('error', 'Could not save payment method. Check field limits and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (m: CustomPaymentMethod) => {
    if (!isFromFirestore) {
      onNotify(
        'error',
        'Click "Initialize Default Providers" first so payment methods are saved in Firestore.'
      );
      return;
    }
    const nextEnabled = !m.enabled;
    try {
      await updateDoc(doc(db, 'payment_methods', m.id), {
        enabled: nextEnabled,
        updatedBy: adminEmail,
        updatedAt: serverTimestamp(),
      });
      await onLogAction(
        'toggle_payment_method',
        'payment_method',
        m.id,
        `${nextEnabled ? 'Enabled' : 'Disabled'} payment method "${m.name}".`
      );
      onNotify('success', `"${m.name}" is now ${nextEnabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `payment_methods/${m.id}`);
      onNotify('error', `Failed to update "${m.name}".`);
    }
  };

  const handleDelete = async (m: CustomPaymentMethod) => {
    if (!isFromFirestore) {
      onNotify('error', 'Initialize providers in Firestore before deleting.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'payment_methods', m.id));
      await onLogAction(
        'delete_payment_method',
        'payment_method',
        m.id,
        `Deleted payment method "${m.name}".`
      );
      setConfirmDeleteId(null);
      onNotify('success', `Deleted "${m.name}" from Cashbook payment methods.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `payment_methods/${m.id}`);
      onNotify('error', `Could not delete "${m.name}".`);
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#BAE6FD]/12">
        <div>
          <h2 className="font-display text-lg font-bold text-[#111318] dark:text-white flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[#7DD3FC]" />
            Bank Accounts &amp; Digital Wallet Methods
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1 max-w-2xl">
            Add any Pakistani bank or wallet (JazzCash, Easypaisa, SadaPay, NayaPay, Raast, Meezan, HBL, UBL, MCB, Allied, Bank Alfalah, etc.), upload logos, edit account/IBAN details, and toggle visibility live on the public Prizes page.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!isFromFirestore && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDefaults}
              className="glass-btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-[#7DD3FC]" />
              {seeding ? 'Initializing...' : 'Initialize Default Providers'}
            </button>
          )}
          <button
            type="button"
            onClick={openCreate}
            className="glass-btn-primary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Bank / Provider
          </button>
        </div>
      </div>

      {/* Security Notice */}
      <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#0E8FA8]/10 border border-[#0E8FA8]/20 px-4 py-3 flex items-start gap-2.5 text-xs text-[#424B5A] dark:text-[#CBD5E1]">
        <ShieldAlert className="w-4 h-4 text-[#0E8FA8] dark:text-[#63C8DC] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <span className="font-semibold text-[#111318] dark:text-white">Security Guard:</span> Never enter or store personal bank login passwords, ATM PINs, OTPs, or private merchant API keys in this form. Only store public receiving details (account title, number, IBAN, branch, and customer transfer instructions).
        </p>
      </div>

      {globalFreeze && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300/60 dark:border-amber-300/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-100">
          Global Payment Freeze is currently <strong>ON</strong> — even enabled methods will show as paused to customers until you unfreeze payments below.
        </div>
      )}

      {/* Add / Edit Form */}
      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-[#F7F9FC] dark:bg-[#171A20] border border-black/[0.08] dark:border-white/15 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#BAE6FD]/12">
            <h3 className="font-display text-sm font-bold text-[#111318] dark:text-white">
              {editingId ? 'Edit Payment Method' : 'Add New Bank Account or Payment Provider'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="w-8 h-8 rounded-lg hover:bg-[#11284B] text-[#94A3B8] hover:text-[#111318] dark:hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Bank / Provider Name *</label>
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Meezan Bank, JazzCash, HBL"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Provider Type *</label>
              <select
                value={providerType}
                onChange={(e) => setProviderType(e.target.value as PaymentMethodType)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white"
              >
                {TYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-white dark:bg-[#1B1E24] text-[#111318] dark:text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Display Order</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Account Title</label>
              <input
                type="text"
                maxLength={120}
                value={accountTitle}
                onChange={(e) => setAccountTitle(e.target.value)}
                placeholder="e.g. Cashbook Official"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Account Number / Wallet No.</label>
              <input
                type="text"
                maxLength={80}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="e.g. 03XX-XXXXXXX or 0102..."
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">IBAN (optional)</label>
              <input
                type="text"
                maxLength={64}
                value={iban}
                onChange={(e) => setIban(e.target.value)}
                placeholder="PK00 MEZN 0000 0000 0000 0000"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono uppercase text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Branch Name (optional)</label>
              <input
                type="text"
                maxLength={120}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="e.g. Main Branch, Swabi, KPK"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Branch Code (optional)</label>
              <input
                type="text"
                maxLength={32}
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value)}
                placeholder="e.g. 0412"
                className="glass-input w-full rounded-xl px-3 py-2 text-xs font-mono text-[#111318] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-[#CBD5E1] mb-1">Logo URL or Upload</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={logoUrl.startsWith('data:image/') ? '[Uploaded logo image]' : logoUrl}
                  readOnly={logoUrl.startsWith('data:image/')}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://... or upload"
                  className="glass-input flex-1 min-w-0 rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white"
                />
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleLogoFile}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingLogo}
                  onClick={() => logoInputRef.current?.click()}
                  className="glass-btn-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingLogo ? '...' : 'Logo'}
                </button>
              </div>
              {logoUrl && (
                <div className="mt-2 flex items-center gap-2">
                  <img
                    src={logoUrl}
                    alt="Preview"
                    className="w-8 h-8 rounded-lg object-cover border border-black/[0.08] dark:border-white/15 bg-white dark:bg-[#1B1E24]"
                  />
                  <button
                    type="button"
                    onClick={() => setLogoUrl('')}
                    className="text-[11px] text-[#94A3B8] hover:text-[#111318] dark:hover:text-white cursor-pointer"
                  >
                    Remove logo
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#CBD5E1] mb-1">
              Customer Payment Instructions (max 800 characters)
            </label>
            <textarea
              rows={3}
              maxLength={800}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Explain clearly how customers should transfer and share their reference screenshot via Cashbook Support..."
              className="glass-input w-full rounded-xl px-3 py-2 text-xs text-[#111318] dark:text-white resize-y"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-[#111318] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#38BDF8]"
              />
              <span>Enable this payment method publicly (still subject to Global Freeze)</span>
            </label>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={resetForm}
                className="glass-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="glass-btn-primary px-5 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Add Payment Method'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Existing Payment Methods Grid */}
      {sortedMethods.length === 0 ? (
        <div className="rounded-xl bg-[#F7F9FC] dark:bg-white/5 border border-black/[0.06] dark:border-white/10 p-8 text-center text-xs text-[#5E6673] dark:text-[#94A3B8]">
          No payment methods added yet. Click <strong>Initialize Default Providers</strong> or <strong>Add Bank / Provider</strong>.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {sortedMethods.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl bg-white/90 dark:bg-[#1B1E24]/90 border p-4 space-y-3 transition-colors ${
                m.enabled && !globalFreeze
                  ? 'border-[#0E8FA8]/35 shadow-sm'
                  : 'border-black/[0.07] dark:border-white/10 opacity-90'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  {m.logoUrl ? (
                    <img
                      src={m.logoUrl}
                      alt={m.name}
                      className="w-10 h-10 rounded-xl object-cover border border-black/[0.08] dark:border-white/15 bg-white dark:bg-[#1B1E24] shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20 flex items-center justify-center shrink-0">
                      <TypeIcon type={m.providerType} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h4 className="font-display text-sm font-bold text-[#111318] dark:text-white truncate">
                      {m.name}
                    </h4>
                    <p className="text-[11px] text-[#0E8FA8] dark:text-[#63C8DC] font-medium">
                      {typeBadgeLabel(m.providerType)} · Order #{m.sortOrder}
                    </p>
                  </div>
                </div>

                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                    m.enabled && !globalFreeze
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-400/30'
                      : m.enabled && globalFreeze
                      ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-400/30'
                      : 'bg-slate-100 text-[#5E6673] border border-slate-200 dark:bg-slate-500/15 dark:text-[#94A3B8] dark:border-white/10'
                  }`}
                >
                  {m.enabled && !globalFreeze ? 'Enabled' : m.enabled && globalFreeze ? 'Frozen' : 'Disabled'}
                </span>
              </div>

              <div className="space-y-1 text-xs text-[#424B5A] dark:text-[#CBD5E1] bg-[#F4F7FA] dark:bg-white/5 rounded-xl p-3 border border-black/[0.05] dark:border-white/10">
                <p className="truncate">
                  <span className="text-[#64748B]">Title: </span>
                  {m.accountTitle || '—'}
                </p>
                <p className="font-mono truncate">
                  <span className="text-[#64748B] font-sans">No: </span>
                  {m.accountNumber || '—'}
                </p>
                {m.iban && (
                  <p className="font-mono text-[11px] truncate text-[#BAE6FD]">
                    <span className="text-[#64748B] font-sans">IBAN: </span>
                    {m.iban}
                  </p>
                )}
                {(m.branchName || m.branchCode) && (
                  <p className="text-[11px] text-[#94A3B8] truncate">
                    {m.branchName}
                    {m.branchName && m.branchCode ? ' · ' : ''}
                    {m.branchCode ? `Code ${m.branchCode}` : ''}
                  </p>
                )}
              </div>

              {m.instructions && (
                <p className="text-[11px] text-[#94A3B8] leading-relaxed line-clamp-2">
                  {m.instructions}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleToggleEnabled(m)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    m.enabled
                      ? 'border-emerald-400/35 text-emerald-200 hover:bg-emerald-500/10'
                      : 'border-[#7DD3FC]/30 text-[#7DD3FC] hover:bg-[#38BDF8]/10'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  {m.enabled ? 'Disable' : 'Enable'}
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEdit(m)}
                    className="p-1.5 rounded-lg bg-[#11284B] hover:bg-[#1A3B6B] text-[#BAE6FD] cursor-pointer"
                    title="Edit payment method"
                    aria-label={`Edit ${m.name}`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>

                  {confirmDeleteId === m.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDelete(m)}
                        className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1.5 py-1 rounded-lg text-[10px] text-[#94A3B8] hover:text-[#111318] dark:hover:text-white cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(m.id)}
                      className="p-1.5 rounded-lg bg-[#11284B] hover:bg-rose-500/20 text-[#94A3B8] hover:text-rose-200 cursor-pointer"
                      title="Delete payment method"
                      aria-label={`Delete ${m.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
