# STARKAR Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Core Data Invariants
1. **PII Isolation**: Email, phone numbers, blocklists, and Lock Chat PIN hashes live exclusively inside `users_private/{userId}` and are readable only by `owner` or `admin`. Public `profiles/{userId}` contains zero PII.
2. **Role & Verification Integrity**: Users cannot self-assign `isGoldenStar: true`, `identityVerified: true`, `subscriptionTier != 'free'`, `status != 'active'`, or create `/admins/{uid}` documents.
3. **Paid Plan vs Identity Separation**: Submitting a `golden_star_applications` request creates a record with `status: 'pending'` only; only an authorized admin (`isAdmin()`) can transition it to `approved`, `rejected`, or `revoked`.
4. **Payment Integrity**: Users can only create `transactions` with `status: 'pending_verification'`. Client SDKs cannot mark transactions `verified` or `refunded`.
5. **Immutable Audit Trail**: `audit_logs` are append-only by admins; updates and deletes are unconditionally denied (`allow update, delete: if false;`).
6. **Participant-Gated Conversations**: Messages in `/conversations/{id}/messages/{msgId}` are readable/writable only by verified participants listed in the parent conversation document (or admins for lawful review).
7. **Owner & Timestamp Integrity**: Every write enforces `authorId/userId/senderId == request.auth.uid`, valid ID regex (`^[a-zA-Z0-9_\-]+$`), bounded string/list lengths, and `request.time` server timestamps.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with `PERMISSION_DENIED`)
1. **Self-Verify Profile**: `PUT /profiles/u1` with `{ isGoldenStar: true, identityVerified: true }`
2. **Self-Upgrade Subscription**: `PUT /profiles/u1` with `{ subscriptionTier: 'elite' }`
3. **Self-Grant Admin**: `POST /admins/u1` with `{ role: 'super_admin' }`
4. **Cross-User PII Read**: `GET /users_private/u2` as authenticated user `u1`
5. **Spoof Post Author**: `POST /posts/p1` as `u1` with `{ authorId: 'u2' }`
6. **Ghost Field Injection**: `POST /posts/p1` with extra `{ isFeaturedBySystem: true }`
7. **ID Poisoning**: `POST /posts/<200-char-junk-id$%#>`
8. **Fake Verified Payment**: `POST /transactions/tx1` with `{ status: 'verified', amount: 0 }`
9. **Self-Approve Golden Star**: `PATCH /golden_star_applications/a1` as applicant with `{ status: 'approved' }`
10. **Non-Participant Message Read**: `GET /conversations/c1/messages/m1` where `u1` is not in `c1.participantIds`
11. **Mutate Audit Log**: `DELETE /audit_logs/l1` or `UPDATE /audit_logs/l1` even as admin
12. **Unverified Admin Email Spoof**: Request where `token.email == 'mdsalikanwar2001@gmail.com'` and `token.email_verified == false`
