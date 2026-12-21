// Validation constants synchronized verbatim with firebase-blueprint.json
export const VALIDATION_LIMITS = {
  idMaxLength: 128,
  fullNameMin: 2,
  fullNameMax: 100,
  cityMin: 2,
  cityMax: 60,
  emailMin: 5,
  emailMax: 160,
  prizeTitleMin: 3,
  prizeTitleMax: 120,
  prizeDescMin: 10,
  prizeDescMax: 1000,
  specsMax: 600,
  cycleLabelMin: 2,
  cycleLabelMax: 60,
  ticketSubjectMin: 3,
  ticketSubjectMax: 120,
  ticketMessageMin: 10,
  ticketMessageMax: 1500,
  winnerNoteMax: 240,
} as const;

export const PATTERNS = {
  safeId: /^[a-zA-Z0-9_\-]+$/,
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/,
  pkPhoneE164: /^\+923\d{9}$/,
  dob: /^\d{4}-\d{2}-\d{2}$/,
} as const;

/**
 * Normalizes common Pakistani mobile inputs (0300-1234567, 923001234567, +92 300 1234567)
 * into strict E.164 format (+923XXXXXXXXX). Returns null if invalid.
 */
export function normalizePakistaniPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+923\d{9}$/.test(cleaned)) return cleaned;
  if (/^923\d{9}$/.test(cleaned)) return `+${cleaned}`;
  if (/^03\d{9}$/.test(cleaned)) return `+92${cleaned.slice(1)}`;
  if (/^3\d{9}$/.test(cleaned)) return `+92${cleaned}`;
  return null;
}

/**
 * Converts +923001234567 -> 923001234567 for unique_phones Firestore doc key.
 */
export function phoneToDocKey(e164: string): string {
  return e164.replace(/^\+/, '');
}

/**
 * Displays +923001234567 as +92 300 1234567.
 */
export function formatPakistaniPhoneDisplay(phone: string): string {
  const match = phone.match(/^\+92(\d{3})(\d{7})$/);
  if (!match) return phone;
  return `+92 ${match[1]} ${match[2]}`;
}

/**
 * Validates that user is at least 18 years old as of today.
 */
export function isAtLeast18(dob: string): boolean {
  if (!PATTERNS.dob.test(dob)) return false;
  const [y, m, d] = dob.split('-').map(Number);
  const birth = new Date(y, m - 1, d);
  if (
    birth.getFullYear() !== y ||
    birth.getMonth() !== m - 1 ||
    birth.getDate() !== d
  ) {
    return false;
  }
  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() - (m - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age--;
  }
  return age >= 18 && age <= 110;
}

export function formatPkr(amount: number): string {
  return `PKR ${new Intl.NumberFormat('en-PK', {
    maximumFractionDigits: 0,
  }).format(amount)}`;
}

export function formatCompactNumber(num: number): string {
  return new Intl.NumberFormat('en-PK').format(num);
}

export function formatFirestoreDate(value: unknown): string {
  if (!value) return '—';
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toLocaleDateString('en-PK', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  if (value instanceof Date) {
    return value.toLocaleDateString('en-PK', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-PK', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
    return value;
  }
  return '—';
}

export function sanitizeImageUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // Fallback to empty string when invalid
  }
  return '';
}

export function formatPrizeStatus(status: string): string {
  switch (status) {
    case 'upcoming':
      return 'Upcoming';
    case 'active':
    case 'pre_launch':
      return 'Active';
    case 'full':
      return 'Full';
    case 'completed':
      return 'Completed';
    case 'paused':
      return 'Paused';
    case 'closed':
      return 'Closed';
    default:
      return status.replace(/_/g, ' ');
  }
}

export function prizeStatusColorClass(status: string): string {
  switch (status) {
    case 'active':
    case 'pre_launch':
      return 'text-[#22C55E]';
    case 'upcoming':
      return 'text-[#7DD3FC]';
    case 'full':
      return 'text-[#FB923C]';
    case 'completed':
      return 'text-[#60A5FA]';
    case 'paused':
    case 'closed':
      return 'text-[#94A3B8]';
    default:
      return 'text-[#CBD5E1]';
  }
}

/**
 * Compresses an uploaded image file (JPEG/PNG/WebP) into a compact base64 JPEG string
 * safe for storage inside a Firestore document (strictly capped under ~320KB).
 */
export function compressPrizeImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      reject(new Error('Please choose a JPEG, PNG, or WebP image file.'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error('Image file must be smaller than 10 MB.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxWidth = 760;
        const maxHeight = 570;
        let { width, height } = img;
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image compressor.'));
          return;
        }
        ctx.fillStyle = '#0B0E14';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        if (dataUrl.length > 350000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.62);
        }
        if (dataUrl.length > 440000) {
          reject(new Error('Image is still too large after compression. Try a smaller image or use an HTTPS URL.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isGmailAddress(raw: string): boolean {
  const email = normalizeEmail(raw);
  return /^[^@\s]+@(gmail\.com|googlemail\.com)$/.test(email);
}

export function isValidFullName(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.length >= VALIDATION_LIMITS.fullNameMin &&
    trimmed.length <= VALIDATION_LIMITS.fullNameMax &&
    /^[a-zA-Z\s'.\-]+$/.test(trimmed)
  );
}

export function mapAuthErrorMessage(code: string): string {
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before finishing. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'A sign-in window is already open. Complete it or try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site and click Sign In again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet allowlisted in Firebase Authentication. Add this app URL under Authentication → Settings → Authorized domains in Firebase Console.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this Gmail using a different sign-in method. Please use Google Sign-In or Email Login.';
    case 'auth/email-already-in-use':
      return 'This Gmail address is already registered. Please sign in or reset your password.';
    case 'auth/invalid-email':
      return 'Please enter a valid Gmail address.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters long.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Check your details or use Password Recovery.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes before trying again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password login is not enabled yet in Firebase Authentication. Use Google Sign-In or enable Email/Password in your Firebase Console.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your connection and retry.';
    default:
      return 'Authentication could not be completed. Please try again with Google Sign-In.';
  }
}

/**
 * Computes SHA-256 hex digest of normalized lowercase email for /unique_emails/{emailHash}
 * so duplicate email accounts are blocked without exposing raw email addresses in document IDs.
 */
export async function hashEmailSha256(email: string): Promise<string> {
  const normalized = normalizeEmail(email);
  const encoded = new TextEncoder().encode(normalized);
  const buffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

