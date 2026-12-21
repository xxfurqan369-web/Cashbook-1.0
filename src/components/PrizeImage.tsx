import { useState } from 'react';
import { Smartphone, Bike, Car, Landmark } from 'lucide-react';
import type { PrizeCategory } from '../types';
import { sanitizeImageUrl } from '../lib/validation';

interface PrizeImageProps {
  src: string;
  alt: string;
  category: PrizeCategory | string;
  className?: string;
}

export function PrizeImage({ src, alt, category, className = '' }: PrizeImageProps) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeImageUrl(src);

  const FallbackIcon =
    category === 'Smartphone'
      ? Smartphone
      : category === 'Motorcycle'
      ? Bike
      : category === 'Car'
      ? Car
      : Landmark;

  if (!safeSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F4F8FB] via-[#EEF3F7] to-[#EAF5F2] dark:from-[#1E232C] dark:via-[#191D24] dark:to-[#161A20] text-[#0E8FA8] dark:text-[#63C8DC] ${className}`}
        role="img"
        aria-label={alt}
      >
        <FallbackIcon className="w-10 h-10 mb-2 opacity-80" strokeWidth={1.5} />
        <span className="text-xs font-medium text-[#5E6673] dark:text-[#94A3B8]">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
