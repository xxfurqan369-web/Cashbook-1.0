# Cashbook Security Specification (Payload-First TDD)

## 1. Data Invariants
1. A `/users/{userId}` document belongs strictly to `userId == request.auth.uid`. Non-owners (except verified admins) can never read or list PII (`email`, `phone`, `dob`).
2. Self-registration cannot escalate privileges: `role` must be `'user'`, `phoneVerified` must be `false`, `accountStatus` must be `'pending_verification'`, and `emailVerified` must match `request.auth.token.email_verified`.
3. Every `/unique_phones/{phoneKey}` document maps one normalized Pakistani mobile number (`923XXXXXXXXX`) to exactly one `uid`.
4. Every `/participations/{participationId}` document requires `paymentStatus == 'not_charged_inactive'`, `userId == request.auth.uid`, and an existing `/prizes/{prizeId}` document. Paid entries cannot be forged from the client.
5. `/transactions/{transactionId}` records can only be created or modified by verified admins (`isAdmin()`). Clients cannot fabricate payment confirmations.
6. `/prizes/{prizeId}` and `/winners/{winnerId}` are publicly readable without PII and writable only by verified admins.
7. `/notifications/{notificationId}` list queries enforce `resource.data.userId == request.auth.uid || isAdmin()`. Users may only toggle `read` on their own notifications.
8. Admin email check (`xxfurqan369@gmail.com`) strictly requires `request.auth.token.email_verified == true`.
9. All document IDs match `^[a-zA-Z0-9_\-]+$` and are bounded to 128 chars; all timestamps strictly require `request.time`.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. Self-assigning `role: "admin"` on `POST /users/{uid}`.
2. Spoofing `emailVerified: true` or `phoneVerified: true` on `POST /users/{uid}`.
3. Reading another user's `/users/{otherUid}` document to harvest Pakistani phone numbers/emails.
4. Blanket listing `/users` as a regular authenticated user.
5. Updating `role` or `accountStatus` on own `/users/{uid}` profile.
6. Shadow field injection (`isVip: true`, `balance: 999999`) on `POST /users/{uid}` or `POST /participations/{id}`.
7. Fabricating a paid transaction with `status: "authorized_verified"` in `/transactions/{txId}` as a regular user.
8. Creating a `/participations/{id}` referencing a non-existent `prizeId` or setting `paymentStatus: "paid"`.
9. Email spoofing as `xxfurqan369@gmail.com` with `email_verified: false` to edit `/prizes/{prizeId}`.
10. Overwriting an existing `/unique_phones/923001234567` claimed by another user.
11. Injecting a 1.5KB malicious string into `prizeId` path or `fullName`.
12. Modifying a `winner` announcement or adding a fake winner as a non-admin user.
