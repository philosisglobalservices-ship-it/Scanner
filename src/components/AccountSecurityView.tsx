import { useState, type FormEvent } from 'react';
import { signOut } from 'firebase/auth';
import {
  CreditCard,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { updateProfilePreferences } from '../lib/cloudStore';
import { hashVaultPin } from '../lib/passwordStrength';
import type { SubscriptionSummary } from '../lib/subscriptionUtils';
import type { InAppPurchaseRecord, UserProfile } from '../types/scanner';

interface AccountSecurityViewProps {
  profile: UserProfile;
  summary: SubscriptionSummary;
  purchases: InAppPurchaseRecord[];
  simulateTrialExpired: boolean;
  onToggleSimulateExpired: () => void;
  onOpenSubscription: () => void;
  onLockVaultNow: () => void;
}

export function AccountSecurityView({
  profile,
  summary,
  purchases,
  simulateTrialExpired,
  onToggleSimulateExpired,
  onOpenSubscription,
  onLockVaultNow,
}: AccountSecurityViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [newPin, setNewPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      await updateProfilePreferences(profile.uid, {
        displayName,
        currencySymbol: profile.currencySymbol,
      });
      setStatusMsg('Account profile updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSetVaultPin(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (!/^\d{4,6}$/.test(newPin)) {
      setErrorMsg('Enter a 4 to 6 digit numeric passcode.');
      return;
    }
    setSaving(true);
    try {
      const hashed = await hashVaultPin(newPin, profile.uid);
      await updateProfilePreferences(profile.uid, {
        displayName: profile.displayName,
        currencySymbol: profile.currencySymbol,
        vaultPinHash: hashed,
      });
      setNewPin('');
      setStatusMsg('Personal Cloud Vault passcode enabled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save passcode.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveVaultPin() {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      await updateProfilePreferences(profile.uid, {
        displayName: profile.displayName,
        currencySymbol: profile.currencySymbol,
        vaultPinHash: '',
      });
      setStatusMsg('Vault passcode removed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove passcode.');
    } finally {
      setSaving(false);
    }
  }

  const providerLabel =
    auth.currentUser?.providerData?.[0]?.providerId === 'google.com'
      ? 'Google Verified Sign-In'
      : 'Strong Email & Password';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">Account, Security &amp; Plan</h1>
        <p className="text-xs text-slate-500">
          Manage your verified login details, cloud vault passcode, and in-app subscription.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {statusMsg}
        </div>
      )}

      {/* Subscription & 7-Day Trial Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <CreditCard className="w-4 h-4 text-blue-700" />
              <span>{summary.label}</span>
            </div>
            <p className="text-xs text-slate-600 tabular-nums">
              {summary.hasAccess
                ? `${summary.daysRemaining} days, ${summary.hoursRemaining} hours remaining in current period`
                : 'Access paused. Subscribe for 5,000/month or 50,000/year to unlock exports & cloud saves.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSubscription}
            className="min-h-[44px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
          >
            {summary.isPaid && summary.hasAccess ? 'Manage Subscription' : 'Subscribe via In-App Purchase'}
          </button>
        </div>

        {profile.plan === 'trial' && (
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500">
              Test post-trial in-app purchase paywall behavior:
            </span>
            <button
              type="button"
              onClick={onToggleSimulateExpired}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold whitespace-nowrap"
            >
              {simulateTrialExpired ? 'Restore Active 7-Day Trial' : 'Preview Trial Expired'}
            </button>
          </div>
        )}

        {purchases.length > 0 && (
          <div className="pt-3 border-t border-slate-100 text-xs text-slate-600">
            Latest verified receipt: <span className="font-mono">{purchases[0].purchaseId}</span> ({purchases[0].paymentProvider})
          </div>
        )}
      </div>

      {/* Strong Login Profile */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Verified Account &amp; Login Security</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div>
            <p className="text-slate-500">Verified Email</p>
            <p className="font-semibold text-slate-900 flex items-center gap-1.5 mt-0.5">
              <MailCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span className="truncate">{profile.email}</span>
            </p>
          </div>
          <div>
            <p className="text-slate-500">Authentication Method</p>
            <p className="font-semibold text-slate-900 mt-0.5">{providerLabel}</p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSaveName(e)} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={120}
            aria-label="Account display name"
            className="flex-1 min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
          >
            Save Name
          </button>
        </form>
      </div>

      {/* Personal Cloud Vault Passcode */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <KeyRound className="w-4 h-4 text-slate-700" />
            <span>Cloud Vault Passcode Lock</span>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {profile.vaultPinHash ? 'Enabled' : 'Off'}
          </span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          Require a 4–6 digit security PIN whenever opening your Personal Cloud Vault on shared devices.
        </p>

        {profile.vaultPinHash ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onLockVaultNow}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock Vault Now</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleRemoveVaultPin()}
              className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl flex items-center gap-2"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Disable Passcode</span>
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSetVaultPin(e)} className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Set 4–6 digit PIN"
              className="flex-1 min-h-[44px] px-3.5 py-2 border border-slate-300 rounded-xl text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={saving || newPin.length < 4}
              className="min-h-[44px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
            >
              Enable Vault PIN
            </button>
          </form>
        )}
      </div>

      {/* Sign Out */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void signOut(auth)}
          className="min-h-[44px] px-5 py-2.5 border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-slate-800 text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
}
