import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BLUEPRINT_LIMITS,
  type ExportFormat,
  type FilterMode,
  type InAppPurchaseRecord,
  type PaymentProvider,
  type ScanCategory,
  type ScanDocumentRecord,
  type ScanPageRecord,
  type UserProfile,
  type WorkingScanPage,
} from '../types/scanner';
import { db, handleFirestoreError, OperationType } from './firebase';

function assertValidId(id: string, label: string): void {
  if (!id || id.length > 128 || !BLUEPRINT_LIMITS.ID_PATTERN.test(id)) {
    throw new Error(`Invalid ${label} identifier.`);
  }
}

export async function ensureUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  assertValidId(params.uid, 'user');
  const path = `users/${params.uid}`;
  const ref = doc(db, 'users', params.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const safeEmail = params.email.trim().slice(0, BLUEPRINT_LIMITS.EMAIL_MAX);
    const safeName =
      params.displayName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) ||
      safeEmail.split('@')[0] ||
      'Quick Scanner User';

    const newProfile = {
      uid: params.uid,
      email: safeEmail,
      displayName: safeName,
      plan: 'trial' as const,
      subscriptionStatus: 'active' as const,
      trialDurationDays: 7,
      paidUntilMs: 0,
      currencySymbol: '₦',
      trialStartedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, newProfile);
    const createdSnap = await getDoc(ref);
    return createdSnap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  assertValidId(uid, 'user');
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function updateProfilePreferences(
  uid: string,
  updates: { displayName: string; currencySymbol: string; vaultPinHash?: string }
): Promise<void> {
  assertValidId(uid, 'user');
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      displayName: updates.displayName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'User',
      currencySymbol: updates.currencySymbol.trim().slice(0, BLUEPRINT_LIMITS.CURRENCY_MAX) || '₦',
      updatedAt: serverTimestamp(),
    };
    if (updates.vaultPinHash !== undefined) {
      payload.vaultPinHash = updates.vaultPinHash.slice(0, BLUEPRINT_LIMITS.PIN_HASH_MAX);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserScans(
  uid: string,
  onData: (scans: ScanDocumentRecord[]) => void
): Unsubscribe {
  assertValidId(uid, 'user');
  const path = `users/${uid}/scans`;
  const q = query(
    collection(db, 'users', uid, 'scans'),
    where('ownerId', '==', uid),
    orderBy('updatedAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<ScanDocumentRecord, 'id'>),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveScanToCloud(params: {
  uid: string;
  scanId?: string;
  title: string;
  category: ScanCategory;
  extractedText: string;
  structuredSummary: string;
  filterMode: FilterMode;
  defaultFormat: ExportFormat;
  thumbnailData: string;
  pages: WorkingScanPage[];
}): Promise<string> {
  assertValidId(params.uid, 'user');
  const scanId =
    params.scanId && BLUEPRINT_LIMITS.ID_PATTERN.test(params.scanId)
      ? params.scanId
      : `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  assertValidId(scanId, 'scan');

  const safePages = params.pages.slice(0, BLUEPRINT_LIMITS.MAX_PAGES_PER_SCAN);
  if (safePages.length === 0) {
    throw new Error('Cannot save a scan with zero pages.');
  }

  const totalBytes = safePages.reduce((acc, p) => acc + p.processedDataUrl.length, 0);
  const scanRef = doc(db, 'users', params.uid, 'scans', scanId);
  const path = `users/${params.uid}/scans/${scanId}`;

  try {
    const batch = writeBatch(db);
    const existingSnap = await getDoc(scanRef);

    const scanDocData = {
      ownerId: params.uid,
      title: params.title.trim().slice(0, BLUEPRINT_LIMITS.TITLE_MAX) || 'Untitled Scan',
      category: params.category,
      pageCount: safePages.length,
      extractedText: params.extractedText.slice(0, BLUEPRINT_LIMITS.EXTRACTED_TEXT_MAX),
      structuredSummary: params.structuredSummary.slice(0, BLUEPRINT_LIMITS.SUMMARY_MAX),
      filterMode: params.filterMode,
      defaultFormat: params.defaultFormat,
      thumbnailData: params.thumbnailData.slice(0, BLUEPRINT_LIMITS.THUMBNAIL_MAX),
      fileSizeBytes: Math.min(20000000, Math.max(0, Math.round(totalBytes))),
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      batch.update(scanRef, scanDocData);
      // Remove old page docs before writing updated pages
      const oldPagesSnap = await getDocs(
        query(
          collection(db, 'users', params.uid, 'scans', scanId, 'pages'),
          where('ownerId', '==', params.uid)
        )
      );
      oldPagesSnap.forEach((pDoc) => {
        batch.delete(pDoc.ref);
      });
    } else {
      batch.set(scanRef, {
        ...scanDocData,
        createdAt: serverTimestamp(),
      });
    }

    safePages.forEach((page, idx) => {
      const pageId = `page_${idx}_${Date.now()}`;
      const pageRef = doc(db, 'users', params.uid, 'scans', scanId, 'pages', pageId);
      batch.set(pageRef, {
        ownerId: params.uid,
        scanId,
        pageIndex: idx,
        imageData: page.processedDataUrl.slice(0, BLUEPRINT_LIMITS.PAGE_IMAGE_MAX),
        width: Math.max(1, Math.min(8000, Math.round(page.width))),
        height: Math.max(1, Math.min(8000, Math.round(page.height))),
        createdAt: serverTimestamp(),
      });
    });

    await batch.commit();
    return scanId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchScanPages(uid: string, scanId: string): Promise<ScanPageRecord[]> {
  assertValidId(uid, 'user');
  assertValidId(scanId, 'scan');
  const path = `users/${uid}/scans/${scanId}/pages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'scans', scanId, 'pages'),
      where('ownerId', '==', uid),
      orderBy('pageIndex', 'asc')
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ScanPageRecord, 'id'>),
      id: d.id,
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteScanFromCloud(uid: string, scanId: string): Promise<void> {
  assertValidId(uid, 'user');
  assertValidId(scanId, 'scan');
  const path = `users/${uid}/scans/${scanId}`;
  try {
    const pagesSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'scans', scanId, 'pages'),
        where('ownerId', '==', uid)
      )
    );
    const batch = writeBatch(db);
    pagesSnap.forEach((pDoc) => {
      batch.delete(pDoc.ref);
    });
    batch.delete(doc(db, 'users', uid, 'scans', scanId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePurchases(
  uid: string,
  onData: (purchases: InAppPurchaseRecord[]) => void
): Unsubscribe {
  assertValidId(uid, 'user');
  const path = `users/${uid}/purchases`;
  const q = query(
    collection(db, 'users', uid, 'purchases'),
    where('ownerId', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Omit<InAppPurchaseRecord, 'id'>),
        id: d.id,
      }));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function recordVerifiedPurchase(params: {
  uid: string;
  purchaseId: string;
  plan: 'monthly' | 'annual';
  amount: number;
  periodDays: number;
  paidUntilMs: number;
  currencyLabel: string;
  paymentProvider: PaymentProvider;
  receiptSignature: string;
}): Promise<void> {
  assertValidId(params.uid, 'user');
  assertValidId(params.purchaseId, 'purchase');
  const path = `users/${params.uid}/purchases/${params.purchaseId}`;

  try {
    const batch = writeBatch(db);
    const purchaseRef = doc(db, 'users', params.uid, 'purchases', params.purchaseId);
    const userRef = doc(db, 'users', params.uid);

    batch.set(purchaseRef, {
      ownerId: params.uid,
      purchaseId: params.purchaseId,
      plan: params.plan,
      amount: params.amount,
      currencyLabel: params.currencyLabel.slice(0, 16),
      paymentProvider: params.paymentProvider,
      receiptSignature: params.receiptSignature.slice(0, 128),
      status: 'verified',
      periodDays: params.periodDays,
      createdAt: serverTimestamp(),
    });

    batch.update(userRef, {
      plan: params.plan,
      subscriptionStatus: 'active',
      paidUntilMs: params.paidUntilMs,
      activePurchaseId: params.purchaseId,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cancelActiveSubscription(
  uid: string,
  activePurchaseId?: string
): Promise<void> {
  assertValidId(uid, 'user');
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      subscriptionStatus: 'canceled',
      updatedAt: serverTimestamp(),
    });
    if (activePurchaseId && BLUEPRINT_LIMITS.ID_PATTERN.test(activePurchaseId)) {
      batch.update(doc(db, 'users', uid, 'purchases', activePurchaseId), {
        status: 'canceled',
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
