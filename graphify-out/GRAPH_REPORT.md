# Graph Report - ai-record-statement-pre-5f138a96d9227cc6  (2026-12-07)

## Corpus Check
- 293 files · ~250,802 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2217 nodes · 8643 edges · 103 communities (93 shown, 10 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 139 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `55034b21`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- record-editor.tsx
- icon.tsx
- Tests README
- (month)/page.tsx
- statement.tsx
- cn
- combobox.tsx
- fixtures.ts
- db.ts
- lib/motion.ts
- compilerOptions
- core/editors.e2e.ts
- primitives.tsx
- Validator
- duplicates.ts
- dependencies
- record-editor.tsx
- category-filter.tsx
- allocator/page.tsx
- export-import.ts
- amount-filter.tsx
- sync/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- spending-calendar.tsx
- workflows.e2e.ts
- trend-chart.tsx
- cn
- UI layer (app pages + components)
- test-data.ts
- components.json
- ValidationError
- duplicates/page.tsx
- transaction-checks.test.ts
- budgets/[id]/page.tsx
- STYLE.md
- app-sidebar.tsx
- scripts
- google-drive.ts
- core/editors.e2e.ts
- utils.ts
- collectTests
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- auto-sync.ts
- optionalDependencies
- biome.json
- rules
- manifest.json
- monthly-budget-usage.tsx
- ValidationError
- category-history-chart.tsx
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- luxon
- src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)
- tsconfig.e2e.json
- style
- tests_support_fixtures_expect
- Project Graph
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
- alert-dialog.tsx
- budgets.ts
- src/components/*
- Boot
- providers.tsx
- useUrlParams
- support/motion.ts
- vite.config.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 334 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 120 edges
4. `react` - 100 edges
5. `formatCurrency()` - 84 edges
6. `UiIcon()` - 63 edges
7. `RecordCreatorDialog()` - 59 edges
8. `round2()` - 51 edges
9. `AllocatorPendingPage()` - 48 edges
10. `ValidationError` - 46 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `setup composite action` --implements--> `frozen production bundles (app 5273, harness 5274)`  [INFERRED]
  .github/actions/setup/action.yml → tests/README.md
- `animations-group matrix job` --references--> `Animations tier (tests/animations)`  [INFERRED]
  .github/workflows/ci.yml → tests/README.md

## Import Cycles
- 2-file cycle: `src/components/dialogs/record-editor.tsx -> src/components/dialogs/statement.tsx -> src/components/dialogs/record-editor.tsx`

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
Cohesion: 0.13
Nodes (37): contribution(), summarize(), avg(), buildCashflowHistory(), buildCategories(), buildComparison(), buildMonthlyBudgets(), buildProjection() (+29 more)

### Community 1 - "record-editor.tsx"
Cohesion: 0.06
Nodes (117): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, RecordCreatorHost(), react-day-picker, sonner, @tanstack/react-form, AccountDialog(), BudgetCreatorDialog() (+109 more)

### Community 2 - "icon.tsx"
Cohesion: 0.10
Nodes (33): AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow() (+25 more)

### Community 3 - "Tests README"
Cohesion: 0.07
Nodes (39): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Commit Guide, Per-feature Evidence details block, Upload evidence to GitHub user-attachments, gitmoji.dev, Never commit PR evidence assets (+31 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.11
Nodes (27): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+19 more)

### Community 5 - "statement.tsx"
Cohesion: 0.09
Nodes (39): BudgetPage(), attach(), detach(), getCategoryData(), Legend(), outsideKey(), dexie-react-hooks, BudgetProgressChart() (+31 more)

### Community 6 - "cn"
Cohesion: 0.13
Nodes (29): AppearanceSwitch(), SidebarContent(), SidebarContext, SidebarContextProps, SidebarFooter(), SidebarGroup(), SidebarGroupAction(), SidebarGroupContent() (+21 more)

### Community 7 - "combobox.tsx"
Cohesion: 0.13
Nodes (30): @base-ui/react, react, ComboboxField(), Props, PeopleField(), Props, ComboboxChip(), ComboboxChips() (+22 more)

### Community 8 - "fixtures.ts"
Cohesion: 0.12
Nodes (22): @playwright/test, cardTitles, Child, october, september, card(), chartTooltip, overview (+14 more)

### Community 9 - "db.ts"
Cohesion: 0.05
Nodes (24): dexie, fake-indexeddb, xlsx, DB_NAME, DB_VERSION, FinpointDB, MetaRow, SettingsRow (+16 more)

### Community 10 - "lib/motion.ts"
Cohesion: 0.09
Nodes (44): framer-motion, react-dom, @tanstack/react-table, Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric() (+36 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.12
Nodes (19): Editor, editors, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), expectVisibleBackdrop(), account, budget (+11 more)

### Community 13 - "primitives.tsx"
Cohesion: 0.16
Nodes (19): DropdownMenu(), DropdownMenuCheckboxItem(), DropdownMenuContent(), DropdownMenuGroup(), DropdownMenuItem(), DropdownMenuLabel(), DropdownMenuPortal(), DropdownMenuRadioGroup() (+11 more)

### Community 14 - "Validator"
Cohesion: 0.24
Nodes (20): updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), eligible(), fixDuplicates(), restoreDuplicatePair(), importFiles() (+12 more)

### Community 15 - "duplicates.ts"
Cohesion: 0.24
Nodes (14): descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups(), duplicateReview(), DuplicateStatement, FixDuplicatesInput, GENERIC (+6 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "record-editor.tsx"
Cohesion: 0.18
Nodes (29): AllocationMismatch(), allocatedOf(), AllocationEditCard(), AllocationList(), BankMark(), PreviewHeader(), PreviewItem(), PreviewRoute() (+21 more)

### Community 18 - "category-filter.tsx"
Cohesion: 0.33
Nodes (11): CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty(), CommandGroup(), CommandInput(), CommandItem(), CommandList() (+3 more)

### Community 19 - "allocator/page.tsx"
Cohesion: 0.16
Nodes (15): AccountPage(), SelectionBar(), byDay(), StatementAmount(), StatementBadges(), StatementRow, StatementTableOptions, StatementTitle() (+7 more)

### Community 20 - "export-import.ts"
Cohesion: 0.10
Nodes (34): withoutActionModes(), brokenReferences(), clearAllData(), downloadExport(), exportData(), importData(), monthlyBudgetFields(), parseImportFile() (+26 more)

### Community 21 - "amount-filter.tsx"
Cohesion: 0.13
Nodes (28): MonthLayout(), MonthHeaderSlotProvider, AmountFilter(), AmountRange, COMPARISONS, describe(), Draft, readRange() (+20 more)

### Community 22 - "sync/page.tsx"
Cohesion: 0.16
Nodes (28): ImporterPage(), Step(), metadata, PrivacyPage(), SECTIONS, COUNT_ROWS, DataSettingsPage(), LINK_TONES (+20 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (29): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+21 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.11
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.08
Nodes (41): AllocationRow, MonthlyBudgetRow, locationLabel(), subtitle(), descriptionSimilarity(), descriptionTokens(), SAME_ACTIVITY, allocatedStatements() (+33 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.23
Nodes (6): bounds(), contained(), expectWheelScrollsPageWhileOpen(), expectDropdownPreservesScroll(), scrollWithInput(), settledOverlayAlpha()

### Community 29 - "spending-calendar.tsx"
Cohesion: 0.19
Nodes (12): luxon, OUTSIDE, compact(), heat(), INK, LEVELS, quantile(), rampCap() (+4 more)

### Community 30 - "workflows.e2e.ts"
Cohesion: 0.11
Nodes (12): StatementRule, PREMATURE, routeReady, titles, DBS_VALID, money(), previewAllocation(), IDS (+4 more)

### Community 31 - "trend-chart.tsx"
Cohesion: 0.17
Nodes (17): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), SurplusPoint (+9 more)

### Community 32 - "cn"
Cohesion: 0.08
Nodes (40): class-variance-authority, radix-ui, AppHeader(), Alert(), AlertAction(), AlertDescription(), AlertTitle(), alertVariants (+32 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "test-data.ts"
Cohesion: 0.15
Nodes (17): DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, EXPORT_VERSION, FinpointExport, BANK_BLURB, between(), CATEGORIES, DAILY (+9 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.17
Nodes (25): ensureAccount(), CategoryInput, checkReferences(), createCategory(), deleteCategory(), listCategoryIconNames(), updateCategory(), combine() (+17 more)

### Community 37 - "duplicates/page.tsx"
Cohesion: 0.13
Nodes (45): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPage(), AllocatorPendingPage() (+37 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "budgets/[id]/page.tsx"
Cohesion: 0.10
Nodes (20): TRANSITION, RecordSuggestion, Account, Allocation, AnalyticsSummary, Appearance, Budget, Category (+12 more)

### Community 40 - "STYLE.md"
Cohesion: 0.09
Nodes (29): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+21 more)

### Community 41 - "app-sidebar.tsx"
Cohesion: 0.06
Nodes (64): POST(), POST(), POST(), NotFound(), nextConfig, jose, next, AppearanceOption (+56 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "google-drive.ts"
Cohesion: 0.09
Nodes (29): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta (+21 more)

### Community 44 - "core/editors.e2e.ts"
Cohesion: 0.12
Nodes (5): containedFooter(), editors, longName, expectPointerCursor(), select()

### Community 45 - "utils.ts"
Cohesion: 0.21
Nodes (24): PendingCard(), AllocateBar(), StatementTile(), Amount(), StatementReplacementReviewDialog(), StatementRow(), RecordAmount(), PendingStatementConfirmationSheet() (+16 more)

### Community 46 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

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
Cohesion: 0.07
Nodes (57): handleSubmit(), asPending(), db, compareRecords(), duplicateStatementIds(), removeStatementDismissals(), flagParam(), listParam() (+49 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.25
Nodes (6): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173)

### Community 53 - "auto-sync.ts"
Cohesion: 0.13
Nodes (44): SYNC_TABLES, downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), isDriveConfigured(), uploadBackupFile() (+36 more)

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

### Community 58 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 59 - "ValidationError"
Cohesion: 0.11
Nodes (25): Rule, RuleSentence(), StatementRulesPage(), ruleValueLabel(), StatementRow, TREATMENT_VALUES, byCreation(), conditionPattern() (+17 more)

### Community 60 - "category-history-chart.tsx"
Cohesion: 0.22
Nodes (14): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+6 more)

### Community 61 - "data.ts"
Cohesion: 0.11
Nodes (24): AccountRow, AnalyticsMonthRow, BudgetRecordRow, BudgetRow, CategoryRow, DuplicateDismissalRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow (+16 more)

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

### Community 66 - "luxon"
Cohesion: 0.28
Nodes (11): CashflowChart(), CashflowPoint, CategoryMovers(), Mover, DailySpendingChart(), MonthlyBudgetLine, MonthlyBudgetBadge(), useRecordsSheet() (+3 more)

### Community 67 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.31
Nodes (8): Background Drive sync, bun test, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), src/logic/* (domain reads and operations), Verification, Workspace backup/reset operations

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "tests_support_fixtures_expect"
Cohesion: 0.14
Nodes (5): desktopOnly, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), APP_URL, HARNESS_URL

### Community 71 - "Project Graph"
Cohesion: 0.33
Nodes (6): Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update ., Project Graph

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

### Community 94 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 95 - "budgets.ts"
Cohesion: 0.14
Nodes (14): AccountActivity, NO_ACTIVITY, AnalyticsRecord, AnalyticsSummary, BudgetDetail, BudgetFilters, createBudget(), updateBudget() (+6 more)

### Community 96 - "src/components/*"
Cohesion: 0.25
Nodes (5): Agent Behavior, Generated / Ignored Files, src/components/*, src/components/ui/**/*, useLiveQuery

