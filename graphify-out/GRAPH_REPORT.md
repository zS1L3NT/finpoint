# Graph Report - t3-b2f4df73-c9b6c44d38b04069  (2026-12-08)

## Corpus Check
- 294 files · ~284,999 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2254 nodes · 9050 edges · 106 communities (97 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 160 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f6491f0e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- auto-sync.ts
- google-drive.ts
- Tests README
- (month)/page.tsx
- pluralize
- cn
- trend-chart.tsx
- @playwright/test
- db.ts
- row-groups.tsx
- compilerOptions
- core/editors.e2e.ts
- test-data.ts
- Validator
- next
- dependencies
- duplicates.ts
- drive-sync.ts
- statement-rules.ts
- export-import.ts
- alert-dialog.tsx
- records/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- allocator/page.tsx
- core/routes.e2e.ts
- logic/locations.ts
- duplicates/page.tsx
- UI layer (app pages + components)
- cashflow-chart.tsx
- components.json
- importer/page.tsx
- collectTests
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- lib/locations.ts
- scripts
- (month)/layout.tsx
- sync/page.tsx
- Button
- input-group.tsx
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- location-field.tsx
- optionalDependencies
- biome.json
- rules
- manifest.json
- app-sidebar.tsx
- monthpicker.tsx
- src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- vite.config.ts
- src/components/*
- tsconfig.e2e.json
- style
- spending-calendar.tsx
- formatCurrency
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
- record-editor.tsx
- snapshot-hash.ts
- utils.ts
- auto-sync.test.ts
- records.ts
- workspace.ts
- fixtures.ts
- playwright.config.ts
- app/layout.tsx
- round2
- monthly-budget-usage.tsx
- support/motion.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 337 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 127 edges
4. `react` - 102 edges
5. `formatCurrency()` - 83 edges
6. `UiIcon()` - 62 edges
7. `RecordCreatorDialog()` - 57 edges
8. `ValidationError` - 57 edges
9. `pluralize()` - 51 edges
10. `round2()` - 50 edges

## Surprising Connections (you probably didn't know these)
- `Finpoint Style Additions` --references--> `useApiFormErrors()`  [INFERRED]
  STYLE.md → src/hooks/use-api-form-errors.ts
- `Copy` --references--> `pluralize()`  [INFERRED]
  STYLE.md → src/lib/utils.ts
- `Finpoint Style Additions` --references--> `ValidationError`  [INFERRED]
  STYLE.md → src/logic/validate.ts
- `SECTIONS` --calls--> `treatmentLabel()`  [EXTRACTED]
  app/categories/page.tsx → src/lib/analytics.ts
- `Boot()` --indirect_call--> `preloadCategoryIcons()`  [INFERRED]
  app/providers.tsx → src/components/icon.tsx

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Change-scoped required checks that always report** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Group matrix to gate and merged HTML report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_blob_report_merge, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Test file to CI group membership enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, tests_readme_areas, github_workflows_ci_ci [EXTRACTED 0.95]
- **CI browser test pipeline: setup, grouped runs, gated report merge** — github_actions_setup_action_setup, github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, _github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Change-scoped job skipping with required checks still reporting** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_required_checks [EXTRACTED 1.00]
- **Test group to gate to merged report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Every browser test file joins exactly one CI group, enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, github_workflows_ci_core_group, github_workflows_ci_animations_group, agents_verification_rules [INFERRED 0.95]

## Communities (106 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.14
Nodes (34): AnalyticsMonthRow, CategoryRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, MonthlyBudgetRow, contribution(), summarize(), avg() (+26 more)

### Community 1 - "auto-sync.ts"
Cohesion: 0.12
Nodes (25): useSyncStatus(), armPushTimer(), emit(), eventListeners, exclusive(), finishCycle(), flushOnHide(), getSyncSnapshot() (+17 more)

### Community 2 - "google-drive.ts"
Cohesion: 0.09
Nodes (29): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta (+21 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.13
Nodes (23): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+15 more)

### Community 5 - "pluralize"
Cohesion: 0.15
Nodes (37): RecordsPage(), dexie-react-hooks, BudgetRecordsSheet(), byRecordDay, Shown, RecordSearchSheet(), WIDEN, byRecordDay (+29 more)

### Community 6 - "cn"
Cohesion: 0.06
Nodes (102): Providers(), class-variance-authority, radix-ui, AppHeader(), AppearanceSwitch(), AlertAction(), ButtonGroup(), ButtonGroupSeparator() (+94 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.17
Nodes (16): bar(), BarChart(), BarSeries, PAD, OUTSIDE, ChartFrame(), ChartSize, ReadoutRows() (+8 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (17): dexie, fake-indexeddb, xlsx, DB_NAME, DB_VERSION, MetaRow, SettingsRow, base (+9 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.12
Nodes (40): framer-motion, @tanstack/react-table, Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric(), DataTable() (+32 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (20): Editor, editors, editors, locationWorkspace(), longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet() (+12 more)

### Community 13 - "test-data.ts"
Cohesion: 0.15
Nodes (17): EXPORT_VERSION, FinpointExport, BANK_BLURB, between(), CATEGORIES, DAILY, generateTestData(), IRREGULAR (+9 more)

### Community 14 - "Validator"
Cohesion: 0.25
Nodes (18): normalizeLocation(), updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), fixDuplicates(), restoreDuplicatePair(), createMonthlyBudget() (+10 more)

### Community 15 - "next"
Cohesion: 0.15
Nodes (15): nextConfig, next, aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick() (+7 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "duplicates.ts"
Cohesion: 0.16
Nodes (20): descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups(), duplicateReview(), DuplicateStatement, duplicateStatementIds(), eligible() (+12 more)

### Community 18 - "drive-sync.ts"
Cohesion: 0.28
Nodes (21): downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), isDriveConfigured(), uploadBackupFile(), cycle() (+13 more)

### Community 19 - "statement-rules.ts"
Cohesion: 0.09
Nodes (27): StatementRow, byCreation(), conditionPattern(), deleteStatementRule(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule() (+19 more)

### Community 20 - "export-import.ts"
Cohesion: 0.19
Nodes (15): FinpointDB, withoutActionModes(), brokenReferences(), importData(), monthlyBudgetFields(), parseImportFile(), SYNC_TABLES, TableName (+7 more)

### Community 21 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 22 - "records/page.tsx"
Cohesion: 0.12
Nodes (38): BudgetState, LocationFilter(), LocationFilterRow(), LocationRow, LocationTree, RecordCreatorHost(), react-day-picker, DateField() (+30 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (28): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+20 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.10
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.10
Nodes (34): descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue, companionsOf() (+26 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.18
Nodes (9): bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), scrollWithInput(), settledOverlayAlpha() (+1 more)

### Community 29 - "allocator/page.tsx"
Cohesion: 0.22
Nodes (16): AllocatorPage(), SelectionBar(), amountTone(), StatementAmount(), StatementBadges(), StatementRow, StatementTableOptions, StatementTitle() (+8 more)

### Community 30 - "core/routes.e2e.ts"
Cohesion: 0.11
Nodes (23): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, Child, october, september, PREMATURE (+15 more)

### Community 31 - "logic/locations.ts"
Cohesion: 0.17
Nodes (17): LocationRow, locationDefaults(), fitsInside(), LocationIndex, same(), typesFor(), changeLocationType(), checkFree() (+9 more)

### Community 32 - "duplicates/page.tsx"
Cohesion: 0.13
Nodes (51): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPendingPage(), CandidatePage (+43 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "cashflow-chart.tsx"
Cohesion: 0.27
Nodes (9): CashflowChart(), CashflowPoint, SurplusPoint, TotalSpendingChart(), FILTER_KEYS, RecordsSheetFilters, useRecordsSheet(), dayTicks() (+1 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "importer/page.tsx"
Cohesion: 0.20
Nodes (25): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), BANKS, ensureAccount(), combine(), dbsDescriptionKey() (+17 more)

### Community 37 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "types.d.ts"
Cohesion: 0.09
Nodes (22): Account, Allocation, AnalyticsSummary, AnalyticsTreatment, Appearance, Budget, Category, CategoryWithChildren (+14 more)

### Community 40 - "STYLE.md"
Cohesion: 0.09
Nodes (29): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+21 more)

### Community 41 - "lib/locations.ts"
Cohesion: 0.18
Nodes (16): legacyLocation(), migrateRecordLocations(), same(), SEPARATORS, countries(), COUNTRY_NAMES(), countryName(), LOCATION_TYPE_ICONS (+8 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "(month)/layout.tsx"
Cohesion: 0.22
Nodes (12): MonthLayout(), MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition(), Replace (+4 more)

### Community 44 - "sync/page.tsx"
Cohesion: 0.16
Nodes (28): metadata, PrivacyPage(), SECTIONS, DefaultLocationCard(), LocationsCard(), COUNT_ROWS, DataSettingsPage(), LINK_TONES (+20 more)

### Community 45 - "Button"
Cohesion: 0.14
Nodes (61): react, react-dom, sonner, @tanstack/react-form, AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), CategoryDialog() (+53 more)

### Community 46 - "input-group.tsx"
Cohesion: 0.26
Nodes (9): Props, TextareaField(), InputGroupAddon(), inputGroupAddonVariants, InputGroupButton(), inputGroupButtonVariants, InputGroupText(), InputGroupTextarea() (+1 more)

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
Cohesion: 0.12
Nodes (29): removeStatementDismissals(), ensureCanReplace(), replacementReason(), unmaskDescription(), descriptionSimilarity(), SAME_ACTIVITY, deletePendingStatement(), enrich() (+21 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.22
Nodes (7): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173), Verification

### Community 53 - "location-field.tsx"
Cohesion: 0.14
Nodes (34): @base-ui/react, format(), Props, ComboboxField(), Props, AUTOPOPULATED_BORDER, FieldErrorItem, FormField() (+26 more)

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

### Community 58 - "app-sidebar.tsx"
Cohesion: 0.06
Nodes (67): POST(), POST(), POST(), ReviewLinks(), NotFound(), Boot(), lucide-react, @vercel/analytics (+59 more)

### Community 59 - "monthpicker.tsx"
Cohesion: 0.33
Nodes (6): ButtonVariant, Month, MonthCal(), MonthCalProps, MonthPicker(), MONTHS

### Community 60 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.36
Nodes (7): Background Drive sync, bun test, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), src/logic/* (domain reads and operations), Workspace backup/reset operations

### Community 61 - "data.ts"
Cohesion: 0.11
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

### Community 66 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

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

### Community 71 - "formatCurrency"
Cohesion: 0.30
Nodes (12): PendingCard(), AllocateBar(), StatementTile(), Amount(), StatementReplacementReviewDialog(), StatementRow(), RecordAmount(), StatementOption() (+4 more)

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

### Community 94 - "record-editor.tsx"
Cohesion: 0.11
Nodes (54): AllocationMismatch(), allocatedOf(), AllocationEditCard(), AllocationList(), BankMark(), PreviewHeader(), PreviewItem(), PreviewRoute() (+46 more)

### Community 95 - "snapshot-hash.ts"
Cohesion: 0.23
Nodes (14): customLocation(), DEFAULT_LOCATION, DEFAULT_SETTINGS, FinpointSettings, hasCustomSettings(), readSettings(), replaceSettings(), digestSnapshot() (+6 more)

### Community 96 - "utils.ts"
Cohesion: 0.08
Nodes (58): AccountPage(), AccountCard(), AccountRow, AccountsPage(), BudgetPage(), getCategoryData(), Legend(), outsideKey() (+50 more)

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.11
Nodes (34): asPending(), RecordRow, flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam() (+26 more)

### Community 99 - "workspace.ts"
Cohesion: 0.20
Nodes (14): DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, clearAllData(), downloadExport(), exportData(), tableCounts(), SEED_HASH_KEY, seedIfEmpty() (+6 more)

### Community 100 - "fixtures.ts"
Cohesion: 0.24
Nodes (11): ScenarioName, WorkspaceDataset, WorkspaceTables, assertSeeded(), checkSeededMarker(), countStore(), seedInBrowser(), seedWorkspace() (+3 more)

### Community 101 - "playwright.config.ts"
Cohesion: 0.33
Nodes (3): desktopOnly, APP_URL, HARNESS_URL

### Community 102 - "app/layout.tsx"
Cohesion: 0.40
Nodes (3): metadata, RootLayout(), viewport

### Community 103 - "round2"
Cohesion: 0.09
Nodes (35): luxon, AccountRow, AllocationRow, db, round2(), AccountActivity, NO_ACTIVITY, AnalyticsRecord (+27 more)

### Community 104 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 106 - "support/motion.ts"
Cohesion: 0.26
Nodes (13): expectVisibleBackdrop(), attachSamplingFailure(), expectModalEntrance(), expectModalExit(), expectPopupEntrance(), matrixIsIdentity(), MotionFrame, MotionPose (+5 more)

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 683 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `(month)/page.tsx`, `pluralize`, `trend-chart.tsx`, `row-groups.tsx`, `next`, `alert-dialog.tsx`, `records/page.tsx`, `allocator/page.tsx`, `duplicates/page.tsx`, `importer/page.tsx`, `sync/page.tsx`, `Button`, `input-group.tsx`, `pagination.tsx`, `location-field.tsx`, `monthpicker.tsx`, `spending-calendar.tsx`, `formatCurrency`, `record-editor.tsx`, `utils.ts`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.108) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14453781512605043 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Button` to `auto-sync.ts`, `(month)/page.tsx`, `pluralize`, `cn`, `trend-chart.tsx`, `row-groups.tsx`, `next`, `alert-dialog.tsx`, `records/page.tsx`, `package.json`, `allocator/page.tsx`, `duplicates/page.tsx`, `importer/page.tsx`, `(month)/layout.tsx`, `sync/page.tsx`, `input-group.tsx`, `pagination.tsx`, `location-field.tsx`, `app-sidebar.tsx`, `monthpicker.tsx`, `spending-calendar.tsx`, `record-editor.tsx`, `utils.ts`, `app/layout.tsx`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11965811965811966 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `UI layer (app pages + components)`, `app-sidebar.tsx`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Should `google-drive.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09411764705882353 - nodes in this community are weakly interconnected._