# PulseLite Music — Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`liked`, `playlists`, `playlists/{playlistId}/tracks`, `history`) belongs strictly to the authenticated user whose `request.auth.uid == userId` and `email_verified == true`.
2. No unauthenticated or cross-user read, list, create, update, or delete is permitted anywhere.
3. Every `PlaylistTrack` requires its parent `Playlist` document to exist and belong to `request.auth.uid`.
4. All IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
5. Every string field enforces strict `.size()` bounds synchronized verbatim with `firebase-blueprint.json`.
6. `eqBands` must be a list of exactly 5 numeric values (`size() == 5`) with the first band bounded in `[-12, 12]`.
7. `createdAt`, `addedAt`, `playedAt`, and `updatedAt` must equal `request.time` on write; `createdAt`, `ownerId`/`uid`, `history.trackId`, and `history.source` are immutable on update.
8. Unknown/ghost fields are rejected on create via `keys().hasOnly(...)` and on update via `diff(existing()).affectedKeys().hasOnly(...)`.
9. URL fields (`artworkUrl`, `externalUrl`, `coverUrl`) must be empty, `http(s)://...`, or root-relative `/...` (rejecting `javascript:` and `data:` schemes).
10. Playlist `trackCount` starts at `0` on create, increments by exactly `+1` atomically with `tracks` creation (`getAfter`), and strictly decrements (or deletes the parent playlist) on `tracks` deletion.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Cross-user read of `/users/victim_uid/playlists` by `attacker_uid`.
2. Unverified email write to `/users/uid_1` (`email_verified: false`).
3. Shadow/ghost field injection on create: `{ ..., isAdmin: true }`.
4. Owner spoofing on playlist create: `{ ownerId: "victim_uid", ... }`.
5. Oversized playlist name (`name.length === 500 > 80`).
6. Invalid document ID poisoning (`playlists/bad$$id!@#`).
7. Client-forged timestamp (`createdAt: new Date("2020-01-01")`).
8. Mutating immutable `ownerId`, `createdAt`, `trackId`, or `source` on update.
9. Updating `eqBands` with 100 elements or string value (`["bad"]`).
10. Creating a `PlaylistTrack` under a non-existent `playlistId` or without incrementing `trackCount` in the same batch.
11. Unauthenticated `list` query on `/users/uid_1/liked`.
12. Injecting `javascript:alert(1)` into `artworkUrl`, `coverUrl`, or `externalUrl`.

