# Graph Report - t3-c87e452a-f00400b964934bd1  (2026-12-07)

## Corpus Check
- 290 files · ~270,829 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2169 nodes · 8574 edges · 97 communities (88 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 140 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `563e4f10`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- Button
- auto-sync.ts
- Tests README
- (month)/page.tsx
- amount-filter.tsx
- cn
- trend-chart.tsx
- @playwright/test
- db.ts
- row-groups.tsx
- compilerOptions
- core/editors.e2e.ts
- export-import.ts
- Validator
- category-history-chart.tsx
- dependencies
- collectTests
- sync/page.tsx
- statement-rules.ts
- vite.config.ts
- app-sidebar.tsx
- duplicates/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- themeColor
- animations/tables.e2e.ts
- test
- duplicates.ts
- UI layer (app pages + components)
- google-drive.ts
- components.json
- ValidationError
- useUrlParams
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- drive-sync.ts
- scripts
- date-range.tsx
- text-field.tsx
- budgets.ts
- test-data.ts
- formatter
- devDependencies
- pagination.tsx
- records.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- core/routes.e2e.ts
- optionalDependencies
- biome.json
- rules
- manifest.json
- icon.tsx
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
- monthly-budget-usage.tsx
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
- auto-sync.test.ts
- monthly.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 333 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 120 edges
4. `react` - 100 edges
5. `formatCurrency()` - 82 edges
6. `UiIcon()` - 62 edges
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

## Communities (97 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.12
Nodes (39): AnalyticsMonthRow, CategoryRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, RecordRow, contribution(), summarize(), avg() (+31 more)

### Community 1 - "Button"
Cohesion: 0.06
Nodes (144): BudgetPage(), getCategoryData(), Legend(), outsideKey(), CategoriesPage(), CategoryDialogState, CategoryGroup(), CategoryRow() (+136 more)

### Community 2 - "auto-sync.ts"
Cohesion: 0.12
Nodes (33): AuthNeededError, ensureDriveTokenSilent(), hasFreshDriveToken(), isDriveConfigured(), useSyncStatus(), armPushTimer(), cycle(), emit() (+25 more)

### Community 3 - "Tests README"
Cohesion: 0.07
Nodes (39): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Commit Guide, Per-feature Evidence details block, Upload evidence to GitHub user-attachments, gitmoji.dev, Never commit PR evidence assets (+31 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.11
Nodes (27): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+19 more)

### Community 5 - "amount-filter.tsx"
Cohesion: 0.13
Nodes (34): FieldErrorItem, LocationInput, RecordSearchSheet(), WIDEN, StatementOption(), StatementSearchSheet(), AmountFilter(), AmountRange (+26 more)

### Community 6 - "cn"
Cohesion: 0.07
Nodes (93): class-variance-authority, radix-ui, AppHeader(), AppearanceSwitch(), AlertAction(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText() (+85 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.20
Nodes (15): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), PAD (+7 more)

### Community 8 - "@playwright/test"
Cohesion: 0.23
Nodes (7): @playwright/test, cardTitles, card(), chartTooltip, overview, overviewCharts, themedRgb()

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (19): dexie, fake-indexeddb, luxon, xlsx, AccountRow, DB_NAME, DB_VERSION, MetaRow (+11 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.11
Nodes (42): framer-motion, react-dom, @tanstack/react-table, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), Delta (+34 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (21): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), getScenario() (+13 more)

### Community 13 - "export-import.ts"
Cohesion: 0.12
Nodes (24): FinpointDB, withoutActionModes(), brokenReferences(), monthlyBudgetFields(), parseImportFile(), SYNC_TABLES, TableName, TABLES (+16 more)

### Community 14 - "Validator"
Cohesion: 0.20
Nodes (24): asPending(), updateAccount(), createBudget(), validateBudget(), cleanInput(), dismissDuplicatePair(), pairIds(), restoreDuplicatePair() (+16 more)

### Community 15 - "category-history-chart.tsx"
Cohesion: 0.23
Nodes (13): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+5 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 18 - "sync/page.tsx"
Cohesion: 0.15
Nodes (25): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+17 more)

### Community 19 - "statement-rules.ts"
Cohesion: 0.13
Nodes (19): StatementRow, byCreation(), conditionPattern(), deleteStatementRule(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule() (+11 more)

### Community 20 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 21 - "app-sidebar.tsx"
Cohesion: 0.06
Nodes (71): POST(), POST(), POST(), metadata, RootLayout(), viewport, NotFound(), Boot() (+63 more)

### Community 22 - "duplicates/page.tsx"
Cohesion: 0.05
Nodes (128): AccountPage(), AccountCard(), AccountRow, AccountsPage(), CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader() (+120 more)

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
Cohesion: 0.10
Nodes (41): MonthlyBudgetRow, descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue (+33 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.14
Nodes (10): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), expectDropdownPreservesScroll(), expectVisibleBackdrop(), scrollWithInput(), settledOverlayAlpha() (+2 more)

### Community 29 - "themeColor"
Cohesion: 0.28
Nodes (10): CashflowChart(), CashflowPoint, CategoryMovers(), Mover, DailySpendingChart(), MonthlyBudgetLine, MonthlyBudgetBadge(), dayTicks() (+2 more)

### Community 30 - "animations/tables.e2e.ts"
Cohesion: 0.12
Nodes (25): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, Child, october, september, installDateOnly() (+17 more)

### Community 31 - "test"
Cohesion: 0.19
Nodes (5): expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), test, expectModalEntrance(), expectModalExit()

### Community 32 - "duplicates.ts"
Cohesion: 0.18
Nodes (16): allocationOutcome(), descriptionAnchors(), DuplicateGroup, DuplicateStatement, eligible(), fixDuplicates(), FixDuplicatesInput, GENERIC (+8 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "google-drive.ts"
Cohesion: 0.11
Nodes (23): AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta, ensureDriveToken() (+15 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.19
Nodes (23): ensureAccount(), CategoryInput, checkReferences(), createCategory(), deleteCategory(), updateCategory(), combine(), dbsDescriptionKey() (+15 more)

### Community 37 - "useUrlParams"
Cohesion: 0.23
Nodes (9): SurplusPoint, TotalSpendingChart(), useMonthParams(), FILTER_KEYS, RecordsSheetFilters, useRecordsSheet(), Replace, UrlParams (+1 more)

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
Cohesion: 0.29
Nodes (16): downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), uploadBackupFile(), baselineHash(), DriveSyncOutcome (+8 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "date-range.tsx"
Cohesion: 0.10
Nodes (39): BudgetState, MonthLayout(), react-day-picker, DateField(), Props, DateRange(), DateRangeValue, formatRange() (+31 more)

### Community 44 - "text-field.tsx"
Cohesion: 0.18
Nodes (26): @base-ui/react, ComboboxField(), Props, AUTOPOPULATED_BORDER, PeopleField(), Props, Props, SuggestedInput() (+18 more)

### Community 45 - "budgets.ts"
Cohesion: 0.15
Nodes (17): AnalyticsRecord, AnalyticsSummary, compareRecords(), attachBudgetRecord(), BudgetDetail, BudgetFilters, budgetProgress(), BudgetProgressPoint (+9 more)

### Community 46 - "test-data.ts"
Cohesion: 0.14
Nodes (19): DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, EXPORT_VERSION, FinpointExport, SEED_HASH_KEY, BANK_BLURB, between(), CATEGORIES (+11 more)

### Community 47 - "formatter"
Cohesion: 0.15
Nodes (13): arrowParentheses, bracketSameLine, bracketSpacing, jsxQuoteStyle, quoteProperties, quoteStyle, semicolons, trailingCommas (+5 more)

### Community 48 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, babel-plugin-react-compiler, @biomejs/biome, fake-indexeddb, @playwright/test, @tailwindcss/postcss, @types/luxon, @types/node (+5 more)

### Community 49 - "pagination.tsx"
Cohesion: 0.38
Nodes (11): pageHref(), pageWindow(), PaginationFooter(), Pagination(), PaginationContent(), PaginationEllipsis(), PaginationItem(), PaginationLink() (+3 more)

### Community 50 - "records.ts"
Cohesion: 0.09
Nodes (45): AllocationRow, db, locationLabel(), round2(), AccountActivity, NO_ACTIVITY, duplicateStatementIds(), expandCategoryIds() (+37 more)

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

### Community 58 - "icon.tsx"
Cohesion: 0.15
Nodes (20): lucide-react, DynamicUiIcon(), ICON_NAMES, iconNameSet, loadedIcons, loadIcon(), loadingIcons, normalize() (+12 more)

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

### Community 71 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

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

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "monthly.ts"
Cohesion: 0.33
Nodes (11): flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam(), MonthlyFilters, parseMonthlyFilters() (+3 more)

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 673 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `Button`, `(month)/page.tsx`, `amount-filter.tsx`, `spending-calendar.tsx`, `trend-chart.tsx`, `monthly-budget-usage.tsx`, `row-groups.tsx`, `date-range.tsx`, `text-field.tsx`, `category-history-chart.tsx`, `pagination.tsx`, `sync/page.tsx`, `duplicates/page.tsx`, `icon.tsx`, `themeColor`, `alert-dialog.tsx`?**
  _High betweenness centrality (0.117) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11829268292682926 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `UI layer (app pages + components)`, `app-sidebar.tsx`?**
  _High betweenness centrality (0.054) - this node is a cross-community bridge._
- **Should `Button` be split into smaller, more focused modules?**
  _Cohesion score 0.06221608878155368 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Button` to `auto-sync.ts`, `(month)/page.tsx`, `amount-filter.tsx`, `cn`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `sync/page.tsx`, `app-sidebar.tsx`, `duplicates/page.tsx`, `package.json`, `useUrlParams`, `date-range.tsx`, `text-field.tsx`, `pagination.tsx`, `icon.tsx`, `spending-calendar.tsx`, `monthly-budget-usage.tsx`, `alert-dialog.tsx`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12063492063492064 - nodes in this community are weakly interconnected._