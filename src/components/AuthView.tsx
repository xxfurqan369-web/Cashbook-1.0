import { useState, type FormEvent } from 'react';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  reload,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  runTransaction,
  serverTimestamp,
  collection,
  updateDoc,
  setDoc,
} from 'firebase/firestore';
import {
  ShieldCheck,
  Mail,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Info,
  KeyRound,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  hashEmailSha256,
  isAtLeast18,
  isGmailAddress,
  isValidFullName,
  mapAuthErrorMessage,
  normalizeEmail,
  normalizePakistaniPhone,
  phoneToDocKey,
  VALIDATION_LIMITS,
} from '../lib/validation';
import { PAKISTAN_CITIES } from '../lib/seedData';
import { compressImageFile } from '../lib/media';
import { autoFollowOfficialOwner } from '../lib/monetization';
import { useTheme } from '../contexts/ThemeContext';
import { BrandLogo } from './BrandLogo';
import type { AppView, UserGender, UserProfile } from '../types';

interface AuthViewProps {
  firebaseUser: FirebaseUser | null;
  userProfile: UserProfile | null;
  isAdmin?: boolean;
  initialMode?: 'login' | 'register';
  onProfileCreated: (profile: UserProfile) => void;
  onAuthRefreshed: () => Promise<void>;
  onNavigate: (view: AppView, sectionId?: string) => void;
}

type AuthTab = 'gmail' | 'login' | 'register' | 'recovery';

type FieldErrors = {
  fullName?: string;
  username?: string;
  dob?: string;
  phone?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
};

