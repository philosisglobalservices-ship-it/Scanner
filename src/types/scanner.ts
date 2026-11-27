export type ScanCategory = 'Document' | 'Receipt' | 'ID & Card' | 'Note' | 'Photo';
export type FilterMode = 'original' | 'document' | 'grayscale' | 'high_contrast';
export type ExportFormat = 'pdf' | 'docx' | 'jpg';
export type SubscriptionPlan = 'trial' | 'monthly' | 'annual';
export type SubscriptionStatus = 'active' | 'expired' | 'canceled';
export type PaymentProvider = 'Google Play Billing' | 'App Store IAP' | 'Quick Pay Checkout';

// Constants synchronized verbatim with firebase-blueprint.json and firestore.rules
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  UID_MAX: 128,
  EMAIL_MAX: 254,
  DISPLAY_NAME_MAX: 120,
  TITLE_MAX: 160,
  EXTRACTED_TEXT_MAX: 50000,
  SUMMARY_MAX: 2000,
  THUMBNAIL_MAX: 120000,
  PAGE_IMAGE_MAX: 650000,
  MAX_PAGES_PER_SCAN: 50,
  CURRENCY_MAX: 8,
  PIN_HASH_MAX: 128,
} as const;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  plan: SubscriptionPlan;
  subscriptionStatus: SubscriptionStatus;
  trialDurationDays: number;
  paidUntilMs: number;
  activePurchaseId?: string;
  currencySymbol: string;
  vaultPinHash?: string;
  trialStartedAt?: { toMillis: () => number } | null;
  createdAt?: { toMillis: () => number } | null;
  updatedAt?: { toMillis: () => number } | null;
}

export interface ScanDocumentRecord {
  id: string;
  ownerId: string;
  title: string;
  category: ScanCategory;
  pageCount: number;
  extractedText: string;
  structuredSummary: string;
  filterMode: FilterMode;
  defaultFormat: ExportFormat;
  thumbnailData: string;
  fileSizeBytes: number;
  createdAt?: { toMillis: () => number } | null;
  updatedAt?: { toMillis: () => number } | null;
}

export interface ScanPageRecord {
  id: string;
  ownerId: string;
  scanId: string;
  pageIndex: number;
  imageData: string;
  width: number;
  height: number;
}

export interface InAppPurchaseRecord {
  id: string;
  ownerId: string;
  purchaseId: string;
  plan: 'monthly' | 'annual';
  amount: number;
  currencyLabel: string;
  paymentProvider: PaymentProvider;
  receiptSignature: string;
  status: 'verified' | 'canceled';
  periodDays: number;
  createdAt?: { toMillis: () => number } | null;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorkingScanPage {
  id: string;
  originalDataUrl: string;
  processedDataUrl: string;
  width: number;
  height: number;
  rotation: number;
  crop?: CropRect;
}

export interface OcrSection {
  heading?: string;
  paragraphs: string[];
}

export interface OcrResult {
  suggestedTitle: string;
  category: ScanCategory;
  summary: string;
  fullText: string;
  sections: OcrSection[];
}
