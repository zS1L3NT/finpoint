// Layer rule past mistake: a type-only import of a persistence row type. Line 28 of
// `git show c5703c45:app/allocator/duplicates/page.tsx` (the duplicates page as it stood in
// "address duplicate review findings", imported the row type from src/data/db), verbatim.
import type { StatementRow } from "@/data/db"
export type Row = StatementRow
