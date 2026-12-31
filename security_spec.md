# Security Specification: NDF App (Stage 1)

## Data Invariants
1. A new `users/{uid}` document can only be created by the matching authenticated user with `role: "client"`, `status: "pending"`, and `guardianConsent: true`.
2. Clients can never read or list another client's `users`, `students`, `fees`, `devices`, or `notifications`.
3. Pending clients cannot create, modify, or soft-remove `students` after initial registration submission.
4. Rejected clients can edit and resubmit their registration (transitioning `status` strictly from `rejected` to `pending`) and update their student record.
5. Approved clients can add, edit, and soft-remove (`active: false`) their own students, never hard-delete.
6. Only an authenticated user whose `users/{uid}.role == "owner"` can approve/reject users, write `batches`, `holidays`, `extraClasses`, `content`, `settings`, or mark `fees` as `paid`.
7. Clients can transition a `fees` record only from `due` to `pending` with `method` in `["online", "cash"]` and `paidTappedAt == request.time`.
8. Every write validates required/allowed keys, string bounds, enum values, array bounds, and server timestamps (`request.time`).

## Dirty Dozen Attack Payloads (All must be DENIED)
1. Client creates `users/{uid}` with `role: "owner"`.
2. Client creates `users/{uid}` with `status: "approved"`.
3. Client creates `users/{uid}` with `guardianConsent: false`.
4. Client updates own `users/{uid}` to set `role: "owner"` or `status: "approved"` (when not owner).
5. Client reads another user's `users/{otherUid}`.
6. Client lists `students` without filtering `userId == request.auth.uid`.
7. Pending client updates their own student's `batchIds` or adds a second student.
8. Client updates a student with a shadow field `isVerified: true` or `batchIds` of length 11.
9. Client writes to `batches/ay07`, `content/rules`, or `settings/app`.
10. Client updates a `fees` document from `due` directly to `paid`.
11. Client creates `users/{uid}` with fake client-supplied `createdAt` not equal to `request.time`.
12. Client injects a 1.5KB string into a document ID or `name` field (> 80 chars).
