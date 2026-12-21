import { BrandLogo } from './BrandLogo';
import type { AppView, SiteSettings } from '../types';

interface FooterProps {
  siteSettings: SiteSettings;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

export function Footer({ siteSettings, onNavigate }: FooterProps) {
  return (
    <footer className="relative z-10 bg-white/70 dark:bg-[#171B24]/75 backdrop-blur-xl border-t border-black/[0.06] dark:border-white/10 pb-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onNavigate('home', 'top')}
              className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0E8FA8] rounded-lg"
            >
              <BrandLogo size="sm" />
            </button>
            <p className="text-sm text-[#5E6673] dark:text-[#A6AEC4] leading-relaxed">
              Connect with friends, share posts, stories, and voice notes, message privately, and explore transparent prizes across Pakistan.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#111318] dark:text-[#E4E6EB] mb-3.5">
              Cashbook
            </h3>
            <ul className="space-y-2 text-sm text-[#5E6673] dark:text-[#A6AEC4]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('home', 'top')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  News Feed
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('prizes')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Prizes &amp; Payments
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('social')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Friends &amp; People
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('messages')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Messages
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('prizes', 'support')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Support &amp; Help
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#111318] dark:text-[#E4E6EB] mb-3.5">
              Policies
            </h3>
            <ul className="space-y-2 text-sm text-[#5E6673] dark:text-[#A6AEC4]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('policies', 'terms')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Terms &amp; Eligibility (18+)
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('policies', 'privacy')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Privacy &amp; Data Protection
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('policies', 'regulatory')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Regulatory &amp; Draw Notice
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('policies', 'refund')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Refund &amp; Merchant Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('admin')}
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors cursor-pointer"
                >
                  Admin Portal
                </button>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#111318] dark:text-[#E4E6EB] mb-3.5">
              Contact
            </h3>
            <ul className="space-y-2 text-sm text-[#5E6673] dark:text-[#A6AEC4]">
              <li>
                <a
                  href="https://wa.me/923700938411?text=Assalam-o-Alaikum%2C%20I%20need%20support%20with%20Cashbook."
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors font-mono text-xs"
                >
                  WhatsApp: +92 370 0938411
                </a>
              </li>
              <li>
                <a
                  href="tel:+923285769662"
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors font-mono text-xs"
                >
                  Phone: +92 328 5769662
                </a>
              </li>
              <li>
                <a
                  href="mailto:xxbaba666@gmail.com"
                  className="hover:text-[#0E8FA8] dark:hover:text-[#7DD3FC] transition-colors font-mono text-xs"
                >
                  xxbaba666@gmail.com
                </a>
              </li>
              <li className="text-xs text-[#5E6673] dark:text-[#A6AEC4]">
                {siteSettings.businessLocation} · {siteSettings.supportHours}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 pt-5 border-t border-black/[0.06] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5E6673] dark:text-[#A6AEC4]">
          <p>© {new Date().getFullYear()} Cashbook. All rights reserved.</p>
          <p>
            Paid entries and automated winner selection remain inactive until required legal, regulatory, and payment-provider approvals are completed.
          </p>
        </div>
      </div>
    </footer>
  );
}
