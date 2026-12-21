import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Gift,
  Users,
  CheckCircle2,
  Landmark,
  PauseCircle,
  Copy,
  Trophy,
  ChevronDown,
  Phone,
  Mail,
  MessageCircle,
  Paperclip,
  Send,
  X,
  ShieldCheck,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFile, generateTrackingCode } from '../lib/media';
import { CONTACT_INFO, FAQS } from '../lib/seedData';
import {
  PATTERNS,
  VALIDATION_LIMITS,
  formatCompactNumber,
  formatPkr,
  formatPrizeStatus,
} from '../lib/validation';
import { PrizeImage } from './PrizeImage';
import type {
  AppView,
  CustomPaymentMethod,
  PaymentSettings,
  PrizeItem,
  SiteSettings,
  SupportTicketType,
  WinnerRecord,
} from '../types';

interface PrizesViewProps {
  prizes: PrizeItem[];
  winners: WinnerRecord[];
  paymentSettings: PaymentSettings;
  paymentMethods: CustomPaymentMethod[];
  siteSettings: SiteSettings;
  registeredPrizeIds: Set<string>;
  onSelectPrize: (prize: PrizeItem) => void;
  onNavigate: (view: AppView, sectionId?: string) => void;
  isAuthenticated: boolean;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmail?: string;
}

