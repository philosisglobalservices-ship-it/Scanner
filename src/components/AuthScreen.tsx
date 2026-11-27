import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Lock,
  MailCheck,
  RefreshCw,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from '../lib/firebase';
import { evaluatePasswordStrength } from '../lib/passwordStrength';

interface AuthScreenProps {
  unverifiedUser: User | null;
}

export function AuthScreen({ unverifiedUser }: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [providerNotEnabledHelp, setProviderNotEnabledHelp] = useState(false);
  const [unauthorizedDomainHelp, setUnauthorizedDomainHelp] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const strength = evaluatePasswordStrength(password);
  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname : '';

  async function handleCopyHostname() {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  }

  async function handleGoogleSignIn() {
    setErrorMsg(null);
    setInfoMsg(null);
    setProviderNotEnabledHelp(false);
    setUnauthorizedDomainHelp(false);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/unauthorized-domain') {
        setUnauthorizedDomainHelp(true);
        setErrorMsg(
          `This domain (${currentHostname || 'current host'}) is not yet authorized for Google Sign-In in Firebase.`
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Your mobile browser blocked the Google sign-in window. Allow pop-ups for this site and tap Continue with Google again, or sign in with email below.'
        );
      } else if (
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/cancelled-popup-request'
      ) {
        setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setProviderNotEnabledHelp(false);
    setUnauthorizedDomainHelp(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Enter your email address and password.');
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setErrorMsg('Enter your full name to create an account.');
        return;
      }
      if (!strength.isStrong) {
        setErrorMsg('Your password must meet all 5 strong password requirements below.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: fullName.trim() });
        await sendEmailVerification(cred.user);
        setInfoMsg('Verification email sent. Check your inbox to activate your personal cloud.');
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/operation-not-allowed') {
        setProviderNotEnabledHelp(true);
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in your Firebase project. Follow the quick steps below or sign in with Google.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        setUnauthorizedDomainHelp(true);
        setErrorMsg(
          `This domain (${currentHostname || 'current host'}) is not yet authorized in Firebase.`
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setErrorMsg('Incorrect email or password. Please check your login details.');
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg('An account already exists with this email. Switch to Sign In.');
      } else if (code === 'auth/weak-password') {
        setErrorMsg('Please choose a stronger password.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword() {
    setErrorMsg(null);
    setInfoMsg(null);
    setUnauthorizedDomainHelp(false);
    if (!email.trim()) {
      setErrorMsg('Enter your email address above first to receive a password reset link.');
      return;
    }
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfoMsg('Password reset instructions sent to your email address.');
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/unauthorized-domain') {
        setUnauthorizedDomainHelp(true);
        setErrorMsg(
          `This domain (${currentHostname || 'current host'}) must be added to Firebase Authorized domains.`
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Could not send password reset email.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResendVerification() {
    if (!unverifiedUser) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await sendEmailVerification(unverifiedUser);
      setInfoMsg('A fresh verification email has been sent.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend verification email.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckVerified() {
    if (!unverifiedUser) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      await reload(unverifiedUser);
      if (auth.currentUser?.emailVerified) {
        window.location.reload();
      } else {
        setErrorMsg('Email is still unverified. Click the link in your inbox, then tap Refresh.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to refresh verification status.');
    } finally {
      setLoading(false);
    }
  }

  if (unverifiedUser) {
    return (
      <div className="min-h-screen min-h-dvh bg-slate-50 flex items-center justify-center pt-safe pb-safe-4 px-safe-4 py-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center">
            <MailCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">Verify your email address</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              We sent a verification link to <span className="font-semibold text-slate-900">{unverifiedUser.email}</span>. Verify your email to unlock your encrypted personal cloud vault and 7-day free trial.
            </p>
          </div>
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {infoMsg}
            </div>
          )}
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleCheckVerified}
              disabled={loading}
              className="w-full min-h-[44px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>I&apos;ve Verified — Continue</span>
            </button>
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={loading}
              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium rounded-xl transition-colors"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="w-full min-h-[44px] px-4 py-2 text-sm text-slate-600 hover:text-slate-900 font-medium"
            >
              Use a different account
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen min-h-dvh bg-slate-50 flex flex-col lg:grid lg:grid-cols-12">
      {/* Editorial / Brand Intro Column */}
      <div className="lg:col-span-6 bg-slate-900 text-white pt-safe px-safe-6 py-10 sm:px-12 lg:px-16 lg:py-16 flex flex-col justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center shrink-0">
            <ScanLine className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight">Quick Scanner</span>
        </div>

        <div className="my-10 lg:my-0 max-w-lg space-y-6">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight text-balance">
            Scan documents cleanly. Export to PDF, Word, and JPG in seconds.
          </h1>
          <p className="text-slate-300 text-base leading-relaxed">
            Capture paper contracts, invoices, IDs, and handwritten notes from your camera or photo library, extract editable text, and store every scan securely in your personal cloud.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="border border-slate-800 rounded-2xl p-4 bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-2 text-blue-400 text-sm font-semibold">
                <FileText className="w-4 h-4" />
                <span>Direct Conversions</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Multi-page PDF, editable Word (.docx), and crisp enhanced JPG exports.
              </p>
            </div>
            <div className="border border-slate-800 rounded-2xl p-4 bg-slate-950/40 space-y-1.5">
              <div className="flex items-center gap-2 text-blue-400 text-sm font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>Private Cloud Vault</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                7-day free trial included. Upgrade anytime for 5,000/mo or 50,000/yr.
              </p>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-400 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5" />
          <span>Protected by verified authentication and per-user cloud isolation</span>
        </div>
      </div>

      {/* Authentication Card Column */}
      <div className="lg:col-span-6 flex items-center justify-center px-safe-6 pt-6 pb-safe-4 sm:p-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-slate-900">
              {mode === 'signin' ? 'Sign in to Quick Scanner' : 'Create your strong account'}
            </h2>
            <p className="text-sm text-slate-500">
              Start with a 7-day free trial. Every file stays private to your account.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full min-h-[48px] px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold text-slate-800 flex items-center justify-center gap-3 transition-colors disabled:opacity-50"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="px-3 text-xs text-slate-400">or use email &amp; strong password</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
                setProviderNotEnabledHelp(false);
                setUnauthorizedDomainHelp(false);
              }}
              className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'signin'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
                setProviderNotEnabledHelp(false);
                setUnauthorizedDomainHelp(false);
              }}
              className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
              {infoMsg}
            </div>
          )}

          {unauthorizedDomainHelp && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2.5">
              <p className="font-semibold">Authorize this domain in Firebase Console:</p>
              {currentHostname && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-white border border-amber-200 rounded-lg">
                  <span className="font-mono text-[11px] text-slate-800 truncate">
                    {currentHostname}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyHostname}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold transition-colors"
                  >
                    {copiedDomain ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              )}
              <ol className="list-decimal list-inside space-y-1 text-amber-900 leading-relaxed">
                <li>
                  Open Firebase Console for project{' '}
                  <span className="font-mono font-semibold">{firebaseConfig.projectId}</span>.
                </li>
                <li>Go to Authentication &rarr; Settings &rarr; Authorized domains.</li>
                <li>Tap Add domain, paste the domain above, and save.</li>
              </ol>
              <p className="text-[11px] text-amber-800">
                Email &amp; password sign-in works without domain allowlisting once enabled under Authentication &rarr; Sign-in method.
              </p>
            </div>
          )}

          {providerNotEnabledHelp && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
              <p className="font-semibold">Enable Email/Password in Firebase Console:</p>
              <ol className="list-decimal list-inside space-y-1 text-amber-800">
                <li>Open Firebase Console &rarr; Authentication &rarr; Sign-in method.</li>
                <li>Click Add new provider &rarr; Email/Password &rarr; Enable &amp; Save.</li>
                <li>Or tap Continue with Google above for instant verified access.</li>
              </ol>
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                  Password
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={handleResetPassword}
                    className="text-xs font-medium text-blue-700 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Min 10 chars, mixed case, number & symbol' : 'Enter your password'}
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-800"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Strong Password Check</span>
                  <span className="tabular-nums font-medium text-slate-600">{strength.score}/5</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((step) => (
                    <div
                      key={step}
                      className={`h-1.5 rounded-full transition-colors ${
                        strength.score >= step
                          ? strength.isStrong
                            ? 'bg-emerald-600'
                            : 'bg-blue-600'
                          : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600">
                  <li className="flex items-center gap-1.5">
                    <Check className={`w-3.5 h-3.5 ${strength.checks.minLength ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span>10+ characters</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Check className={`w-3.5 h-3.5 ${strength.checks.hasUpper ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span>Uppercase letter</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Check className={`w-3.5 h-3.5 ${strength.checks.hasLower ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span>Lowercase letter</span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Check className={`w-3.5 h-3.5 ${strength.checks.hasDigit ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span>Number (0-9)</span>
                  </li>
                  <li className="flex items-center gap-1.5 sm:col-span-2">
                    <Check className={`w-3.5 h-3.5 ${strength.checks.hasSpecial ? 'text-emerald-600' : 'text-slate-300'}`} />
                    <span>Special symbol (!@#$%^&amp;*)</span>
                  </li>
                </ul>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
            >
              {loading
                ? 'Authenticating...'
                : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account & Start 7-Day Trial'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
