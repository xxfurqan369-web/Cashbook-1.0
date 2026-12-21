import { useEffect } from 'react';
import { ArrowLeft, ShieldCheck, Lock, FileText, Scale } from 'lucide-react';
import type { AppView, SiteSettings } from '../types';

interface PoliciesViewProps {
  activeSection?: string;
  siteSettings: SiteSettings;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export function PoliciesView({ activeSection, siteSettings, onNavigate }: PoliciesViewProps) {
  useEffect(() => {
    if (!activeSection) return;
    window.setTimeout(() => {
      document.getElementById(`policy-${activeSection}`)?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  }, [activeSection]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <button
        type="button"
        onClick={() => onNavigate('home', 'top')}
        className="inline-flex items-center gap-2 text-sm text-[#5E6673] dark:text-[#A6B0BE] hover:text-[#0E8FA8] dark:hover:text-[#63C8DC] transition-colors mb-8 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Home
      </button>

      <div className="cb-chrome-card rounded-3xl p-6 sm:p-10">
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#111318] dark:text-white tracking-tight">
          Cashbook Policies & Regulatory Notice
        </h1>
        <p className="mt-3 text-sm text-[#5E6673] dark:text-[#A6B0BE]">
          Effective Pre-Launch Documentation · {siteSettings.businessLocation}
        </p>

        <div className="mt-10 space-y-10 divide-y divide-black/[0.06] dark:divide-white/10">
          <section id="policy-regulatory" className="scroll-mt-24 pt-2 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white inline-flex items-center gap-2.5">
              <Scale className="w-5 h-5 text-[#0E8FA8] dark:text-[#63C8DC]" />
              1. Pre-Launch Compliance & Inactive Paid Draws
            </h2>
            <p className="text-sm text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
              Cashbook operates strictly in pre-launch architecture mode for paid prize draws. No real-money prize-draw entries are collected, no merchant payment confirmation is simulated, and no automated winner selection takes place until formal legal clearance, provincial/federal regulatory approvals, and authorized merchant agreements with Pakistani payment providers are executed.
            </p>
          </section>

          <section id="policy-terms" className="scroll-mt-24 pt-8 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white inline-flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#129E86] dark:text-[#5FD4BC]" />
              2. Eligibility & One Account Per User Policy
            </h2>
            <p className="text-sm text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
              Accounts are restricted to verified individuals aged 18 years or older residing in Pakistan. Each individual may hold exactly one Cashbook account linked to a verified Gmail address and a unique verified Pakistani mobile number (+92 3XX XXXXXXX). Duplicate accounts using the same mobile number or email are blocked at the database layer.
            </p>
          </section>

          <section id="policy-privacy" className="scroll-mt-24 pt-8 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white inline-flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-[#0E8FA8] dark:text-[#63C8DC]" />
              3. Privacy & Personal Data Protection
            </h2>
            <p className="text-sm text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
              Personal information—including full legal name, date of birth, mobile number, and email address—is isolated strictly to the account owner and authorized administrators. Private messages are accessible strictly to conversation participants only. Public winner announcements display only non-sensitive identifiers (such as name format, city, prize, and cycle label) without exposing mobile numbers, addresses, or email addresses.
            </p>
          </section>

          <section id="policy-refund" className="scroll-mt-24 pt-8 space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#111318] dark:text-white inline-flex items-center gap-2.5">
              <FileText className="w-5 h-5 text-[#C98622] dark:text-[#F0B85A]" />
              4. Authorized Payment Providers & Refund Policy
            </h2>
            <p className="text-sm text-[#424B5A] dark:text-[#CBD5E1] leading-relaxed">
              Planned payment integration points cover JazzCash, Easypaisa, SadaPay Business, NayaPay Business, Raast, and 1Link/IBFT bank transfers. During pre-launch, registering prize interest costs PKR 0. Upon authorized launch, complete refund and dispute-resolution terms aligned with State Bank of Pakistan and consumer protection requirements will be published prior to enabling any paid checkout.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
