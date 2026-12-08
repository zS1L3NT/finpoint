# Graph Report - t3-0c07916a-7b76cbc654fe4b2e  (2026-12-08)

## Corpus Check
- 290 files · ~272,611 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2170 nodes · 8589 edges · 107 communities (98 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 140 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ca23125c`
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
- @playwright/test
- db.ts
- row-groups.tsx
- compilerOptions
- core/editors.e2e.ts
- export-import.ts
- Validator
- importer/page.tsx
- dependencies
- collectTests
- sync/page.tsx
- statement-rule.tsx
- vite.config.ts
- routes.ts
- utils.ts
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- themeColor
- animations/tables.e2e.ts
- Button
- duplicates/page.tsx
- UI layer (app pages + components)
- google-drive.ts
- components.json
- ValidationError
- budgets/[id]/page.tsx
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- drive-sync.ts
- scripts
- lucide-react
- combobox.tsx
- settings/page.tsx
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
- fixtures.ts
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
- cn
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
- statement.tsx
- auth-vault.ts
- monthly-budget-usage.tsx
- auto-sync.test.ts
- records.ts
- record-editor.tsx
- sidebar.tsx
- history.tsx
- category.tsx
- luxon
- icon.tsx
- record-creator.tsx
- test

## God Nodes (most connected - your core abstractions)
1. `cn()` - 333 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 122 edges
4. `react` - 100 edges
5. `formatCurrency()` - 82 edges
6. `UiIcon()` - 61 edges
7. `RecordCreatorDialog()` - 56 edges
8. `round2()` - 49 edges
9. `pluralize()` - 46 edges
10. `ValidationError` - 46 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `Boot()` --indirect_call--> `preloadCategoryIcons()`  [INFERRED]
  app/providers.tsx → src/components/icon.tsx
- `DataSettingsPage()` --indirect_call--> `syncDrive()`  [INFERRED]
  app/sync/page.tsx → src/logic/drive-sync.ts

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

## Communities (107 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.12
Nodes (37): AnalyticsMonthRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, AnalyticsRecord, AnalyticsSummary, contribution(), summarize(), avg() (+29 more)

### Community 1 - "budget-editor.tsx"
Cohesion: 0.22
Nodes (33): sonner, AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), DuplicateReviewDialog(), StatementTile(), COLOURS, MonthlyBudgetDialog() (+25 more)

### Community 2 - "auto-sync.ts"
Cohesion: 0.11
Nodes (33): SYNC_TABLES, getClockSkewMs(), useSyncStatus(), useSyncToasts(), armPushTimer(), cycle(), emit(), eventListeners (+25 more)

### Community 3 - "Tests README"
Cohesion: 0.07
Nodes (39): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Commit Guide, Per-feature Evidence details block, Upload evidence to GitHub user-attachments, gitmoji.dev, Never commit PR evidence assets (+31 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.14
Nodes (26): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+18 more)

### Community 5 - "react"
Cohesion: 0.13
Nodes (33): MonthLayout(), react, MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, RecordSearchSheet(), byRecordDay, RecordsSheet() (+25 more)

### Community 6 - "primitives.tsx"
Cohesion: 0.10
Nodes (52): DriveOverwriteConfirmation(), AlertAction(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter() (+44 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.27
Nodes (9): BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), PAD, path(), runs() (+1 more)

### Community 8 - "@playwright/test"
Cohesion: 0.23
Nodes (7): @playwright/test, cardTitles, card(), chartTooltip, overview, overviewCharts, themedRgb()

### Community 9 - "db.ts"
Cohesion: 0.05
Nodes (27): dexie, fake-indexeddb, xlsx, AccountRow, CategoryRow, DB_NAME, DB_VERSION, MetaRow (+19 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.23
Nodes (25): @tanstack/react-table, DataTable(), PaginatedDataTable(), GroupHeaderRow(), groupStarts(), GroupTotal(), isInteractiveTarget(), LeavingRows() (+17 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (21): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), getScenario() (+13 more)

### Community 13 - "export-import.ts"
Cohesion: 0.07
Nodes (52): db, FinpointDB, withoutActionModes(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, brokenReferences(), clearAllData(), downloadExport() (+44 more)

### Community 14 - "Validator"
Cohesion: 0.22
Nodes (21): asPending(), updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), eligible(), fixDuplicates(), restoreDuplicatePair() (+13 more)

### Community 15 - "importer/page.tsx"
Cohesion: 0.15
Nodes (28): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), metadata, PrivacyPage(), SECTIONS, MethodHeader() (+20 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 18 - "sync/page.tsx"
Cohesion: 0.11
Nodes (21): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+13 more)

### Community 19 - "statement-rule.tsx"
Cohesion: 0.16
Nodes (26): Rule, RuleSentence(), StatementRulesPage(), highlight(), Rule, StatementRuleDialog(), LocationField(), LocationInput (+18 more)

### Community 20 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 21 - "routes.ts"
Cohesion: 0.22
Nodes (18): ReviewLinks(), NotFound(), ShellHeader(), TITLES, pathAccounts(), pathAllocator(), pathBudgets(), pathCategories() (+10 more)

### Community 22 - "utils.ts"
Cohesion: 0.22
Nodes (18): BudgetState, react-day-picker, DateField(), Props, DateRange(), formatRange(), Props, rangeFromValue() (+10 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.06
Nodes (30): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+22 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.10
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.09
Nodes (35): AllocationRow, MonthlyBudgetRow, descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES (+27 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.14
Nodes (10): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), expectDropdownPreservesScroll(), expectVisibleBackdrop(), scrollWithInput(), settledOverlayAlpha() (+2 more)

### Community 29 - "themeColor"
Cohesion: 0.20
Nodes (16): BudgetProgressChart(), CashflowChart(), CashflowPoint, CategorySpendingMix(), DailySpendingChart(), MonthlyBudgetLine, SurplusPoint, TotalSpendingChart() (+8 more)

### Community 30 - "animations/tables.e2e.ts"
Cohesion: 0.12
Nodes (25): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, Child, october, september, installDateOnly() (+17 more)

### Community 31 - "Button"
Cohesion: 0.21
Nodes (23): AccountPage(), AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), formatBudgetDateWindow() (+15 more)

### Community 32 - "duplicates/page.tsx"
Cohesion: 0.14
Nodes (40): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPendingPage(), CandidatePage (+32 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "google-drive.ts"
Cohesion: 0.14
Nodes (30): AuthNeededError, cacheToken(), CodeResponse, completeDriveRedirect(), downloadBackupFile(), driveFetch(), DriveFileMeta, ensureDriveToken() (+22 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.19
Nodes (25): ensureAccount(), CategoryInput, checkReferences(), createCategory(), updateCategory(), combine(), dbsDescriptionKey(), debitCreditAmount() (+17 more)

### Community 37 - "budgets/[id]/page.tsx"
Cohesion: 0.18
Nodes (32): AllocatorPage(), BudgetPage(), getCategoryData(), Legend(), outsideKey(), RecordCreatorHost(), RecordFilters(), RecordsPage() (+24 more)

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
Cohesion: 0.31
Nodes (8): disconnectDrive(), DriveAction, SEED_HASH_KEY, hasCustomSettings(), baselineHash(), disconnectDriveSync(), driveLocalDirty(), DriveSyncOutcome

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "lucide-react"
Cohesion: 0.29
Nodes (7): lucide-react, ButtonVariant, Month, MonthCal(), MonthCalProps, MonthPicker(), MONTHS

### Community 44 - "combobox.tsx"
Cohesion: 0.13
Nodes (30): @base-ui/react, ComboboxField(), Props, PeopleField(), Props, SuggestedInput(), ComboboxChip(), ComboboxChips() (+22 more)

### Community 45 - "settings/page.tsx"
Cohesion: 0.12
Nodes (35): ScopeSelect(), learnedSignals(), SettingsPage(), AmountField(), format(), Props, DateRangeValue, DatetimeField() (+27 more)

### Community 46 - "lib/motion.ts"
Cohesion: 0.11
Nodes (24): framer-motion, react-dom, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), RecordAmount(), ValueSwap() (+16 more)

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
Nodes (50): StatementRow, round2(), AccountActivity, NO_ACTIVITY, descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups() (+42 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.25
Nodes (6): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173)

### Community 53 - "core/routes.e2e.ts"
Cohesion: 0.20
Nodes (8): containedFooter(), PREMATURE, routeReady, titles, expectPointerCursor(), fits(), patchRows(), statementRow()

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
Cohesion: 0.15
Nodes (23): metadata, RootLayout(), viewport, Boot(), Providers(), SidebarInset(), SidebarProvider(), Toaster() (+15 more)

### Community 59 - "fixtures.ts"
Cohesion: 0.27
Nodes (10): ScenarioName, WorkspaceTables, assertSeeded(), checkSeededMarker(), countStore(), seedInBrowser(), seedWorkspace(), STORE_NAMES (+2 more)

### Community 60 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.31
Nodes (8): Background Drive sync, bun test, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), src/logic/* (domain reads and operations), Verification, Workspace backup/reset operations

### Community 61 - "data.ts"
Cohesion: 0.10
Nodes (19): BudgetRecordRow, BudgetRow, DuplicateDismissalRow, DBS_VALID, money(), previewAllocation(), buildDense(), buildEmpty() (+11 more)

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

### Community 71 - "cn"
Cohesion: 0.12
Nodes (29): class-variance-authority, ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldContent(), FieldError(), FieldLegend() (+21 more)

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

### Community 94 - "statement.tsx"
Cohesion: 0.18
Nodes (26): StatementAllocations(), Icon(), RecordOption(), WIDEN, StatementOption(), amountTone(), formatRowTime(), PendingBadge() (+18 more)

### Community 95 - "auth-vault.ts"
Cohesion: 0.30
Nodes (14): POST(), POST(), POST(), AUTH_COOKIE_NAME, authCookie(), authCookieConfig(), clientIp(), encryptionKey() (+6 more)

### Community 96 - "monthly-budget-usage.tsx"
Cohesion: 0.27
Nodes (8): bar(), BarChart(), arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem, compactAmount, formatChartCurrency()

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.10
Nodes (35): locationLabel(), flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam(), MonthlyFilters (+27 more)

### Community 99 - "record-editor.tsx"
Cohesion: 0.17
Nodes (25): AllocationMismatch(), allocatedOf(), AllocationEditCard(), AllocationList(), BankMark(), PreviewHeader(), PreviewItem(), PreviewRoute() (+17 more)

### Community 100 - "sidebar.tsx"
Cohesion: 0.09
Nodes (39): radix-ui, AppHeader(), AppearanceOption, APPEARANCES, AppearanceSwitch(), AppSidebar(), SyncDot(), SYSTEM_APPEARANCE (+31 more)

### Community 101 - "history.tsx"
Cohesion: 0.39
Nodes (7): getStoredHistory(), getValidHistory(), HistoryContext, HistoryItem, HistoryProvider(), normaliseUrl(), withoutTrailingSelf()

### Community 102 - "category.tsx"
Cohesion: 0.17
Nodes (20): SECTIONS, CategoryDialog(), CategoryFormValues, EMPTY_FORM_VALUES, iconLabel(), isChildCategory(), RecordAnalyticsFields(), ICON_NAMES (+12 more)

### Community 103 - "luxon"
Cohesion: 0.16
Nodes (16): luxon, OUTSIDE, compareRecords(), attachBudgetRecord(), attachBudgetRecords(), BudgetDetail, BudgetFilters, budgetProgress() (+8 more)

### Community 104 - "icon.tsx"
Cohesion: 0.16
Nodes (11): nextConfig, next, DynamicUiIcon(), iconNameSet, loadedIcons, loadIcon(), loadingIcons, normalize() (+3 more)

### Community 105 - "record-creator.tsx"
Cohesion: 0.22
Nodes (15): @tanstack/react-form, RecordCreatorDialog(), RuleSuggestions(), ScrollArea(), ScrollBar(), FIELD_NOTE_COLLAPSE_MOTION, TRANSITION, createModel() (+7 more)

### Community 106 - "test"
Cohesion: 0.19
Nodes (5): expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), test, expectModalEntrance(), expectModalExit()

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 672 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `budget-editor.tsx`, `(month)/page.tsx`, `react`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `importer/page.tsx`, `sync/page.tsx`, `statement-rule.tsx`, `utils.ts`, `themeColor`, `Button`, `duplicates/page.tsx`, `budgets/[id]/page.tsx`, `lucide-react`, `combobox.tsx`, `settings/page.tsx`, `lib/motion.ts`, `pagination.tsx`, `providers.tsx`, `spending-calendar.tsx`, `statement.tsx`, `monthly-budget-usage.tsx`, `record-editor.tsx`, `sidebar.tsx`, `category.tsx`, `icon.tsx`, `record-creator.tsx`?**
  _High betweenness centrality (0.107) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1214574898785425 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `budget-editor.tsx`, `auto-sync.ts`, `(month)/page.tsx`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `importer/page.tsx`, `sync/page.tsx`, `statement-rule.tsx`, `routes.ts`, `utils.ts`, `package.json`, `Button`, `duplicates/page.tsx`, `budgets/[id]/page.tsx`, `lucide-react`, `combobox.tsx`, `settings/page.tsx`, `lib/motion.ts`, `pagination.tsx`, `providers.tsx`, `spending-calendar.tsx`, `cn`, `statement.tsx`, `monthly-budget-usage.tsx`, `record-editor.tsx`, `sidebar.tsx`, `history.tsx`, `category.tsx`, `icon.tsx`, `record-creator.tsx`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.10634920634920635 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `UI layer (app pages + components)`, `providers.tsx`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.06531204644412192 - nodes in this community are weakly interconnected._