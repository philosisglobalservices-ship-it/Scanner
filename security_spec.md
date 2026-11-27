# Quick Scanner — Security Specification & Threat Invariants

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every `/users/{userId}` document and subcollection (`/scans`, `/scans/{scanId}/pages`, `/purchases`) is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Master Gate Parent Existence**: No `ScanDocument`, `ScanPage`, or `InAppPurchase` record can be created unless the parent `/users/{userId}` (and `/scans/{scanId}` for pages) exists.
3. **Temporal Integrity**: All `createdAt`, `updatedAt`, and `trialStartedAt` timestamps MUST equal `request.time`. Client-forged timestamps are rejected.
4. **Trial Integrity**: Every newly created `UserProfile` starts on `plan == 'trial'`, `trialDurationDays == 7`, `paidUntilMs == 0`, and `subscriptionStatus == 'active'`.
5. **IAP Amount Integrity**: Every `InAppPurchase` must match exact pricing (`plan == 'monthly'` requires `amount == 5000 && periodDays == 30`; `plan == 'annual'` requires `amount == 50000 && periodDays == 365`).
6. **Immutable Identity & Creation Fields**: `uid`, `ownerId`, `scanId`, `purchaseId`, `createdAt`, `trialStartedAt`, and `trialDurationDays` cannot be mutated after creation.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: `get` or `create` on `/users/u1` with `auth == null`.
2. **Unverified Email Write**: `create` on `/users/u1` where `auth.token.email_verified == false`.
3. **Cross-Tenant Profile Read**: User `u2` attempting `get` on `/users/u1`.
4. **Cross-Tenant Scan List**: User `u2` attempting `list` on `/users/u1/scans`.
5. **Forged OwnerId on Scan Create**: User `u1` creating `/users/u1/scans/s1` with `ownerId: "u2"`.
6. **Ghost Field Injection (Shadow Update)**: User `u1` updating `/users/u1` with an undeclared field `{ isAdmin: true }`.
7. **Trial Manipulation on Create**: User `u1` creating `/users/u1` with `plan: "annual"` or `trialDurationDays: 9999`.
8. **Forged Server Timestamp**: User `u1` creating `/users/u1/scans/s1` with `createdAt: Timestamp(2099-01-01)` instead of `serverTimestamp()`.
9. **Path ID Poisoning**: User `u1` creating `/users/u1/scans/invalid$id!` or a 300-character document ID.
10. **IAP Price Tampering**: User `u1` creating `/users/u1/purchases/p1` with `plan: "annual"` and `amount: 1`.
11. **Oversized Payload (Denial of Wallet)**: User `u1` creating a `ScanPage` with `imageData` larger than 650,000 characters.
12. **Immutable Field Mutation**: User `u1` updating `/users/u1/scans/s1` to change `ownerId` or `createdAt`.
