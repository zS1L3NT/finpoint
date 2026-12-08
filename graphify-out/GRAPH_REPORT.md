# Graph Report - t3-04b2d34d-85fe022446101d79  (2026-12-08)

## Corpus Check
- 291 files · ~273,401 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2172 nodes · 8603 edges · 103 communities (93 shown, 10 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 140 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8e7562d2`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- budget-editor.tsx
- auto-sync.ts
- Tests README
- (month)/page.tsx
- react
- primitives.tsx
- trend-chart.tsx
- fixtures.ts
- db.ts
- row-groups.tsx
- compilerOptions
- editors.ts
- export-import.ts
- Validator
- importer/page.tsx
- dependencies
- duplicates.ts
- sync/page.tsx
- statement-rule.tsx
- core/editors.e2e.ts
- alert-dialog.tsx
- category-filter.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- luxon
- animations/tables.e2e.ts
- round2
- duplicates/page.tsx
- UI layer (app pages + components)
- google-drive.ts
- components.json
- ValidationError
- workflows.e2e.ts
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- drive-sync.ts
- scripts
- lucide-react
- combobox.tsx
- utils.ts
- lib/motion.ts
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- core/routes.e2e.ts
- optionalDependencies
- biome.json
- rules
- manifest.json
- providers.tsx
- lib/motion.ts
- src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- Project Graph
- src/components/*
- tsconfig.e2e.json
- style
- spending-calendar.tsx
- Separator
- Finpoint icon concept
- Finpoint icon with charcoal shadow
- Issue tracker: Local Markdown
- Finpoint
- Domain docs
- Local Markdown Issue Tracker
- Google Drive sync
- F monogram icon
- JPG favicon icon
- PNG favicon icon
- SVG favicon icon
- F monogram icon
- F monogram icon
- Finpoint app icon
- Domain Documentation Conflicts
- Conventions
- Unrestricted crawler policy
- Generated demo data
- Progressive Web Application
- auth-vault.ts
- monthly-budget-usage.tsx
- auto-sync.test.ts
- records.ts
- record-editor.tsx
- sidebar.tsx
- category.tsx
- budgets.ts
- tests_support_fixtures_expect

## God Nodes (most connected - your core abstractions)
1. `cn()` - 333 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 122 edges
4. `react` - 100 edges
5. `formatCurrency()` - 83 edges
6. `UiIcon()` - 61 edges
7. `RecordCreatorDialog()` - 56 edges
8. `round2()` - 50 edges
9. `pluralize()` - 48 edges
10. `ValidationError` - 46 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `DataSettingsPage()` --indirect_call--> `syncDrive()`  [INFERRED]
  app/sync/page.tsx → src/logic/drive-sync.ts
- `record()` --indirect_call--> `path()`  [INFERRED]
  tests/core/ledger.e2e.ts → src/components/charts/trend-chart.tsx

## Import Cycles
- 3-file cycle: `src/data/db.ts -> src/data/snapshot-hash.ts -> src/data/settings.ts -> src/data/db.ts`

## Hyperedges (group relationships)
- **Change-scoped required checks that always report** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Group matrix to gate and merged HTML report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_blob_report_merge, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Test file to CI group membership enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, tests_readme_areas, github_workflows_ci_ci [EXTRACTED 0.95]
- **CI browser test pipeline: setup, grouped runs, gated report merge** — github_actions_setup_action_setup, github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, _github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Change-scoped job skipping with required checks still reporting** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_required_checks [EXTRACTED 1.00]
- **Test group to gate to merged report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Every browser test file joins exactly one CI group, enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, github_workflows_ci_core_group, github_workflows_ci_animations_group, agents_verification_rules [INFERRED 0.95]

## Communities (103 total, 10 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.15
Nodes (34): contribution(), summarize(), avg(), buildCashflowHistory(), buildCategories(), buildComparison(), buildMonthlyBudgets(), buildProjection() (+26 more)

### Community 1 - "budget-editor.tsx"
Cohesion: 0.20
Nodes (42): AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), DuplicateReviewDialog(), StatementTile(), COLOURS, MonthlyBudgetDialog(), PendingStatementDialog() (+34 more)

### Community 2 - "auto-sync.ts"
Cohesion: 0.12
Nodes (47): downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), isDriveConfigured(), uploadBackupFile(), hasCustomSettings() (+39 more)

### Community 3 - "Tests README"
Cohesion: 0.07
Nodes (39): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Commit Guide, Per-feature Evidence details block, Upload evidence to GitHub user-attachments, gitmoji.dev, Never commit PR evidence assets (+31 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.13
Nodes (26): Comparison, ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView, DemoOffer(), InvestmentRow() (+18 more)

### Community 5 - "react"
Cohesion: 0.09
Nodes (62): allocatedOf(), AllocationList(), PreviewItem(), PreviewSection(), PreviewSections(), sharePercent(), RecordDialogHeader(), RecordPreview() (+54 more)

### Community 6 - "primitives.tsx"
Cohesion: 0.09
Nodes (49): AlertAction(), CardFooter(), ComboboxGroup(), ComboboxSeparator(), DropdownMenu(), DropdownMenuCheckboxItem(), DropdownMenuContent(), DropdownMenuGroup() (+41 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.15
Nodes (18): bar(), BarChart(), BarSeries, PAD, BudgetProgressChart(), OUTSIDE, ChartFrame(), ChartSize (+10 more)

### Community 8 - "fixtures.ts"
Cohesion: 0.12
Nodes (22): @playwright/test, cardTitles, Child, october, september, card(), chartTooltip, overview (+14 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (17): dexie, fake-indexeddb, xlsx, DB_NAME, DB_VERSION, MetaRow, SettingsRow, base (+9 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.33
Nodes (20): DataTable(), PaginatedDataTable(), GroupHeaderRow(), groupStarts(), GroupTotal(), isInteractiveTarget(), LeavingRows(), MOBILE_LIST_CLASS (+12 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "editors.ts"
Cohesion: 0.14
Nodes (18): Editor, editors, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), getScenario(), IDS, account (+10 more)

### Community 13 - "export-import.ts"
Cohesion: 0.14
Nodes (19): db, FinpointDB, withoutActionModes(), brokenReferences(), monthlyBudgetFields(), parseImportFile(), SYNC_TABLES, TableName (+11 more)

### Community 14 - "Validator"
Cohesion: 0.26
Nodes (18): updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), fixDuplicates(), restoreDuplicatePair(), importFiles(), createMonthlyBudget() (+10 more)

### Community 15 - "importer/page.tsx"
Cohesion: 0.15
Nodes (20): CashflowPoint, aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal() (+12 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "duplicates.ts"
Cohesion: 0.18
Nodes (18): descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups(), duplicateReview(), DuplicateStatement, eligible(), FixDuplicatesInput (+10 more)

### Community 18 - "sync/page.tsx"
Cohesion: 0.12
Nodes (28): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+20 more)

### Community 19 - "statement-rule.tsx"
Cohesion: 0.13
Nodes (20): StatementRow, byCreation(), conditionPattern(), deleteStatementRule(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule() (+12 more)

### Community 20 - "core/editors.e2e.ts"
Cohesion: 0.12
Nodes (6): containedFooter(), editors, longName, expectPointerCursor(), pickOption(), select()

### Community 21 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 22 - "category-filter.tsx"
Cohesion: 0.19
Nodes (17): CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty(), CommandGroup(), CommandInput(), CommandItem(), CommandList() (+9 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (28): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+20 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.06
Nodes (46): typescript, vite, @vitejs/plugin-react, behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage (+38 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.10
Nodes (41): MonthlyBudgetRow, descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue (+33 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.14
Nodes (9): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), expectDropdownPreservesScroll(), scrollWithInput(), settledOverlayAlpha(), APP_URL (+1 more)

### Community 29 - "luxon"
Cohesion: 0.21
Nodes (12): MonthLayout(), luxon, MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition() (+4 more)

### Community 30 - "animations/tables.e2e.ts"
Cohesion: 0.15
Nodes (21): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, expectVisibleBackdrop(), attachSamplingFailure(), expectModalEntrance(), expectModalExit() (+13 more)

### Community 31 - "round2"
Cohesion: 0.35
Nodes (8): AccountRow, AllocationRow, round2(), AccountActivity, NO_ACTIVITY, hasAllocable(), StatementTotals, tallyStatementAllocations()

### Community 32 - "duplicates/page.tsx"
Cohesion: 0.05
Nodes (137): AccountPage(), AccountCard(), AccountRow, AccountsPage(), CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader() (+129 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "google-drive.ts"
Cohesion: 0.09
Nodes (29): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta (+21 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.16
Nodes (27): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), Card(), CardAction(), CardContent(), CardDescription() (+19 more)

### Community 37 - "workflows.e2e.ts"
Cohesion: 0.20
Nodes (3): DBS_VALID, money(), previewAllocation()

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "types.d.ts"
Cohesion: 0.09
Nodes (22): Account, Allocation, AnalyticsSummary, AnalyticsTreatment, Appearance, Budget, Category, CategoryWithChildren (+14 more)

### Community 40 - "STYLE.md"
Cohesion: 0.09
Nodes (29): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+21 more)

### Community 41 - "drive-sync.ts"
Cohesion: 0.12
Nodes (21): DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, EXPORT_VERSION, FinpointExport, SEED_HASH_KEY, BANK_BLURB, between(), CATEGORIES (+13 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "lucide-react"
Cohesion: 0.28
Nodes (8): lucide-react, buttonVariants, ButtonVariant, Month, MonthCal(), MonthCalProps, MonthPicker(), MONTHS

### Community 44 - "combobox.tsx"
Cohesion: 0.19
Nodes (22): @base-ui/react, ComboboxField(), Props, PeopleField(), Props, SuggestedInput(), ComboboxChip(), ComboboxChips() (+14 more)

### Community 45 - "utils.ts"
Cohesion: 0.10
Nodes (43): BudgetState, react, react-day-picker, format(), Props, DateField(), Props, DateRange() (+35 more)

### Community 46 - "lib/motion.ts"
Cohesion: 0.17
Nodes (15): react-dom, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric(), RecordAmount() (+7 more)

### Community 47 - "formatter"
Cohesion: 0.15
Nodes (13): arrowParentheses, bracketSameLine, bracketSpacing, jsxQuoteStyle, quoteProperties, quoteStyle, semicolons, trailingCommas (+5 more)

### Community 48 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, babel-plugin-react-compiler, @biomejs/biome, fake-indexeddb, @playwright/test, @tailwindcss/postcss, @types/luxon, @types/node (+5 more)

### Community 49 - "pagination.tsx"
Cohesion: 0.38
Nodes (11): pageHref(), pageWindow(), PaginationFooter(), Pagination(), PaginationContent(), PaginationEllipsis(), PaginationItem(), PaginationLink() (+3 more)

### Community 50 - "statements.ts"
Cohesion: 0.09
Nodes (41): locationLabel(), duplicateStatementIds(), removeStatementDismissals(), flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource (+33 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.25
Nodes (6): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173)

### Community 53 - "core/routes.e2e.ts"
Cohesion: 0.23
Nodes (6): PREMATURE, routeReady, titles, fits(), patchRows(), statementRow()

### Community 54 - "optionalDependencies"
Cohesion: 0.29
Nodes (7): optionalDependencies, lightningcss-linux-x64-gnu, lightningcss-win32-x64-msvc, @rollup/rollup-linux-x64-gnu, @rollup/rollup-win32-x64-msvc, @tailwindcss/oxide-linux-x64-gnu, @tailwindcss/oxide-win32-x64-msvc

### Community 55 - "biome.json"
Cohesion: 0.18
Nodes (10): source, assist, actions, files, includes, linter, enabled, overrides (+2 more)

### Community 56 - "rules"
Cohesion: 0.18
Nodes (11): noAdjacentSpacesInRegex, noBannedTypes, noExtraBooleanCast, noUselessCatch, noUselessThisAlias, noUselessTypeConstraint, rules, noFloatingPromises (+3 more)

### Community 57 - "manifest.json"
Cohesion: 0.20
Nodes (9): background_color, description, display, icons, name, scope, short_name, start_url (+1 more)

### Community 58 - "providers.tsx"
Cohesion: 0.10
Nodes (34): metadata, RootLayout(), viewport, Boot(), Providers(), @vercel/analytics, @vercel/speed-insights, preloadCategoryIcons() (+26 more)

### Community 59 - "lib/motion.ts"
Cohesion: 0.33
Nodes (6): isPureRemoval(), State, useRowEntrance(), cascadeDelay(), EASE_IN_OUT, RowEntrance

### Community 60 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.31
Nodes (8): Background Drive sync, bun test, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), src/logic/* (domain reads and operations), Verification, Workspace backup/reset operations

### Community 61 - "data.ts"
Cohesion: 0.11
Nodes (23): AnalyticsMonthRow, BudgetRecordRow, BudgetRow, CategoryRow, DuplicateDismissalRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, RecordRow (+15 more)

### Community 62 - "formatter"
Cohesion: 0.25
Nodes (8): formatter, attributePosition, enabled, formatWithErrors, indentStyle, indentWidth, lineEnding, lineWidth

### Community 63 - "Records"
Cohesion: 0.32
Nodes (8): Allocator, Budgets, Categories, Dashboard, Statement-allocation-record model, Monthly Budgets, Records, Statement importer

### Community 64 - "Validation rule (ValidationError + Validator)"
Cohesion: 0.50
Nodes (4): Old Laravel Api/*Controller mapping, Laravel-shaped { field: string[] } error maps, ValidationError, Validator

### Community 65 - "Domain docs (single-context layout)"
Cohesion: 0.33
Nodes (7): Agent skills, CONTEXT.md, Domain docs (single-context layout), Domain Language, Issue tracker (local specs and tickets), .scratch/ local work tracking, String primary keys (not auto-increment)

### Community 66 - "Project Graph"
Cohesion: 0.33
Nodes (6): Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update ., Project Graph

### Community 67 - "src/components/*"
Cohesion: 0.25
Nodes (5): Agent Behavior, Generated / Ignored Files, src/components/*, src/components/ui/**/*, useLiveQuery

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 71 - "Separator"
Cohesion: 0.23
Nodes (10): class-variance-authority, AppHeader(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator(), ItemSeparator() (+2 more)

### Community 72 - "Finpoint icon concept"
Cohesion: 0.40
Nodes (5): Finpoint icon concept, Charcoal shadow halo, Circular point, Rounded F monogram, Off-white icon fill

### Community 73 - "Finpoint icon with charcoal shadow"
Cohesion: 0.40
Nodes (5): Finpoint icon with charcoal shadow, Charcoal shadow halo, Circular point, Rounded F monogram, Off-white icon fill

### Community 74 - "Issue tracker: Local Markdown"
Cohesion: 0.40
Nodes (4): Files, Issue tracker: Local Markdown, Skill operations, Status and dependencies

### Community 75 - "Finpoint"
Cohesion: 0.50
Nodes (4): Finpoint, Circular point, Rounded F monogram, Off-white icon fill

### Community 76 - "Domain docs"
Cohesion: 0.50
Nodes (3): Before exploration, Domain docs, Writing

### Community 77 - "Local Markdown Issue Tracker"
Cohesion: 0.50
Nodes (4): Local Tracker Operations, Spec and Ticket Files, Ticket Lifecycle, Local Markdown Issue Tracker

### Community 79 - "Google Drive sync"
Cohesion: 0.50
Nodes (4): Google Drive sync, JSON backup and restore, Local-first finance tracking, Sync conflict handling

### Community 80 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 81 - "JPG favicon icon"
Cohesion: 0.67
Nodes (3): JPG favicon dot, JPG favicon F letterform, JPG favicon icon

### Community 82 - "PNG favicon icon"
Cohesion: 0.67
Nodes (3): PNG favicon dot, PNG favicon F letterform, PNG favicon icon

### Community 83 - "SVG favicon icon"
Cohesion: 0.67
Nodes (3): SVG favicon dot, SVG favicon F letterform, SVG favicon icon

### Community 84 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 85 - "F monogram icon"
Cohesion: 0.67
Nodes (3): Circular dot beside F, Rounded F letterform, F monogram icon

### Community 95 - "auth-vault.ts"
Cohesion: 0.32
Nodes (13): POST(), POST(), POST(), AUTH_COOKIE_NAME, authCookie(), authCookieConfig(), clientIp(), encryptionKey() (+5 more)

### Community 96 - "monthly-budget-usage.tsx"
Cohesion: 0.33
Nodes (9): comparisonRateText(), comparisonText(), deltaOf(), SummaryBand(), arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem (+1 more)

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.15
Nodes (13): asPending(), resolveRecordChoices(), inferRecordDatetime(), analyticsValues(), budgetCovers(), checkMonthlyBudget(), ConflictError, createMatchingRecords() (+5 more)

### Community 99 - "record-editor.tsx"
Cohesion: 0.10
Nodes (41): Rule, RuleSentence(), dexie-react-hooks, framer-motion, sonner, @tanstack/react-form, AllocationMismatch(), AllocationEditCard() (+33 more)

### Community 100 - "sidebar.tsx"
Cohesion: 0.10
Nodes (36): radix-ui, AppearanceSwitch(), Label(), Progress(), ScrollArea(), ScrollBar(), SidebarContent(), SidebarContext (+28 more)

### Community 102 - "category.tsx"
Cohesion: 0.15
Nodes (25): CategoryDialogState, CategoryGroup(), CategoryRow(), DefaultMonthlyBudget(), SECTIONS, CategoryDialog(), CategoryFormValues, EMPTY_FORM_VALUES (+17 more)

### Community 103 - "budgets.ts"
Cohesion: 0.13
Nodes (21): getCategoryData(), AnalyticsRecord, AnalyticsSummary, compareRecords(), attachBudgetRecord(), attachBudgetRecords(), BudgetDetail, BudgetFilters (+13 more)

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 673 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `sidebar.tsx` to `budget-editor.tsx`, `(month)/page.tsx`, `react`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `importer/page.tsx`, `sync/page.tsx`, `alert-dialog.tsx`, `category-filter.tsx`, `duplicates/page.tsx`, `ValidationError`, `lucide-react`, `combobox.tsx`, `utils.ts`, `lib/motion.ts`, `pagination.tsx`, `spending-calendar.tsx`, `Separator`, `monthly-budget-usage.tsx`, `record-editor.tsx`, `category.tsx`?**
  _High betweenness centrality (0.110) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14603174603174604 - nodes in this community are weakly interconnected._
- **Why does `react` connect `utils.ts` to `budget-editor.tsx`, `(month)/page.tsx`, `react`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `importer/page.tsx`, `sync/page.tsx`, `alert-dialog.tsx`, `category-filter.tsx`, `package.json`, `luxon`, `duplicates/page.tsx`, `ValidationError`, `lucide-react`, `combobox.tsx`, `lib/motion.ts`, `pagination.tsx`, `statements.ts`, `providers.tsx`, `lib/motion.ts`, `spending-calendar.tsx`, `Separator`, `monthly-budget-usage.tsx`, `record-editor.tsx`, `sidebar.tsx`, `category.tsx`?**
  _High betweenness centrality (0.061) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11904761904761904 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `UI layer (app pages + components)`, `providers.tsx`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.06531204644412192 - nodes in this community are weakly interconnected._