### Community 97 - "Boot"
Cohesion: 0.28
Nodes (7): Boot(), useSyncStatus(), useSyncToasts(), getSyncSnapshot(), subscribeSync(), subscribeSyncEvents(), SyncSnapshot

### Community 99 - "providers.tsx"
Cohesion: 0.15
Nodes (16): metadata, RootLayout(), viewport, Providers(), lucide-react, ShellHeader(), ButtonVariant, Month (+8 more)

### Community 100 - "useUrlParams"
Cohesion: 0.22
Nodes (9): useMonthParams(), FILTER_KEYS, Replace, UrlParams, UrlParamsContext, UrlParamsProvider(), drain(), setParams() (+1 more)

### Community 102 - "support/motion.ts"
Cohesion: 0.16
Nodes (19): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, pickOption(), attachSamplingFailure(), expectPopupEntrance(), expectReducedRowMovement() (+11 more)

### Community 107 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

## Knowledge Gaps
- **84 isolated node(s):** `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)`, `gitmoji.dev`, `Test areas (one file per area)` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 688 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `record-editor.tsx`, `icon.tsx`, `(month)/page.tsx`, `statement.tsx`, `cn`, `combobox.tsx`, `lib/motion.ts`, `primitives.tsx`, `record-editor.tsx`, `category-filter.tsx`, `allocator/page.tsx`, `amount-filter.tsx`, `sync/page.tsx`, `spending-calendar.tsx`, `trend-chart.tsx`, `duplicates/page.tsx`, `app-sidebar.tsx`, `utils.ts`, `pagination.tsx`, `monthly-budget-usage.tsx`, `ValidationError`, `category-history-chart.tsx`, `luxon`, `alert-dialog.tsx`, `providers.tsx`?**
  _High betweenness centrality (0.141) - this node is a cross-community bridge._
- **What connects `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1349527665317139 - nodes in this community are weakly interconnected._
- **Why does `react` connect `combobox.tsx` to `record-editor.tsx`, `icon.tsx`, `(month)/page.tsx`, `statement.tsx`, `cn`, `lib/motion.ts`, `primitives.tsx`, `record-editor.tsx`, `category-filter.tsx`, `allocator/page.tsx`, `amount-filter.tsx`, `sync/page.tsx`, `package.json`, `spending-calendar.tsx`, `trend-chart.tsx`, `cn`, `duplicates/page.tsx`, `app-sidebar.tsx`, `utils.ts`, `pagination.tsx`, `monthly-budget-usage.tsx`, `ValidationError`, `category-history-chart.tsx`, `alert-dialog.tsx`, `Boot`, `providers.tsx`, `useUrlParams`?**
  _High betweenness centrality (0.068) - this node is a cross-community bridge._
- **Should `record-editor.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06260749914000688 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `UI layer (app pages + components)`, `providers.tsx`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `icon.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.0975609756097561 - nodes in this community are weakly interconnected._