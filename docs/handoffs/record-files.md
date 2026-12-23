# Record files (issue #63): plan

Status: plan, not started.
Blocked by: Finpoint server storage, a separate feature that stores all of a user's data on
Finpoint servers. Record files can only start once that has shipped, so this stays open for a long time.

## Goal

Keep receipts, invoices and tickets with a Record: attach, preview, download, delete.

## Core decision

Record files are part of **Finpoint server storage**: an opt-in mode where the user's data is kept
on Finpoint servers. Nothing else offers Record files: no browser-only or Google Drive option.
Users who stay local-first (browser, backup file, own Drive) don't see Record files.

## What changes for the user

- **Turning it on.**
  - Settings explains what is stored, where, and how to leave, then the user signs in with Google.
  - The workspace uploads to Finpoint, and Record files become available.
  - This mode replaces Google Drive sync; the two never run at once.
- **While on.**
  - This browser keeps its IndexedDB copy, and the app stays fast and works offline.
  - Changes sync to Finpoint the same way they sync to Drive today: a dirty check, then push or pull,
    with the conflict prompt.
  - Files need a connection to upload and to open the first time. After that a cached copy can be
    shown.
- **Turning it off.**
  - Offer a full export first: the backup file plus the files.
  - Then delete everything on the server: rows, files and the account record.
  - The workspace stays in the browser without the files, and the app is back to local-first.

## Server pieces

Most of this section belongs to the server storage feature itself. It is listed here because Record
files rely on each piece. Record files only add file storage, file details, and the file quota on top.

- **Identity.** Reuse the Google OAuth broker. Today it only seals a Drive grant into a cookie and
  stores nothing. Server storage needs a real account keyed by Google's stable `sub`, and a
  session cookie that server routes check.
- **Workspace storage.** A per-user snapshot (or per-table rows) with a version number. Push sends
  the expected version; a mismatch is a conflict, just like the Drive `modifiedTime` check today.
  Start with whole snapshots, which mirror Drive sync with the least change. Move to rows only if
  snapshots get too big.
- **File storage.**
  - Private object storage (for example Vercel Blob in private mode, or S3/R2).
  - One object per file, keyed by user and SHA-256, so duplicates cost nothing and uploads can be
    retried.
  - The client uploads straight to storage through a short-lived signed upload URL from a route
    that checks the session and quota.
  - Downloads also go through short-lived signed URLs, never public links.
- **File details** sync with the workspace like any other table: id, Record id, name, type, size,
  SHA-256, created at. Each file's bytes are only in object storage and the local cache, never in
  the snapshot.
- **Quotas.** A per-user storage cap and a per-file size limit (15 MB after shrinking), enforced
  on the server when the upload URL is issued.

## Files in the app

- **Accept:** images and PDFs.
- **Shrink photos on the client before upload:** WebP, longest edge 2400px, quality about 0.82,
  kept only if smaller. Keep PDFs, GIFs and SVGs as given.
- **Thumbnails:** make them on the client at upload (a small WebP) and store them next to the
  file, so the Files card never downloads full files. PDF thumbnails can wait: show a file icon
  until a first-page render is worth it.
- **Record page:**
  - A Files card with thumbnails anchored to the top, since receipts are tall.
  - The preview dialog shows images in `<img>` and PDFs in the browser viewer (`<iframe>`).
  - Download is always offered, because mobile browsers often can't show PDFs inline.
  - Delete takes a second press to confirm.
- **Deletes:** deleting a Record deletes its files. The server removes objects no file row points at.

## Backups

- **Backup file:** the manual backup file still holds rows only. A separate "export files" gives a
  zip of the files named by Record. Both are offered when leaving server storage.
- **Restoring a backup in server mode:** replace the server workspace, keep only the files whose
  Records still exist, and delete the rest.

## Product, privacy and legal

- **Privacy page:** it now promises that financial data never reaches Finpoint's server and that
  there is no account database. Rewrite it so local-first mode keeps that promise and server
  storage says plainly what is stored, where, for how long, and how to delete it.
- **Terms:** they need a storage section covering limits, availability, and deletion on request or
  after the account has been inactive for a long time.
- **Encryption:** use the provider's encryption at rest and HTTPS in transit. End-to-end encryption
  is out of scope for now. Say so honestly in the copy.

## Open questions

- **What syncs:** does server mode store the whole workspace, or only files with the rest staying
  on Drive? This plan assumes the whole workspace.
- **Pricing:** is server storage free with a cap, or paid?
- **Providers:** which database (for example Neon/Vercel Postgres) and which object storage?
- **Leaving:** on turning it off, delete the server data right away or after a grace period?

## Traps already known

- **Sync hash:** adding a synced table changes the snapshot hash. The Dexie upgrade must rehash a
  clean sync baseline and the starter-data hash, or users see false "changes waiting to sync".
  The old migration tests build databases from today's tables and must leave out new ones.
- **Dialog exit:** keep the preview dialog mounted until its exit finishes
  (`onOpenChangeComplete`), so Delete still animates out.
- **Test ledger:** new components need inventory entries, behaviour mappings, and modal-animation
  coverage for dialogs.