export function AuthView({
  firebaseUser,
  userProfile,
  isAdmin = false,
  initialMode = 'login',
  onProfileCreated,
  onAuthRefreshed,
  onNavigate,
}: AuthViewProps) {
  const [tab, setTab] = useState<AuthTab>(initialMode === 'register' ? 'register' : 'gmail');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(false);

  // Email/password & recovery fields
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');

  // Shared registration / profile completion fields
  const { theme } = useTheme();
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<UserGender>('prefer_not_to_say');
  const [city, setCity] = useState('Swabi');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [otpMessage, setOtpMessage] = useState('');
  const [otpCheckedPhone, setOtpCheckedPhone] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);

  const handleAvatarUpload = async (file?: File) => {
    if (!file) return;
    setAvatarBusy(true);
    setAuthError('');
    try {
      const compressed = await compressImageFile(file, 400, 400, 140000);
      setAvatarUrl(compressed);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not process profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const clearFeedback = () => {
    setAuthError('');
    setAuthNotice('');
    setFieldErrors({});
  };

  const validateProfileFields = (
    nameVal: string,
    dobVal: string,
    phoneVal: string
  ): { errors: FieldErrors; normalizedPhone: string | null } => {
    const errors: FieldErrors = {};
    if (!isValidFullName(nameVal)) {
      errors.fullName = 'Enter your full legal name (2–100 letters, no digits or symbols).';
    }
    if (!dobVal) {
      errors.dob = 'Date of birth is required.';
    } else if (!isAtLeast18(dobVal)) {
      errors.dob = 'You must be at least 18 years old with a valid date of birth.';
    }
    const normalizedPhone = normalizePakistaniPhone(phoneVal);
    if (!phoneVal.trim()) {
      errors.phone = 'Pakistani mobile number is required.';
    } else if (!normalizedPhone) {
      errors.phone = 'Use a valid Pakistani mobile format (e.g. 0300-1234567 or +923001234567).';
    }
    return { errors, normalizedPhone };
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const signedEmail = (cred.user.email || '').trim().toLowerCase();
      if (cred.user.emailVerified && signedEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
        onNavigate('admin');
        return;
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setAuthError(mapAuthErrorMessage(code));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignIn = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const errors: FieldErrors = {};
    const email = normalizeEmail(emailInput);
    if (!email || !isGmailAddress(email)) {
      errors.email = 'Please enter a valid @gmail.com address.';
    }
    if (!passwordInput) {
      errors.password = 'Please enter your password.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, passwordInput);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setAuthError(mapAuthErrorMessage(code));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailRegister = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const { errors, normalizedPhone } = validateProfileFields(fullName, dob, phoneRaw);
    const email = normalizeEmail(emailInput);
    if (!email) {
      errors.email = 'Gmail address is required.';
    } else if (!isGmailAddress(email)) {
      errors.email = 'Cashbook requires a valid @gmail.com address for registration.';
    }
    if (passwordInput.length < 8) {
      errors.password = 'Password must be at least 8 characters long.';
    }
    if (confirmPasswordInput !== passwordInput) {
      errors.confirmPassword = 'Passwords do not match.';
    }

    if (Object.keys(errors).length > 0 || !normalizedPhone) {
      setFieldErrors(errors);
      setAuthError('Please fix the highlighted fields before continuing.');
      return;
    }

    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, passwordInput);
      const user = cred.user;
      await sendEmailVerification(user).catch(() => {
        // Non-blocking; user can resend from profile screen
      });

      const cleanName = fullName.trim();
      const phoneKey = phoneToDocKey(normalizedPhone);
      const emailHash = await hashEmailSha256(email);

      const userRef = doc(db, 'users', user.uid);
      const phoneRef = doc(db, 'unique_phones', phoneKey);
      const emailRef = doc(db, 'unique_emails', emailHash);
      const notifRef = doc(collection(db, 'notifications'));

      try {
        await runTransaction(db, async (tx) => {
          const existingPhone = await tx.get(phoneRef);
          if (existingPhone.exists()) {
            throw new Error('PHONE_ALREADY_REGISTERED');
          }
          const existingEmail = await tx.get(emailRef);
          if (existingEmail.exists()) {
            throw new Error('EMAIL_ALREADY_REGISTERED');
          }

          tx.set(phoneRef, { uid: user.uid, createdAt: serverTimestamp() });
          tx.set(emailRef, { uid: user.uid, createdAt: serverTimestamp() });
          tx.set(userRef, {
            uid: user.uid,
            fullName: cleanName,
            username: username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24) || `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'member'}_${user.uid.slice(0, 5).toLowerCase()}`,
            dob,
            gender,
            city,
            phone: normalizedPhone,
            email,
            avatarUrl,
            emailVerified: false,
            phoneVerified: false,
            identityVerificationStatus: 'not_submitted',
            themePreference: theme,
            accountStatus: 'pending_verification',
            role: 'user',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          tx.set(notifRef, {
            userId: user.uid,
            title: 'Verify Your Email or Mobile Number',
            message:
              'Verify either your email address (link sent to your inbox) OR your Pakistani mobile number (SMS OTP) to activate your verified badge.',
            type: 'account',
            read: false,
            createdAt: serverTimestamp(),
          });
        });

        const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
        const safeHandle = cleanUsername.length >= 3
          ? cleanUsername
          : `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'member'}_${user.uid.slice(0, 5).toLowerCase()}`;
        await setDoc(
          doc(db, 'public_profiles', user.uid),
          {
            uid: user.uid,
            displayName: cleanName.slice(0, 80),
            handle: safeHandle,
            bio: 'Member of Cashbook.',
            city,
            avatarUrl,
            isVerifiedMember: false,
            followersCount: 0,
            followingCount: 0,
            postsCount: 0,
            profileVisibility: 'public',
            messagePrivacy: 'everyone',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});

        await autoFollowOfficialOwner(user.uid, cleanName);

        onProfileCreated({
          uid: user.uid,
          fullName: cleanName,
          username: safeHandle,
          dob,
          gender,
          city,
          phone: normalizedPhone,
          email,
          avatarUrl,
          emailVerified: false,
          phoneVerified: false,
          identityVerificationStatus: 'not_submitted',
          themePreference: theme,
          accountStatus: 'pending_verification',
          role: 'user',
        });
        onNavigate('home', 'top');
      } catch (txErr) {
        const msg = txErr instanceof Error ? txErr.message : '';
        if (msg === 'PHONE_ALREADY_REGISTERED') {
          setFieldErrors({
            phone: 'This Pakistani mobile number is already registered to another account.',
          });
          setAuthError('Duplicate mobile number detected. Please sign in or enter a unique number.');
        } else if (msg === 'EMAIL_ALREADY_REGISTERED') {
          setFieldErrors({ email: 'This Gmail address is already registered.' });
          setAuthError('Duplicate Gmail detected. Please sign in instead.');
        } else {
          handleFirestoreError(txErr, OperationType.WRITE, `users/${user.uid}`);
        }
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      setAuthError(mapAuthErrorMessage(code));
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordRecovery = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const target = normalizeEmail(emailInput);
    if (!target || !target.includes('@')) {
      setFieldErrors({ email: 'Please enter your registered Gmail address.' });
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, target);
      setAuthNotice(
        'If an email/password account exists for this address, a reset link has been sent. Google Sign-In users manage passwords at myaccount.google.com.'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthNotice(
          'This platform uses Google Gmail Sign-In. Recover your Gmail password securely through Google Account Recovery.'
        );
      } else {
        setAuthError(mapAuthErrorMessage(code));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCheckOtp = async () => {
    setAuthError('');
    setOtpMessage('');
    setFieldErrors((prev) => ({ ...prev, phone: undefined }));
    const normalized = normalizePakistaniPhone(phoneRaw);
    if (!normalized) {
      setFieldErrors((prev) => ({
        ...prev,
        phone: 'Enter a valid Pakistani mobile number (e.g. 0300-1234567 or +923001234567).',
      }));
      return;
    }
    setOtpLoading(true);
    try {
      const res = await fetch('/api/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Could not validate mobile number.');
        return;
      }
      setOtpCheckedPhone(data.normalizedPhone || normalized);
      setOtpMessage(data.message || 'Mobile format validated.');
    } catch {
      setAuthError('Unable to reach the OTP validation service.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    if (!firebaseUser) return;
    clearFeedback();
    setLoading(true);
    try {
      await sendEmailVerification(firebaseUser);
      setAuthNotice(`Verification email sent to ${firebaseUser.email}. Check your inbox or spam folder.`);
    } catch {
      setAuthError('Could not send verification email right now. Please wait a minute and retry.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshEmailVerification = async () => {
    if (!firebaseUser) return;
    clearFeedback();
    setLoading(true);
    try {
      await reload(firebaseUser);
      await firebaseUser.getIdToken(true);
      if (auth.currentUser?.emailVerified && userProfile && (!userProfile.emailVerified || userProfile.accountStatus !== 'verified')) {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          emailVerified: true,
          accountStatus: 'verified',
          updatedAt: serverTimestamp(),
        });
      }
      await onAuthRefreshed();
      if (auth.currentUser?.emailVerified) {
        setAuthNotice('Your Gmail address is now verified.');
      } else {
        setAuthError('Your Gmail is not verified yet. Please click the verification link sent to your inbox first.');
      }
    } catch {
      setAuthError('Unable to refresh verification status right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.email) return;
    clearFeedback();

    const { errors, normalizedPhone } = validateProfileFields(fullName, dob, phoneRaw);
    const normalizedEmail = normalizeEmail(firebaseUser.email);

    if (Object.keys(errors).length > 0 || !normalizedPhone) {
      setFieldErrors(errors);
      setAuthError('Please fix the highlighted fields to complete registration.');
      return;
    }

    const cleanName = fullName.trim();
    const phoneKey = phoneToDocKey(normalizedPhone);
    const emailHash = await hashEmailSha256(normalizedEmail);

    const userRef = doc(db, 'users', firebaseUser.uid);
    const phoneRef = doc(db, 'unique_phones', phoneKey);
    const emailRef = doc(db, 'unique_emails', emailHash);
    const notifRef = doc(collection(db, 'notifications'));

    setLoading(true);
    try {
      await runTransaction(db, async (tx) => {
        const existingPhone = await tx.get(phoneRef);
        if (existingPhone.exists() && existingPhone.data()?.uid !== firebaseUser.uid) {
          throw new Error('PHONE_ALREADY_REGISTERED');
        }
        const existingEmail = await tx.get(emailRef);
        if (existingEmail.exists() && existingEmail.data()?.uid !== firebaseUser.uid) {
          throw new Error('EMAIL_ALREADY_REGISTERED');
        }
        const existingUser = await tx.get(userRef);
        if (existingUser.exists()) {
          throw new Error('ACCOUNT_ALREADY_EXISTS');
        }

        if (!existingPhone.exists()) {
          tx.set(phoneRef, { uid: firebaseUser.uid, createdAt: serverTimestamp() });
        }
        if (!existingEmail.exists()) {
          tx.set(emailRef, { uid: firebaseUser.uid, createdAt: serverTimestamp() });
        }

        const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
        const computedHandle = cleanUsername.length >= 3
          ? cleanUsername
          : `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'member'}_${firebaseUser.uid.slice(0, 5).toLowerCase()}`;
        const initialStatus = firebaseUser.emailVerified ? 'verified' : 'pending_verification';

        tx.set(userRef, {
          uid: firebaseUser.uid,
          fullName: cleanName,
          username: computedHandle,
          dob,
          gender,
          city,
          phone: normalizedPhone,
          email: normalizedEmail,
          avatarUrl,
          emailVerified: firebaseUser.emailVerified,
          phoneVerified: false,
          identityVerificationStatus: 'not_submitted',
          themePreference: theme,
          accountStatus: initialStatus,
          role: 'user',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.set(notifRef, {
          userId: firebaseUser.uid,
          title: firebaseUser.emailVerified ? 'Welcome to Cashbook!' : 'Verify Your Email or Mobile',
          message: firebaseUser.emailVerified
            ? 'Your email is verified and your Cashbook account is ready. You can optionally verify your mobile number or identity from your Profile.'
            : 'Verify either your email address OR your Pakistani mobile number (SMS OTP) from your Profile.',
          type: 'account',
          read: false,
          createdAt: serverTimestamp(),
        });
      });

      const cleanUsername2 = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24);
      const safeHandle = cleanUsername2.length >= 3
        ? cleanUsername2
        : `${cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'member'}_${firebaseUser.uid.slice(0, 5).toLowerCase()}`;
      const finalStatus = firebaseUser.emailVerified ? 'verified' : 'pending_verification';

      await setDoc(
        doc(db, 'public_profiles', firebaseUser.uid),
        {
          uid: firebaseUser.uid,
          displayName: cleanName.slice(0, 80),
          handle: safeHandle,
          bio: 'Member of Cashbook.',
          city,
          avatarUrl,
          isVerifiedMember: firebaseUser.emailVerified,
          followersCount: 0,
          followingCount: 0,
          postsCount: 0,
          profileVisibility: 'public',
          messagePrivacy: 'everyone',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});

      await autoFollowOfficialOwner(firebaseUser.uid, cleanName);

      onProfileCreated({
        uid: firebaseUser.uid,
        fullName: cleanName,
        username: safeHandle,
        dob,
        gender,
        city,
        phone: normalizedPhone,
        email: normalizedEmail,
        avatarUrl,
        emailVerified: firebaseUser.emailVerified,
        phoneVerified: false,
        identityVerificationStatus: 'not_submitted',
        themePreference: theme,
        accountStatus: finalStatus,
        role: 'user',
      });
      onNavigate('home', 'top');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'PHONE_ALREADY_REGISTERED') {
        setFieldErrors({
          phone: 'This Pakistani mobile number is already linked to another Cashbook account.',
        });
        setAuthError('One account per verified user: duplicate mobile numbers are not allowed.');
      } else if (msg === 'EMAIL_ALREADY_REGISTERED') {
        setFieldErrors({ email: 'This Gmail address is already registered.' });
        setAuthError('One account per verified user: duplicate email accounts are not allowed.');
      } else if (msg === 'ACCOUNT_ALREADY_EXISTS') {
        onNavigate('dashboard');
      } else {
        handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
      }
    } finally {
      setLoading(false);
    }
  };

  // Verified owner/admin does not require ordinary user registration before reaching Admin Dashboard
  if (firebaseUser && isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="cb-chrome-card rounded-[28px] p-8 space-y-4">
          <span className="w-14 h-14 mx-auto rounded-2xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 border border-white/80 dark:border-white/15 flex items-center justify-center">
            <ShieldCheck className="w-7 h-7 text-[#0E8FA8] dark:text-[#7DD3FC]" />
          </span>
          <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-white">
            Authorized Owner Signed In
          </h1>
          <p className="text-sm text-[#5E6673] dark:text-[#A6AEC4]">
            Verified administrator session active for{' '}
            <span className="text-[#111318] dark:text-white font-mono text-xs">{firebaseUser.email}</span>.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="px-6 py-2.5 rounded-2xl cb-glacier-btn font-semibold text-sm cursor-pointer"
            >
              Open Admin Dashboard
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="px-5 py-2.5 rounded-2xl cb-chrome-btn text-sm font-medium cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Already signed in and profile exists
  if (firebaseUser && userProfile) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="cb-chrome-card rounded-[28px] p-8 space-y-4">
          <span className="w-14 h-14 mx-auto rounded-2xl bg-[#E6F5F1] dark:bg-[#129E86]/20 border border-white/80 dark:border-white/15 flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7 text-[#129E86] dark:text-[#6EE7B7]" />
          </span>
          <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-white">You are signed in</h1>
          <p className="text-sm text-[#5E6673] dark:text-[#A6AEC4]">
            Signed in as <span className="text-[#111318] dark:text-white font-medium">{userProfile.email}</span>.
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="px-6 py-2.5 rounded-2xl cb-glacier-btn font-semibold text-sm cursor-pointer"
            >
              Open Dashboard
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="px-5 py-2.5 rounded-2xl cb-chrome-btn text-sm font-medium cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Signed in with Firebase Auth, completing required Pakistan profile
  if (firebaseUser && !userProfile) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 lg:py-14">
        <div className="cb-chrome-card rounded-[28px] p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4 pb-6 border-b border-black/[0.06] dark:border-white/10">
            <div>
              <p className="text-xs font-semibold text-[#0E8FA8] dark:text-[#7DD3FC]">Step 2 of 2 · Required Details</p>
              <h1 className="font-display text-2xl font-bold text-[#111318] dark:text-white mt-1">
                Complete Your Cashbook Profile
              </h1>
              <p className="text-sm text-[#5E6673] dark:text-[#A6AEC4] mt-1">
                Signed in as{' '}
                <span className="text-[#111318] dark:text-white font-mono text-xs">{firebaseUser.email}</span>
                {' · '}
                <span className={firebaseUser.emailVerified ? 'text-[#129E86] font-semibold' : 'text-[#0E8FA8] font-semibold'}>
                  {firebaseUser.emailVerified ? 'Gmail Verified' : 'Gmail Verification Pending'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="text-xs font-medium text-[#5E6673] dark:text-[#A6AEC4] hover:text-[#111318] dark:hover:text-white underline cursor-pointer shrink-0"
            >
              Sign out
            </button>
          </div>

          {!firebaseUser.emailVerified && (
            <div className="mt-5 p-4 rounded-2xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#25303B] dark:text-[#E2E8F0] leading-relaxed">
                Your Gmail must be verified before you can participate in prize pools. Click the link in your inbox, then refresh.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendVerificationEmail}
                  className="px-3 py-1.5 rounded-xl cb-chrome-btn text-[#0E8FA8] dark:text-[#7DD3FC] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Resend Link
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleRefreshEmailVerification}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl cb-glacier-btn text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleCompleteProfile} className="mt-6 space-y-5" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-fullname" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                  Full Legal Name <span className="text-[#0E8FA8]">*</span>
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  aria-describedby={fieldErrors.fullName ? 'err-fullname' : undefined}
                  maxLength={VALIDATION_LIMITS.fullNameMax}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setFieldErrors((p) => ({ ...p, fullName: undefined }));
                  }}
                  placeholder="As per CNIC"
                  className={`cb-input w-full px-3.5 py-2.5 text-sm ${
                    fieldErrors.fullName ? 'ring-2 ring-rose-400' : ''
                  }`}
                />
                {fieldErrors.fullName && (
                  <p id="err-fullname" className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="reg-dob" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                  Date of Birth (18+ Required) <span className="text-[#0E8FA8]">*</span>
                </label>
                <input
                  id="reg-dob"
                  type="date"
                  required
                  aria-invalid={Boolean(fieldErrors.dob)}
                  aria-describedby={fieldErrors.dob ? 'err-dob' : undefined}
                  value={dob}
                  onChange={(e) => {
                    setDob(e.target.value);
                    setFieldErrors((p) => ({ ...p, dob: undefined }));
                  }}
                  className={`cb-input w-full px-3.5 py-2.5 text-sm font-mono ${
                    fieldErrors.dob ? 'ring-2 ring-rose-400' : ''
                  }`}
                />
                {fieldErrors.dob && (
                  <p id="err-dob" className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                    {fieldErrors.dob}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="reg-username" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                Username <span className="text-[#5E6673] dark:text-[#94A3B8] font-normal">(optional, lowercase)</span>
              </label>
              <input
                id="reg-username"
                type="text"
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                placeholder="e.g. ahmad_swabi"
                className="cb-input w-full px-3.5 py-2.5 text-sm font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-city" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                  City in Pakistan
                </label>
                <select
                  id="reg-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="cb-input w-full px-3.5 py-2.5 text-sm"
                >
                  {PAKISTAN_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="reg-gender" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                  Gender
                </label>
                <select
                  id="reg-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as UserGender)}
                  className="cb-input w-full px-3.5 py-2.5 text-sm"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-[#F4F6F9] dark:bg-white/5 border border-black/[0.06] dark:border-white/10">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Profile preview" className="w-12 h-12 rounded-full object-cover border border-white shadow-sm" />
              ) : (
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#EAF2F7] to-[#E6F4F0] dark:from-[#0E8FA8]/25 dark:to-[#129E86]/25 border border-white/80 dark:border-white/15 flex items-center justify-center text-[#0E8FA8] dark:text-[#7DD3FC] font-bold text-sm shrink-0">
                  {(fullName || 'C').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-[#111318] dark:text-white">Profile Picture (optional, public)</p>
                <p className="text-[11px] text-[#5E6673] dark:text-[#A6AEC4]">Separate from private identity verification. New members auto-follow Official Cashbook (unfollow anytime).</p>
              </div>
              <label className="cb-chrome-btn px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5 text-[#0E8FA8]" />
                <span>{avatarBusy ? '...' : 'Upload'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>
            </div>

            <div>
              <label htmlFor="reg-phone" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                Pakistani Mobile Number (Unique per account) <span className="text-[#0E8FA8]">*</span>
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'err-phone' : undefined}
                  value={phoneRaw}
                  onChange={(e) => {
                    setPhoneRaw(e.target.value);
                    setFieldErrors((p) => ({ ...p, phone: undefined }));
                  }}
                  placeholder="0300-1234567"
                  className={`cb-input flex-1 px-3.5 py-2.5 text-sm font-mono ${
                    fieldErrors.phone ? 'ring-2 ring-rose-400' : ''
                  }`}
                />
                <button
                  type="button"
                  disabled={otpLoading}
                  onClick={handleCheckOtp}
                  className="px-4 py-2.5 rounded-2xl cb-chrome-btn text-[#0E8FA8] dark:text-[#7DD3FC] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {otpLoading ? 'Checking...' : 'Check OTP Status'}
                </button>
              </div>
              {fieldErrors.phone && (
                <p id="err-phone" className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
                  {fieldErrors.phone}
                </p>
              )}
              {otpMessage && (
                <div className="mt-2.5 p-3 rounded-2xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/20 flex items-start gap-2 text-xs text-[#25303B] dark:text-[#CBD5E1]">
                  <Info className="w-4 h-4 text-[#0E8FA8] dark:text-[#7DD3FC] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-[#111318] dark:text-white font-mono">{otpCheckedPhone}:</strong> {otpMessage}
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-[#F4F6F9] dark:bg-white/5 border border-black/[0.06] dark:border-white/10 text-xs text-[#4C5462] dark:text-[#CBD5E1] leading-relaxed flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#129E86] shrink-0 mt-0.5" />
              <span>
                Your mobile number and Gmail are locked in uniqueness indexes preventing duplicate accounts. Both must be verified before participating in approved prize pools.
              </span>
            </div>

            {authError && (
              <div className="flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            {authNotice && (
              <div className="flex items-start gap-2 text-xs text-[#129E86] dark:text-emerald-400" role="status">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authNotice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-6 rounded-2xl cb-glacier-btn disabled:opacity-50 font-semibold text-sm cursor-pointer"
            >
              {loading ? 'Saving Profile...' : 'Complete Registration'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
      <button
        type="button"
        onClick={() => onNavigate('home', 'top')}
        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl cb-chrome-btn text-xs font-semibold mb-7 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Home
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left info column */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-3">
            <BrandLogo size="lg" />
            <h1 className="font-display text-3xl font-extrabold text-[#111318] dark:text-white tracking-tight mt-2 text-balance">
              Connect, Share &amp; Explore on Cashbook
            </h1>
            <p className="mt-2 text-sm text-[#5E6673] dark:text-[#A6AEC4] leading-relaxed">
              Sign up with your name, username, and email or phone. Verify either your email address OR your Pakistani mobile number (+92) to unlock your verified account status.
            </p>
          </div>

          <div className="space-y-4 pt-4 border-t border-black/[0.06] dark:border-white/10">
            <div className="flex items-start gap-3">
              <span className="w-8 h-8 rounded-xl bg-[#E8F4F8] dark:bg-[#0E8FA8]/20 flex items-center justify-center shrink-0">
                <Mail className="w-4 h-4 text-[#0E8FA8] dark:text-[#7DD3FC]" />
              </span>
              <div className="text-xs text-[#4C5462] dark:text-[#CBD5E1]">
                <span className="font-semibold text-[#111318] dark:text-white block">Verified Gmail Required</span>
                Protected by Firebase Authentication and SHA-256 duplicate email guard.
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-8 h-8 rounded-xl bg-[#E6F5F1] dark:bg-[#129E86]/20 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4 text-[#129E86] dark:text-[#6EE7B7]" />
              </span>
              <div className="text-xs text-[#4C5462] dark:text-[#CBD5E1]">
                <span className="font-semibold text-[#111318] dark:text-white block">Verified Pakistani Mobile (+92)</span>
                Locked in a dedicated uniqueness index; never shared publicly.
              </div>
            </div>
            <div className="flex items-start gap-3">
              <span className="w-8 h-8 rounded-xl bg-[#EEF2F6] dark:bg-white/10 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-[#4F6B88] dark:text-[#94A3B8]" />
              </span>
              <div className="text-xs text-[#4C5462] dark:text-[#CBD5E1]">
                <span className="font-semibold text-[#111318] dark:text-white block">No Self-Admin Escalation</span>
                All new registrations strictly receive standard member permissions.
              </div>
            </div>
          </div>
        </div>

        {/* Right auth card */}
        <div className="lg:col-span-7">
          <div className="cb-chrome-card rounded-[28px] p-6 sm:p-8">
            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-2xl bg-[#EEF1F5] dark:bg-white/5 border border-black/[0.04] dark:border-white/10 mb-6"
              role="tablist"
              aria-label="Authentication methods"
            >
              {[
                { id: 'gmail' as const, label: 'Google Gmail' },
                { id: 'register' as const, label: 'Register' },
                { id: 'login' as const, label: 'Email Login' },
                { id: 'recovery' as const, label: 'Recovery' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => {
                    setTab(t.id);
                    clearFeedback();
                  }}
                  className={`py-2 px-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    tab === t.id
                      ? 'bg-white dark:bg-white/15 text-[#111318] dark:text-white shadow-sm'
                      : 'text-[#5E6673] dark:text-[#A6AEC4] hover:text-[#111318] dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'gmail' && (
              <div className="space-y-5">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#111318] dark:text-white">
                    Continue with Google Gmail
                  </h2>
                  <p className="text-xs text-[#5E6673] dark:text-[#A6AEC4] mt-1 leading-relaxed">
                    Fastest path with automatic Gmail verification. New members complete full name, date of birth (18+), city, and Pakistani mobile right after signing in.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleSignIn}
                  className="w-full py-3 px-5 rounded-2xl cb-glacier-btn disabled:opacity-50 font-semibold text-sm flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-[#0E8FA8]" />
                  <span>{loading ? 'Connecting to Google...' : 'Sign In / Register with Google'}</span>
                </button>

                <p className="text-[11px] text-[#6B7280] dark:text-[#94A3B8] leading-relaxed">
                  Paid prize draws remain inactive until formal legal and payment-provider approvals are completed.
                </p>
              </div>
            )}

            {tab === 'register' && (
              <form onSubmit={handleEmailRegister} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="email-reg-name" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Full Legal Name <span className="text-[#0E8FA8]">*</span>
                    </label>
                    <input
                      id="email-reg-name"
                      type="text"
                      required
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        setFieldErrors((p) => ({ ...p, fullName: undefined }));
                      }}
                      placeholder="As per CNIC"
                      className={`cb-input w-full px-3 py-2 text-sm ${
                        fieldErrors.fullName ? 'ring-2 ring-rose-400' : ''
                      }`}
                    />
                    {fieldErrors.fullName && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.fullName}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="email-reg-dob" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Date of Birth (18+) <span className="text-[#0E8FA8]">*</span>
                    </label>
                    <input
                      id="email-reg-dob"
                      type="date"
                      required
                      aria-invalid={Boolean(fieldErrors.dob)}
                      value={dob}
                      onChange={(e) => {
                        setDob(e.target.value);
                        setFieldErrors((p) => ({ ...p, dob: undefined }));
                      }}
                      className={`cb-input w-full px-3 py-2 text-sm font-mono ${
                        fieldErrors.dob ? 'ring-2 ring-rose-400' : ''
                      }`}
                    />
                    {fieldErrors.dob && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.dob}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label htmlFor="email-reg-username" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                    Username <span className="text-[#5E6673] dark:text-[#94A3B8] font-normal">(optional)</span>
                  </label>
                  <input
                    id="email-reg-username"
                    type="text"
                    maxLength={24}
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder="e.g. ahmad_swabi"
                    className="cb-input w-full px-3 py-2 text-sm font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="email-reg-phone" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Pakistani Mobile <span className="text-[#0E8FA8]">*</span>
                    </label>
                    <input
                      id="email-reg-phone"
                      type="tel"
                      required
                      aria-invalid={Boolean(fieldErrors.phone)}
                      value={phoneRaw}
                      onChange={(e) => {
                        setPhoneRaw(e.target.value);
                        setFieldErrors((p) => ({ ...p, phone: undefined }));
                      }}
                      placeholder="0300-1234567"
                      className={`cb-input w-full px-3 py-2 text-sm font-mono ${
                        fieldErrors.phone ? 'ring-2 ring-rose-400' : ''
                      }`}
                    />
                    {fieldErrors.phone && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.phone}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="email-reg-city" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      City
                    </label>
                    <select
                      id="email-reg-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="cb-input w-full px-3 py-2 text-sm"
                    >
                      {PAKISTAN_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="email-reg-gender" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Gender
                    </label>
                    <select
                      id="email-reg-gender"
                      value={gender}
                      onChange={(e) => setGender(e.target.value as UserGender)}
                      className="cb-input w-full px-3 py-2 text-sm"
                    >
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className="w-full cb-chrome-btn px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5 text-[#0E8FA8]" />
                      <span>{avatarBusy ? 'Processing...' : avatarUrl ? 'Profile Picture Added' : 'Upload Profile Picture'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleAvatarUpload(e.target.files?.[0])}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <p className="text-[11px] text-[#5E6673] dark:text-[#94A3B8]">
                  New accounts automatically follow the official Cashbook owner account for updates. You can unfollow anytime. Consent-based identity verification is available inside your Dashboard after sign-up.
                </p>

                <div>
                  <label htmlFor="email-reg-gmail" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                    Gmail Address <span className="text-[#0E8FA8]">*</span>
                  </label>
                  <input
                    id="email-reg-gmail"
                    type="email"
                    required
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={emailInput}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    placeholder="yourname@gmail.com"
                    className={`cb-input w-full px-3 py-2 text-sm ${
                      fieldErrors.email ? 'ring-2 ring-rose-400' : ''
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.email}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label htmlFor="email-reg-pass" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Password (min 8 chars) <span className="text-[#0E8FA8]">*</span>
                    </label>
                    <input
                      id="email-reg-pass"
                      type="password"
                      required
                      aria-invalid={Boolean(fieldErrors.password)}
                      value={passwordInput}
                      onChange={(e) => {
                        setPasswordInput(e.target.value);
                        setFieldErrors((p) => ({ ...p, password: undefined }));
                      }}
                      placeholder="Create strong password"
                      className={`cb-input w-full px-3 py-2 text-sm ${
                        fieldErrors.password ? 'ring-2 ring-rose-400' : ''
                      }`}
                    />
                    {fieldErrors.password && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.password}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="email-reg-confirm" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1">
                      Confirm Password <span className="text-[#0E8FA8]">*</span>
                    </label>
                    <input
                      id="email-reg-confirm"
                      type="password"
                      required
                      aria-invalid={Boolean(fieldErrors.confirmPassword)}
                      value={confirmPasswordInput}
                      onChange={(e) => {
                        setConfirmPasswordInput(e.target.value);
                        setFieldErrors((p) => ({ ...p, confirmPassword: undefined }));
                      }}
                      placeholder="Repeat password"
                      className={`cb-input w-full px-3 py-2 text-sm ${
                        fieldErrors.confirmPassword ? 'ring-2 ring-rose-400' : ''
                      }`}
                    />
                    {fieldErrors.confirmPassword && (
                      <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.confirmPassword}</p>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-5 rounded-2xl cb-glacier-btn disabled:opacity-50 font-semibold text-sm cursor-pointer"
                >
                  {loading ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>
            )}

            {tab === 'login' && (
              <form onSubmit={handleEmailSignIn} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                    Gmail Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={emailInput}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    placeholder="yourname@gmail.com"
                    className={`cb-input w-full px-3.5 py-2.5 text-sm ${
                      fieldErrors.email ? 'ring-2 ring-rose-400' : ''
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.email}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    aria-invalid={Boolean(fieldErrors.password)}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      setFieldErrors((p) => ({ ...p, password: undefined }));
                    }}
                    placeholder="Enter password"
                    className={`cb-input w-full px-3.5 py-2.5 text-sm ${
                      fieldErrors.password ? 'ring-2 ring-rose-400' : ''
                    }`}
                  />
                  {fieldErrors.password && (
                    <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.password}</p>
                  )}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setTab('recovery');
                      clearFeedback();
                    }}
                    className="text-xs font-semibold text-[#0E8FA8] hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-5 rounded-2xl cb-glacier-btn disabled:opacity-50 font-semibold text-sm cursor-pointer"
                >
                  {loading ? 'Signing In...' : 'Sign In'}
                </button>
              </form>
            )}

            {tab === 'recovery' && (
              <form onSubmit={handlePasswordRecovery} className="space-y-4" noValidate>
                <div className="flex items-start gap-2.5 text-xs text-[#5E6673] dark:text-[#A6AEC4]">
                  <KeyRound className="w-4 h-4 text-[#0E8FA8] shrink-0 mt-0.5" />
                  <span>
                    Request a password reset email for Email/Password accounts. Google Sign-In accounts manage recovery directly in Google Account settings.
                  </span>
                </div>
                <div>
                  <label htmlFor="recovery-email" className="block text-xs font-semibold text-[#2E3542] dark:text-[#CBD5E1] mb-1.5">
                    Registered Gmail
                  </label>
                  <input
                    id="recovery-email"
                    type="email"
                    required
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={emailInput}
                    onChange={(e) => {
                      setEmailInput(e.target.value);
                      setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    placeholder="yourname@gmail.com"
                    className={`cb-input w-full px-3.5 py-2.5 text-sm ${
                      fieldErrors.email ? 'ring-2 ring-rose-400' : ''
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{fieldErrors.email}</p>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-5 rounded-2xl cb-glacier-btn disabled:opacity-50 font-semibold text-sm cursor-pointer"
                >
                  {loading ? 'Sending...' : 'Send Recovery Link'}
                </button>
              </form>
            )}

            {authError && (
              <div className="mt-5 p-3 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            {authNotice && (
              <div className="mt-5 p-3 rounded-2xl bg-[#EEF6F9] dark:bg-[#0E8FA8]/15 border border-[#0E8FA8]/25 flex items-start gap-2 text-xs text-[#25303B] dark:text-[#E2E8F0]" role="status">
                <Info className="w-4 h-4 text-[#0E8FA8] dark:text-[#7DD3FC] shrink-0 mt-0.5" />
                <span>{authNotice}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
