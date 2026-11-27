import type { UserProfile } from '../types/scanner';

export interface SubscriptionSummary {
  hasAccess: boolean;
  isTrial: boolean;
  isPaid: boolean;
  isExpired: boolean;
  daysRemaining: number;
  hoursRemaining: number;
  expiresAtMs: number;
  label: string;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function getSubscriptionSummary(
  profile: UserProfile | null,
  simulateTrialExpired = false
): SubscriptionSummary {
  if (!profile) {
    return {
      hasAccess: false,
      isTrial: false,
      isPaid: false,
      isExpired: true,
      daysRemaining: 0,
      hoursRemaining: 0,
      expiresAtMs: 0,
      label: 'No active plan',
    };
  }

  const now = Date.now();

  if (profile.plan === 'monthly' || profile.plan === 'annual') {
    const paidEnd = profile.paidUntilMs || 0;
    const isActive = profile.subscriptionStatus === 'active' && paidEnd > now;
    const diffMs = Math.max(0, paidEnd - now);
    const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    const hours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

    return {
      hasAccess: isActive,
      isTrial: false,
      isPaid: true,
      isExpired: !isActive,
      daysRemaining: days,
      hoursRemaining: hours,
      expiresAtMs: paidEnd,
      label:
        profile.plan === 'annual'
          ? `Annual Pro (${profile.currencySymbol}50,000 / year)`
          : `Monthly Pro (${profile.currencySymbol}5,000 / month)`,
    };
  }

  // 7-day free trial
  const startedMs = profile.trialStartedAt?.toMillis?.() ?? now;
  const trialEndMs = startedMs + SEVEN_DAYS_MS;
  const diffMs = simulateTrialExpired ? 0 : Math.max(0, trialEndMs - now);
  const isActive = !simulateTrialExpired && profile.subscriptionStatus === 'active' && diffMs > 0;
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor((diffMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

  return {
    hasAccess: isActive,
    isTrial: true,
    isPaid: false,
    isExpired: !isActive,
    daysRemaining: days,
    hoursRemaining: hours,
    expiresAtMs: trialEndMs,
    label: isActive ? '7-Day Free Trial' : 'Free Trial Ended',
  };
}

export function formatAmount(amount: number, currencySymbol: string): string {
  const formatted = amount.toLocaleString('en-US');
  return `${currencySymbol}${formatted}`;
}
