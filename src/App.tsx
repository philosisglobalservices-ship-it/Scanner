import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Cloud, ScanLine, ShieldCheck } from 'lucide-react';
import { AccountSecurityView } from './components/AccountSecurityView';
import { AuthScreen } from './components/AuthScreen';
import { CloudVault } from './components/CloudVault';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ScanWorkbench, type InitialScanDraft } from './components/ScanWorkbench';
import { SubscriptionModal } from './components/SubscriptionModal';
import {
  ensureUserProfile,
  subscribePurchases,
  subscribeUserProfile,
  subscribeUserScans,
} from './lib/cloudStore';
import { auth } from './lib/firebase';
import { getSubscriptionSummary } from './lib/subscriptionUtils';
import type {
  InAppPurchaseRecord,
  ScanDocumentRecord,
  UserProfile,
} from './types/scanner';

type ActiveTab = 'scan' | 'cloud' | 'account';

function QuickScannerApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [scans, setScans] = useState<ScanDocumentRecord[]>([]);
  const [purchases, setPurchases] = useState<InAppPurchaseRecord[]>([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('scan');
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [simulateTrialExpired, setSimulateTrialExpired] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [workbenchDraft, setWorkbenchDraft] = useState<InitialScanDraft | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setScans([]);
        setPurchases([]);
        setVaultUnlocked(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;

    let unsubProfile: (() => void) | undefined;
    let unsubScans: (() => void) | undefined;
    let unsubPurchases: (() => void) | undefined;

    void ensureUserProfile({
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      displayName: firebaseUser.displayName || '',
    }).then(() => {
      unsubProfile = subscribeUserProfile(firebaseUser.uid, (nextProfile) => {
        setProfile(nextProfile);
        if (nextProfile && !nextProfile.vaultPinHash) {
          setVaultUnlocked(true);
        }
      });
      unsubScans = subscribeUserScans(firebaseUser.uid, setScans);
      unsubPurchases = subscribePurchases(firebaseUser.uid, setPurchases);
    });

    return () => {
      unsubProfile?.();
      unsubScans?.();
      unsubPurchases?.();
    };
  }, [firebaseUser]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Loading Quick Scanner...</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen unverifiedUser={null} />;
  }

  if (!firebaseUser.emailVerified) {
    return <AuthScreen unverifiedUser={firebaseUser} />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Preparing your personal cloud...</div>
      </div>
    );
  }

  const subscriptionSummary = getSubscriptionSummary(profile, simulateTrialExpired);

  return (
    <div className="min-h-screen min-h-dvh bg-slate-50 flex flex-col">
      {/* Slim 3-Zone Top Bar (48px mobile height + safe-area top inset) */}
      <header className="sticky top-0 z-30 pt-safe px-safe bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto h-12 md:h-14 px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className="text-base md:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Quick Scanner
          </button>

          {/* Zone 2: Desktop single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('scan')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                activeTab === 'scan' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-700' : ''
              }`}
            >
              Scanner
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('cloud')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                activeTab === 'cloud' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-700' : ''
              }`}
            >
              Personal Cloud
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('account')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 ${
                activeTab === 'account' ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-2 decoration-blue-700' : ''
              }`}
            >
              Account &amp; Security
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setSubscriptionModalOpen(true)}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors tabular-nums"
            >
              {subscriptionSummary.isPaid && subscriptionSummary.hasAccess
                ? 'Pro Active'
                : subscriptionSummary.hasAccess
                  ? `Trial · ${subscriptionSummary.daysRemaining}d left`
                  : 'Upgrade Pro'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-safe-4 sm:px-6 pt-5 pb-nav-safe md:py-8">
        {activeTab === 'scan' && (
          <ScanWorkbench
            uid={profile.uid}
            hasAccess={subscriptionSummary.hasAccess}
            onRequireSubscription={() => setSubscriptionModalOpen(true)}
            initialDraft={workbenchDraft}
            recentScans={scans.slice(0, 3)}
            onOpenCloudVault={() => setActiveTab('cloud')}
            onClearDraft={() => setWorkbenchDraft(null)}
            onSavedToCloud={() => {
              // Keep user in workbench so they can keep exporting or view in Cloud tab
            }}
          />
        )}

        {activeTab === 'cloud' && (
          <CloudVault
            uid={profile.uid}
            scans={scans}
            vaultPinHash={profile.vaultPinHash}
            vaultUnlocked={vaultUnlocked}
            onUnlockVault={() => setVaultUnlocked(true)}
            hasAccess={subscriptionSummary.hasAccess}
            onRequireSubscription={() => setSubscriptionModalOpen(true)}
            onOpenInWorkbench={(draft) => {
              setWorkbenchDraft(draft);
              setActiveTab('scan');
            }}
            onStartNewScan={() => {
              setWorkbenchDraft(null);
              setActiveTab('scan');
            }}
          />
        )}

        {activeTab === 'account' && (
          <AccountSecurityView
            profile={profile}
            summary={subscriptionSummary}
            purchases={purchases}
            simulateTrialExpired={simulateTrialExpired}
            onToggleSimulateExpired={() => setSimulateTrialExpired((v) => !v)}
            onOpenSubscription={() => setSubscriptionModalOpen(true)}
            onLockVaultNow={() => {
              setVaultUnlocked(false);
              setActiveTab('cloud');
            }}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (56px tab row + safe-area-inset-bottom) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe px-safe"
      >
        <div className="grid grid-cols-3 h-14">
          <button
            type="button"
            onClick={() => setActiveTab('scan')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeTab === 'scan' ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <ScanLine className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight">Scanner</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cloud')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeTab === 'cloud' ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Cloud className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight">Cloud</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('account')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              activeTab === 'account' ? 'text-blue-700' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight">Account</span>
          </button>
        </div>
      </nav>

      <SubscriptionModal
        open={subscriptionModalOpen}
        onClose={() => setSubscriptionModalOpen(false)}
        profile={profile}
        summary={subscriptionSummary}
        purchases={purchases}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <QuickScannerApp />
    </ErrorBoundary>
  );
}