export function PrizesView({
  prizes,
  winners,
  paymentSettings,
  paymentMethods,
  siteSettings,
  registeredPrizeIds,
  onSelectPrize,
  isAuthenticated,
  currentUserId,
  currentUserName,
  currentUserEmail,
}: PrizesViewProps) {
  const [category, setCategory] = useState('All');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Complaint form
  const [ticketType, setTicketType] = useState<SupportTicketType>('complaint');
  const [name, setName] = useState(currentUserName || '');
  const [email, setEmail] = useState(currentUserEmail || '');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [attachmentName, setAttachmentName] = useState('');
  const [error, setError] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const visiblePrizes = useMemo(() => prizes.filter((p) => p.isActive !== false), [prizes]);
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(visiblePrizes.map((p) => p.category))).sort()],
    [visiblePrizes]
  );
  const filteredPrizes =
    category === 'All' ? visiblePrizes : visiblePrizes.filter((p) => p.category === category);

  const sortedMethods = useMemo(
    () => [...paymentMethods].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
    [paymentMethods]
  );

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSupportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setTrackingCode('');

    const cName = name.trim();
    const cEmail = email.trim();
    const cSubj = subject.trim();
    const cMsg = message.trim();

    if (cName.length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!PATTERNS.email.test(cEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (cSubj.length < 3 || cMsg.length < 10) {
      setError('Please provide a subject and detailed message (at least 10 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const code = generateTrackingCode('CB');
      const payload: Record<string, unknown> = {
        userId: currentUserId || 'guest',
        ticketType,
        trackingCode: code,
        name: cName.slice(0, VALIDATION_LIMITS.fullNameMax),
        email: cEmail.slice(0, VALIDATION_LIMITS.emailMax),
        subject: cSubj.slice(0, VALIDATION_LIMITS.ticketSubjectMax),
        message: cMsg.slice(0, VALIDATION_LIMITS.ticketMessageMax),
        status: 'open',
        createdAt: serverTimestamp(),
      };
      if (phone.trim()) payload.phone = phone.trim().slice(0, 20);
      if (attachmentUrl) {
        payload.attachmentUrl = attachmentUrl;
        payload.attachmentName = attachmentName.slice(0, 120);
      }
      await addDoc(collection(db, 'support_tickets'), payload);
      setTrackingCode(code);
      setSubject('');
      setMessage('');
      setAttachmentUrl('');
      setAttachmentName('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'support_tickets');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-10 cb-fade-in">
      {/* Header — Clean Liquid Glass */}
      <section className="cb-chrome-card rounded-[28px] p-6 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0E8FA8] dark:text-[#63C8DC]">
            Cashbook Prizes
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#111318] dark:text-[#F4F6F9] tracking-tight">
            Smartphones, Bikes, Cars &amp; Umrah Packages
          </h1>
          <p className="text-sm text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed">
            Browse verified campaigns updated live by the Cashbook operations team. Paid entries remain paused until required legal and payment-provider approvals are granted.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="cb-card rounded-2xl px-5 py-3 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#5E6673] dark:text-[#A6B0BE]">Active Catalog</p>
            <p className="font-mono text-lg font-bold text-[#111318] dark:text-[#F4F6F9]">{visiblePrizes.length} Prizes</p>
          </div>
        </div>
      </section>

      {/* Category Filter */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                category === cat ? 'cb-glacier-btn text-[#111318] dark:text-white' : 'cb-btn-secondary'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Prizes Grid */}
        {filteredPrizes.length === 0 ? (
          <div className="cb-chrome-card rounded-3xl p-12 text-center text-sm text-[#5E6673] dark:text-[#A6B0BE]">
            No prizes found in this category yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredPrizes.map((prize) => {
              const pct = Math.min(
                100,
                prize.maxParticipants > 0
                  ? Math.round((prize.participantCount / prize.maxParticipants) * 100)
                  : 0
              );
              const registered = registeredPrizeIds.has(prize.id);
              return (
                <article key={prize.id} className="cb-chrome-card cb-card-hover rounded-[24px] overflow-hidden flex flex-col">
                  <div className="relative aspect-[16/10] bg-[#F2F4F8] dark:bg-[#1E222A] overflow-hidden">
                    <PrizeImage
                      src={prize.imageUrl}
                      alt={prize.title}
                      category={prize.category}
                      className="w-full h-full"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/88 backdrop-blur-md border border-white/95 text-[10px] font-semibold text-[#111318] shadow-xs">
                      {prize.category}
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-[10px] font-semibold text-white force-white">
                      {formatPrizeStatus(prize.status)}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <h2 className="font-display text-base font-bold text-[#111318] dark:text-[#F4F6F9] leading-snug">
                        {prize.title}
                      </h2>
                      {(prize.brand || prize.model) && (
                        <p className="text-[11px] font-medium text-[#0E8FA8] dark:text-[#63C8DC]">
                          {[prize.brand, prize.model].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] line-clamp-2 leading-relaxed">
                        {prize.description}
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#0F172A]/[0.06] dark:border-white/10 text-xs">
                        <div>
                          <span className="text-[10px] text-[#788291] block">Market Value</span>
                          <span className="font-mono font-semibold text-[#111318] dark:text-[#F4F6F9]">
                            {formatPkr(prize.marketValuePkr)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-[#788291] block">Entry Price</span>
                          <span className="font-mono font-semibold text-[#0E8FA8] dark:text-[#63C8DC]">
                            {formatPkr(prize.entryFeePkr)}
                          </span>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#5E6673] dark:text-[#A6B0BE] mb-1">
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3 text-[#0E8FA8]" />
                            {formatCompactNumber(prize.participantCount)} / {formatCompactNumber(prize.maxParticipants)}
                          </span>
                          <span className="font-mono">{pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#E9EDF3] dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#0E8FA8] to-[#129E86] transition-all rounded-full"
                            style={{ width: `${Math.max(pct, prize.participantCount > 0 ? 3 : 0)}%` }}
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onSelectPrize(prize)}
                        className={`w-full py-2.5 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          registered ? 'cb-btn-secondary text-[#0E8FA8] dark:text-[#63C8DC]' : 'cb-glacier-btn text-[#111318] dark:text-white'
                        }`}
                      >
                        {registered ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#129E86]" />
                            Interest Registered
                          </>
                        ) : (
                          <>
                            <Gift className="w-3.5 h-3.5 text-[#C98622]" />
                            View Details &amp; Join
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Payment Instructions & Bank Accounts */}
      <section className="cb-chrome-card rounded-[28px] p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0E8FA8] dark:text-[#63C8DC] inline-flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5" />
              Official Payment Methods
            </p>
            <h2 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9] mt-1">
              Bank Accounts &amp; Digital Wallets
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
              paymentSettings.globalFreeze
                ? 'bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 text-[#0E8FA8] dark:text-[#63C8DC] border border-[#0E8FA8]/20'
                : 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
            }`}
          >
            {paymentSettings.globalFreeze && <PauseCircle className="w-3.5 h-3.5" />}
            {paymentSettings.globalFreeze ? 'All Payments Frozen' : 'Instructions Live'}
          </span>
        </div>

        <p className="text-xs text-[#424B5A] dark:text-[#CBD5E1] bg-[#F5F7FA] dark:bg-white/[0.04] border border-[#0F172A]/[0.06] dark:border-white/10 rounded-2xl p-4 leading-relaxed">
          <strong className="text-[#111318] dark:text-white">Notice:</strong> {paymentSettings.maintenanceMessage} Cashbook never marks any payment successful without verified confirmation.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sortedMethods.map((method) => (
            <div
              key={method.id}
              className={`cb-card rounded-2xl p-4 space-y-2.5 ${
                method.enabled && !paymentSettings.globalFreeze ? '' : 'opacity-75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {method.logoUrl ? (
                    <img
                      src={method.logoUrl}
                      alt={method.name}
                      className="w-9 h-9 rounded-lg object-contain bg-white border border-[#0F172A]/[0.06] p-0.5 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#EEF6F9] dark:bg-[#0E8FA8]/20 border border-[#0E8FA8]/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#63C8DC] shrink-0">
                      <Landmark className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#111318] dark:text-[#F4F6F9] truncate">{method.name}</h3>
                    <p className="text-[10px] uppercase tracking-wider text-[#0E8FA8] dark:text-[#63C8DC]">
                      {method.providerType}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                    method.enabled && !paymentSettings.globalFreeze
                      ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[#F2F4F8] dark:bg-white/10 text-[#5E6673] dark:text-[#A6B0BE]'
                  }`}
                >
                  {paymentSettings.globalFreeze
                    ? 'Frozen'
                    : method.enabled
                      ? 'Enabled'
                      : 'Paused'}
                </span>
              </div>

              <div className="text-xs space-y-1 pt-2 border-t border-[#0F172A]/[0.06] dark:border-white/10">
                <p className="text-[#5E6673] dark:text-[#A6B0BE]">
                  Title: <span className="text-[#111318] dark:text-white font-semibold">{method.accountTitle || '—'}</span>
                </p>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[#5E6673] dark:text-[#A6B0BE] truncate">
                    No: <span className="font-mono text-[#111318] dark:text-[#E0F2FE]">{method.accountNumber || '—'}</span>
                  </p>
                  {method.accountNumber && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(method.id, method.accountNumber)}
                      className="text-[#0E8FA8] hover:text-[#111318] dark:hover:text-white cursor-pointer shrink-0"
                      aria-label={`Copy ${method.name} account number`}
                    >
                      {copiedId === method.id ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#129E86]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
                {method.iban && (
                  <p className="text-[#5E6673] dark:text-[#A6B0BE] truncate">
                    IBAN: <span className="font-mono text-[#111318] dark:text-[#BAE6FD]">{method.iban}</span>
                  </p>
                )}
                {(method.branchName || method.branchCode) && (
                  <p className="text-[#5E6673] dark:text-[#A6B0BE]">
                    Branch: <span className="text-[#111318] dark:text-[#CBD5E1]">{[method.branchName, method.branchCode].filter(Boolean).join(' · ')}</span>
                  </p>
                )}
              </div>

              {method.instructions && (
                <p className="text-[11px] text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed pt-1">
                  {method.instructions}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Previous Winners */}
      <section id="winners" className="space-y-4">
        <div className="flex items-center gap-2">
          <Trophy className="w-5 h-5 text-[#C98622]" />
          <h2 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9]">Winner Announcements</h2>
        </div>
        <div className="cb-chrome-card rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[580px]">
            <thead>
              <tr className="border-b border-[#0F172A]/[0.07] dark:border-white/10 text-xs font-semibold text-[#5E6673] dark:text-[#A6B0BE]">
                <th className="py-3.5 px-5">Participant</th>
                <th className="py-3.5 px-5">City</th>
                <th className="py-3.5 px-5">Prize</th>
                <th className="py-3.5 px-5">Record Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0F172A]/[0.05] dark:divide-white/5 text-sm">
              {winners.map((w) => (
                <tr key={w.id}>
                  <td className="py-3.5 px-5 font-semibold text-[#111318] dark:text-[#F4F6F9]">{w.displayName}</td>
                  <td className="py-3.5 px-5 text-[#5E6673] dark:text-[#A6B0BE]">{w.city}</td>
                  <td className="py-3.5 px-5 text-[#111318] dark:text-[#E4E6EB]">{w.prizeTitle}</td>
                  <td className="py-3.5 px-5 text-xs font-medium">
                    <span className={w.recordType === 'official_verified' ? 'text-[#129E86]' : 'text-[#0E8FA8]'}>
                      {w.recordType === 'official_verified' ? 'Official Verified' : 'Sample Preview Only'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* FAQs */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9]">Frequently Asked Questions</h2>
        <div className="space-y-2.5">
          {FAQS.map((faq, idx) => {
            const open = openFaq === idx;
            return (
              <div key={faq.question} className="cb-card rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(open ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[#111318] dark:text-[#F4F6F9] cursor-pointer"
                >
                  <span>{faq.question}</span>
                  <ChevronDown className={`w-4 h-4 text-[#0E8FA8] transition-transform shrink-0 ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <p className="px-5 pb-4 text-xs text-[#5E6673] dark:text-[#A6B0BE] leading-relaxed">{faq.answer}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Support & Complaints Form */}
      <section id="support" className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 cb-chrome-card rounded-[26px] p-6 space-y-4">
          <h2 className="font-display text-2xl font-bold text-[#111318] dark:text-[#F4F6F9]">Contact &amp; Complaints</h2>
          <p className="text-sm text-[#5E6673] dark:text-[#A6B0BE]">
            Reach our support team in Swabi, KPK directly or submit a tracked complaint with optional screenshot evidence.
          </p>
          <div className="space-y-3 pt-2">
            <a
              href={`https://wa.me/${CONTACT_INFO.whatsappDigits}?text=Assalam-o-Alaikum%2C%20I%20need%20help%20with%20Cashbook.`}
              target="_blank"
              rel="noopener noreferrer"
              className="cb-card rounded-2xl p-4 flex items-center gap-3 block hover:bg-white transition-colors"
            >
              <MessageCircle className="w-5 h-5 text-[#129E86] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#111318] dark:text-white">WhatsApp Support</p>
                <p className="text-sm font-mono text-[#0E8FA8] dark:text-[#63C8DC]">{CONTACT_INFO.whatsappDisplay}</p>
              </div>
            </a>
            <a href={`tel:${CONTACT_INFO.additionalPhoneRaw}`} className="cb-card rounded-2xl p-4 flex items-center gap-3 block hover:bg-white transition-colors">
              <Phone className="w-5 h-5 text-[#0E8FA8] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#111318] dark:text-white">Phone Support</p>
                <p className="text-sm font-mono text-[#111318] dark:text-[#E4E6EB]">{CONTACT_INFO.additionalPhoneDisplay}</p>
              </div>
            </a>
            <a href={`mailto:${CONTACT_INFO.email}?subject=Cashbook%20Support`} className="cb-card rounded-2xl p-4 flex items-center gap-3 block hover:bg-white transition-colors">
              <Mail className="w-5 h-5 text-[#4F6B88] shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#111318] dark:text-white">Email Support</p>
                <p className="text-sm font-mono text-[#111318] dark:text-[#E4E6EB] break-all">{CONTACT_INFO.email}</p>
              </div>
            </a>
            <p className="text-xs text-[#5E6673] dark:text-[#A6B0BE] flex items-center gap-2 pt-1">
              <ShieldCheck className="w-4 h-4 text-[#129E86] shrink-0" />
              {siteSettings.businessLocation} · {siteSettings.supportHours}
            </p>
          </div>
        </div>

        <form onSubmit={handleSupportSubmit} className="lg:col-span-7 cb-chrome-card rounded-[26px] p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <select
              value={ticketType}
              onChange={(e) => setTicketType(e.target.value as SupportTicketType)}
              className="cb-input rounded-xl px-3.5 py-2.5 text-sm"
            >
              <option value="complaint">File a Complaint</option>
              <option value="payment">Payment Question</option>
              <option value="verification">Verification Help</option>
              <option value="social_moderation">Social / Messaging Report</option>
              <option value="inquiry">General Inquiry</option>
            </select>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full Name"
              required
              className="cb-input rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email Address"
              required
              className="cb-input rounded-xl px-3.5 py-2.5 text-sm"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Mobile / WhatsApp (Optional)"
              className="cb-input rounded-xl px-3.5 py-2.5 text-sm font-mono"
            />
          </div>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            required
            className="cb-input w-full rounded-xl px-3.5 py-2.5 text-sm"
          />
          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe your complaint or question..."
            required
            className="cb-input w-full rounded-xl px-3.5 py-2.5 text-sm resize-y"
          />
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const data = await compressImageFile(f, 900, 700, 380000);
                  setAttachmentUrl(data);
                  setAttachmentName(f.name);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Invalid attachment.');
                }
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="cb-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5 text-[#0E8FA8]" />
              {attachmentName ? 'Replace screenshot' : 'Attach screenshot'}
            </button>
            {attachmentName && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#424B5A] dark:text-[#CBD5E1]">
                {attachmentName}
                <button
                  type="button"
                  onClick={() => {
                    setAttachmentUrl('');
                    setAttachmentName('');
                    if (fileRef.current) fileRef.current.value = '';
                  }}
                  className="text-rose-500 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>
          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          {trackingCode && (
            <div className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Submitted! Tracking Code: <strong className="font-mono text-[#111318] dark:text-white">{trackingCode}</strong>
                {isAuthenticated ? ' (view replies in Dashboard → My Complaints).' : '.'}
              </span>
            </div>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="cb-glacier-btn inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            <Send className="w-4 h-4 text-[#0E8FA8]" />
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </form>
      </section>
    </div>
  );
}
