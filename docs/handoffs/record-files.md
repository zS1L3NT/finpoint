# Record files (issue #63): idea handoff

Status: idea, not started. The first build was dropped so this branch can follow main.
Treat everything below as design notes, not code to restore.

## Goal

Keep receipts, invoices and tickets with a Record: attach, preview, download, delete.

## Decisions taken

- **Storage now:** this browser plus the user's own Google Drive app folder. No Finpoint server,
  so the privacy page stays true.
- **Server later:** an advanced tier may store files on Finpoint servers. Route all remote file
  movement through one small store interface (`list`, `upload`, `download` by content hash) so
  a server store can sit beside the Drive one.

## Design

- **Two kinds of data.**
  - File details (id, Record id, name, MIME type, size, SHA-256, created at) are an ordinary
    synced table: in the snapshot, the hash, backups and Drive sync, with a broken-reference check
    against Records.
  - File bytes live in a separate local table keyed by SHA-256 and stay out of the snapshot and
    its hash. One row per hash, so a duplicate attachment costs nothing.
- **Drive.** The snapshot carries only the details, about 200 bytes per file. Each file's bytes are
  one immutable Drive file named by hash.
  - Push uploads the hashes Drive lacks *before* the snapshot that points at them.
  - Pull downloads the hashes this browser lacks *before* restoring, and checks each one against
    its hash. A damaged download is skipped, and the file shows as "not in this browser yet".
- **Backup file.** It embeds the bytes as base64 by hash. Import checks every hash before
  replacing anything. A file row pointing at a missing Record rejects the backup.
- **Cleanup.** Deleting a file or a Record, importing and clearing data all remove bytes that no
  file row points at.
- **Pre-processing.** Re-encode photos to WebP (longest edge 2400px, quality about 0.82) only when
  the result is smaller. Keep PDFs, GIFs and SVGs as given. Limit: 15 MB per file after
  shrinking. Accept images and PDFs only. Browsers that can't decode HEIC store it as given.
- **Preview.** A Files card on the Record page with thumbnails; anchor them to the top, because
  receipts are tall. Opening one shows a dialog: images in `<img>`, PDFs in the browser's viewer
  (`<iframe>`), with Download always offered because mobile browsers often can't show PDFs
  inline. Delete takes a second press to confirm.

## Traps found while building

- **Migration hashes.** Adding a synced table changes the snapshot hash. The upgrade must rehash a
  clean Drive baseline *and* the starter-data hash, or existing users see false "changes waiting
  to sync".
- **Old migration tests.** These tests build "old" databases from today's tables, so they must
  leave out the new tables. Version expectations move with the bumps.
- **Dialog exit.** Keep the preview dialog mounted until its exit finishes (`onOpenChangeComplete`),
  and keep a snapshot of the previewed file, so Delete still animates out. The modal animation
  test catches an instant unmount.
- **Test ledger.** A new component needs an inventory entry, behaviour mappings, a scenario
  description that avoids words like viewport or reduced-motion (or a projects entry), and
  modal-animation coverage for its dialog.
- **Branch rename.** Renaming a PR's head branch on GitHub, or resetting it to equal its base,
  closes the PR.

## Open follow-ups

- Remove Drive files that no snapshot uses any more.
- Download bytes when a file is opened, instead of all of them on pull, so a new device doesn't
  fetch everything at once.
- Offer "leave files out" for the manual backup file.
- Decide the server tier: auth (the Google identity from the sealed cookie?), quotas, deletion
  flow, privacy and terms rewrite.
