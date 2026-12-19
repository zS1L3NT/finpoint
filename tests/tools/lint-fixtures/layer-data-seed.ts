// Layer rule past mistake: persistence importing logic. Line 8 of
// `git show 65ef2349^:src/data/seed.ts` (the commit before phase 3 · R01 moved slugify to
// src/lib/utils.ts "so data imports no logic"), verbatim. Only the wrapper is added.
import { slugify } from "@/logic/shared"
export const id = slugify("x")
