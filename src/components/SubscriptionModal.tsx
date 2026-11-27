import { useState } from 'react';
import {
  Check,
  CreditCard,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  cancelActiveSubscription,
  recordVerifiedPurchase,
  updateProfilePreferences,
} from '../lib/cloudStore';
import { formatAmount, type SubscriptionSummary } from '../lib/subscriptionUtils';
import type {
  InAppPurchaseRecord,
  PaymentProvider,
  UserProfile,
} from '../types/scanner';

interface SubscriptionModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  summary: SubscriptionSummary;
  purchases: InAppPurchaseRecord[];
}

const PROVIDERS: PaymentProvider[] = [
  'Google Play Billing',
  'App Store IAP',
  'Quick Pay Checkout',
];

const CURRENCY_OPTIONS = ['₦', '$', '¥', '₹', 'KES ', 'RWF '];

export function SubscriptionModal({
  open,
  onClose,
  profile,
  summary,
  purchases,
}: SubscriptionModalProps) {
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'annual'>('annual');
  const [provider, setProvider] = useState<PaymentProvider>('Google Play Billing');
  const [currencySymbol, setCurrencySymbol] = useState(profile.currencySymbol || '₦');
  const [processing, setProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!open) return null;

  const selectedPrice = selectedPlan === 'monthly' ? 5000 : 50000;

  async function handlePurchase() {
    setErrorMsg(null);
    setStatusMsg(null);
    setProcessing(true);

    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Please sign in again to complete your in-app purchase.');
      }

      if (currencySymbol !== profile.currencySymbol) {
        await updateProfilePreferences(profile.uid, {
          displayName: profile.displayName,
          currencySymbol,
        });
      }

      const resp = await fetch('/api/iap/verify-purchase', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          plan: selectedPlan,
          paymentProvider: provider,
          currencyLabel: currencySymbol.trim() || 'Units',
        }),
      });

      const data = (await resp.json()) as {
        purchaseId: string;
        plan: 'monthly' | 'annual';
        amount: number;
        periodDays: number;
        paidUntilMs: number;
        currencyLabel: string;
        paymentProvider: PaymentProvider;
        receiptSignature: string;
        error?: string;
      };

      if (!resp.ok) {
        throw new Error(data.error || 'In-app purchase verification failed.');
      }

      await recordVerifiedPurchase({
        uid: profile.uid,
        purchaseId: data.purchaseId,
        plan: data.plan,
        amount: data.amount,
        periodDays: data.periodDays,
        paidUntilMs: data.paidUntilMs,
        currencyLabel: data.currencyLabel,
        paymentProvider: data.paymentProvider,
        receiptSignature: data.receiptSignature,
      });

      setStatusMsg(
        `In-app purchase verified! Your ${
          selectedPlan === 'annual' ? 'Annual (50,000/yr)' : 'Monthly (5,000/mo)'
        } subscription is now active.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Purchase could not be completed.');
    } finally {
      setProcessing(false);
    }
  }

  async function handleRestorePurchases() {
    setErrorMsg(null);
    setStatusMsg(null);
    const latestVerified = purchases.find((p) => p.status === 'verified');
    if (latestVerified) {
      setStatusMsg(
        `Restored active ${latestVerified.plan} receipt (${latestVerified.purchaseId.slice(0, 14)}).`
      );
    } else {
      setStatusMsg('No active in-app purchase receipts found for this account yet.');
    }
  }

  async function handleCancelRenewal() {
    setErrorMsg(null);
    setStatusMsg(null);
    setProcessing(true);
    try {
      await cancelActiveSubscription(profile.uid, profile.activePurchaseId);
      setStatusMsg('Subscription auto-renewal canceled.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not cancel subscription.');
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="iap-modal-title"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] max-h-[92dvh] flex flex-col overflow-hidden">
        <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 shrink-0" />

        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="iap-modal-title" className="text-lg font-bold text-slate-900">
              Quick Scanner Pro Subscription
            </h2>
            <p className="text-xs text-slate-500">
              {summary.isTrial && summary.hasAccess
                ? `7-Day Free Trial active · ${summary.daysRemaining}d ${summary.hoursRemaining}h remaining`
                : summary.isPaid && summary.hasAccess
                  ? `${summary.label} · ${summary.daysRemaining} days left`
                  : '7-day trial ended · Subscribe via In-App Purchase'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close subscription dialog"
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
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

          {/* Plan Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSelectedPlan('monthly')}
              className={`text-left p-4 rounded-2xl border-2 transition-colors space-y-2 ${
                selectedPlan === 'monthly'
                  ? 'border-blue-700 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Monthly Plan</span>
                <div
                  className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    selectedPlan === 'monthly'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300'
                  }`}
                >
                  {selectedPlan === 'monthly' && <Check className="w-3 h-3" />}
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatAmount(5000, currencySymbol)}
                <span className="text-xs font-medium text-slate-500"> / month</span>
              </div>
              <p className="text-xs text-slate-500">
                Billed every 30 days after 7-day trial. Cancel anytime.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setSelectedPlan('annual')}
              className={`text-left p-4 rounded-2xl border-2 transition-colors space-y-2 ${
                selectedPlan === 'annual'
                  ? 'border-blue-700 bg-blue-50/40'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-700">Annual Plan · Save 16.7%</span>
                <div
                  className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    selectedPlan === 'annual'
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-300'
                  }`}
                >
                  {selectedPlan === 'annual' && <Check className="w-3 h-3" />}
                </div>
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatAmount(50000, currencySymbol)}
                <span className="text-xs font-medium text-slate-500"> / year</span>
              </div>
              <p className="text-xs text-slate-500">
                2 months free compared to monthly billing. Full cloud vault.
              </p>
            </button>
          </div>

          {/* Included Features */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
            <p className="text-xs font-semibold text-slate-800">Included in both plans</p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Unlimited camera &amp; photo scans</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Direct PDF, Word (.docx) &amp; JPG export</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>OCR editable text extraction</span>
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Encrypted personal cloud storage</span>
              </li>
            </ul>
          </div>

          {/* In-App Purchase Provider & Display Currency */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">In-App Purchase Channel</span>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500">Currency:</span>
                <select
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="min-h-[32px] px-2 py-1 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
                >
                  {CURRENCY_OPTIONS.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym.trim()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {PROVIDERS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setProvider(p)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    provider === p
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {p === 'Quick Pay Checkout' ? (
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{p}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Purchase History Receipts */}
          {purchases.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="text-xs font-semibold text-slate-700">Verified IAP Receipts</span>
              <div className="space-y-2">
                {purchases.slice(0, 3).map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Receipt className="w-4 h-4 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {rec.plan === 'annual' ? 'Annual Pro' : 'Monthly Pro'} &middot;{' '}
                          {rec.currencyLabel}
                          {rec.amount.toLocaleString()}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono truncate">
                          {rec.paymentProvider} &middot; {rec.purchaseId}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-700 capitalize shrink-0">
                      {rec.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Checkout Footer */}
        <div className="px-4 pt-4 pb-safe-4 sm:p-5 border-t border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
          <button
            type="button"
            disabled={processing}
            onClick={() => void handlePurchase()}
            className="w-full min-h-[48px] px-4 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold rounded-xl flex items-center justify-center gap-2 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {processing
                ? 'Verifying Purchase Receipt...'
                : `Subscribe via ${provider} · ${formatAmount(selectedPrice, currencySymbol)}`}
            </span>
          </button>

          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => void handleRestorePurchases()}
              className="min-h-[36px] px-2 text-slate-600 hover:text-slate-900 font-medium flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Restore Purchases</span>
            </button>

            {summary.isPaid && summary.hasAccess && (
              <button
                type="button"
                disabled={processing}
                onClick={() => void handleCancelRenewal()}
                className="min-h-[36px] px-2 text-red-600 hover:text-red-700 font-medium"
              >
                Cancel Renewal
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
