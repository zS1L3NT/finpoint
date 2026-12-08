# Graph Report - t3-b2f4df73-c9b6c44d38b04069  (2026-12-08)

## Corpus Check
- 296 files · ~289,831 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2272 nodes · 9089 edges · 107 communities (98 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 160 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d6c6cd45`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- auto-sync.ts
- google-drive.ts
- Tests README
- (month)/page.tsx
- ref_types
- primitives.tsx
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
- cn
- drive-sync.ts
- statement-rules.ts
- ui/field.tsx
- alert-dialog.tsx
- command.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- accounts/[id]/page.tsx
- fixtures.ts
- logic/locations.ts
- records/page.tsx
- src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)
- themeColor
- components.json
- ValidationError
- collectTests
- budgets.ts
- types.d.ts
- Monthly Budget
- lib/locations.ts
- scripts
- (month)/layout.tsx
- settings/page.tsx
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
- lucide-react
- sync/page.tsx
- data.ts
- formatter
- Records
- STYLE.md
- Domain docs (single-context layout)
- vite.config.ts
- src/components/*
- tsconfig.e2e.json
- style
- spending-calendar.tsx
- utils.ts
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
- LocationIndex
- record-places.test.ts
- icon.tsx
- auto-sync.test.ts
- records.ts
- createRecord
- scripts/city-list.ts
- suggestions.test.ts
- app/layout.tsx
- budgets/[id]/page.tsx
- monthly-budget-usage.tsx
- State persistence rule (ephemeral UI state vs IndexedDB)
- animations/tables.e2e.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 338 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 127 edges
4. `react` - 102 edges
5. `formatCurrency()` - 83 edges
6. `UiIcon()` - 63 edges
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

## Communities (107 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.11
Nodes (41): AllocationRow, CategoryRow, RecordRow, AnalyticsRecord, AnalyticsSummary, contribution(), summarize(), avg() (+33 more)

### Community 1 - "auto-sync.ts"
Cohesion: 0.10
Nodes (29): Boot(), useSyncStatus(), useSyncToasts(), armPushTimer(), emit(), eventListeners, exclusive(), finishCycle() (+21 more)

### Community 2 - "google-drive.ts"
Cohesion: 0.10
Nodes (26): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), DriveAction, DriveFileMeta (+18 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.12
Nodes (25): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+17 more)

### Community 5 - "ref_types"
Cohesion: 0.13
Nodes (42): RecordCreatorHost(), RecordsPage(), BudgetRecordsSheet(), byRecordDay, Shown, RecordSearchSheet(), WIDEN, byRecordDay (+34 more)

### Community 6 - "primitives.tsx"
Cohesion: 0.10
Nodes (44): AlertAction(), CardAction(), ComboboxCollection(), ComboboxGroup(), ComboboxLabel(), ComboboxSeparator(), DropdownMenu(), DropdownMenuCheckboxItem() (+36 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.19
Nodes (14): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), PAD (+6 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.05
Nodes (27): dexie, fake-indexeddb, luxon, xlsx, AnalyticsMonthRow, BudgetRecordRow, BudgetRow, DB_NAME (+19 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.12
Nodes (39): framer-motion, react-dom, @tanstack/react-table, Sparkline(), DetailSummaryItem(), DataTable(), PaginatedDataTable(), GroupHeaderRow() (+31 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (23): Editor, editors, editors, locationWorkspace(), longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet() (+15 more)

### Community 13 - "export-import.ts"
Cohesion: 0.08
Nodes (45): db, FinpointDB, withoutActionModes(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, brokenReferences(), clearAllData(), downloadExport() (+37 more)

### Community 14 - "Validator"
Cohesion: 0.24
Nodes (19): normalizeLocation(), updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), eligible(), fixDuplicates(), restoreDuplicatePair() (+11 more)

### Community 15 - "category-history-chart.tsx"
Cohesion: 0.23
Nodes (13): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+5 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "cn"
Cohesion: 0.11
Nodes (34): AppearanceSwitch(), ScrollArea(), ScrollBar(), SidebarContent(), SidebarContext, SidebarContextProps, SidebarFooter(), SidebarGroup() (+26 more)

### Community 18 - "drive-sync.ts"
Cohesion: 0.28
Nodes (22): downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), isDriveConfigured(), uploadBackupFile(), hashSnapshot() (+14 more)

### Community 19 - "statement-rules.ts"
Cohesion: 0.20
Nodes (14): TREATMENT_VALUES, byCreation(), conditionPattern(), deleteStatementRule(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule() (+6 more)

### Community 20 - "ui/field.tsx"
Cohesion: 0.12
Nodes (19): class-variance-authority, radix-ui, AppHeader(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldContent() (+11 more)

### Community 21 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 22 - "command.tsx"
Cohesion: 0.21
Nodes (20): LocationFilter(), LocationFilterRow(), DateField(), Props, CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty() (+12 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.06
Nodes (30): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+22 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.11
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.09
Nodes (43): MonthlyBudgetRow, descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue (+35 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.13
Nodes (12): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), expectVisibleBackdrop() (+4 more)

### Community 29 - "accounts/[id]/page.tsx"
Cohesion: 0.21
Nodes (16): AccountPage(), Metric(), MetricGrid(), amountTone(), StatementAmount(), StatementBadges(), StatementRow, StatementTableOptions (+8 more)

### Community 30 - "fixtures.ts"
Cohesion: 0.12
Nodes (22): Child, october, september, PREMATURE, routeReady, titles, WorkspaceDataset, installDateOnly() (+14 more)

### Community 31 - "logic/locations.ts"
Cohesion: 0.22
Nodes (19): LocationRow, locationDefaults(), readSettings(), replaceSettings(), fitsInside(), changeLocationType(), checkFree(), editLocations() (+11 more)

### Community 32 - "records/page.tsx"
Cohesion: 0.16
Nodes (48): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPage(), AllocatorPendingPage() (+40 more)

### Community 33 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.28
Nodes (10): Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), Project Shape, React Compiler (enabled), src/routes.ts (centralized route paths), Static content pages (privacy, terms) are server components (+2 more)

### Community 34 - "themeColor"
Cohesion: 0.26
Nodes (13): CashflowChart(), CashflowPoint, DailySpendingChart(), MonthlyBudgetLine, SurplusPoint, TotalSpendingChart(), TrendChart(), MonthlyBudgetBadge() (+5 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.26
Nodes (20): ensureAccount(), combine(), dbsDescriptionKey(), debitCreditAmount(), descriptionKey(), importDbs(), importFiles(), importOcbc() (+12 more)

### Community 37 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 38 - "budgets.ts"
Cohesion: 0.12
Nodes (10): attachBudgetRecord(), attachBudgetRecords(), BudgetDetail, BudgetFilters, BudgetProgressPoint, detachBudgetRecord(), detachBudgetRecords(), HELD (+2 more)

### Community 39 - "types.d.ts"
Cohesion: 0.09
Nodes (22): Account, Allocation, AnalyticsSummary, AnalyticsTreatment, Appearance, Budget, Category, CategoryWithChildren (+14 more)

### Community 40 - "Monthly Budget"
Cohesion: 0.18
Nodes (16): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+8 more)

### Community 41 - "lib/locations.ts"
Cohesion: 0.14
Nodes (22): legacyLocation(), migrateRecordLocations(), same(), SEPARATORS, CITY_LIST, cityCountriesOf(), countries(), countryName() (+14 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "(month)/layout.tsx"
Cohesion: 0.22
Nodes (12): MonthLayout(), MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition(), Replace (+4 more)

### Community 44 - "settings/page.tsx"
Cohesion: 0.14
Nodes (31): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), metadata, PrivacyPage(), SECTIONS, DefaultLocationCard() (+23 more)

### Community 45 - "Button"
Cohesion: 0.07
Nodes (126): react, react-day-picker, sonner, @tanstack/react-form, AllocationMismatch(), AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog() (+118 more)

### Community 46 - "input-group.tsx"
Cohesion: 0.36
Nodes (6): InputGroupAddon(), inputGroupAddonVariants, inputGroupButtonVariants, InputGroupText(), InputGroupTextarea(), Textarea()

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
Cohesion: 0.08
Nodes (53): AccountRow, StatementRow, AccountActivity, NO_ACTIVITY, compareRecords(), descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup (+45 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.25
Nodes (6): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173)

### Community 53 - "location-field.tsx"
Cohesion: 0.14
Nodes (33): @base-ui/react, ComboboxField(), Props, AUTOPOPULATED_BORDER, FieldErrorItem, FormFieldProps, PENDING_BORDER, LocationInput (+25 more)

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
Cohesion: 0.07
Nodes (59): POST(), POST(), POST(), NotFound(), AppearanceOption, APPEARANCES, AppSidebar(), SyncDot() (+51 more)

### Community 59 - "lucide-react"
Cohesion: 0.18
Nodes (10): Providers(), lucide-react, ButtonVariant, Month, MonthCal(), MonthCalProps, MonthPicker(), MONTHS (+2 more)

### Community 60 - "sync/page.tsx"
Cohesion: 0.20
Nodes (14): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+6 more)

### Community 61 - "data.ts"
Cohesion: 0.11
Nodes (18): DBS_VALID, money(), previewAllocation(), buildDense(), buildEmpty(), buildPopulated(), cycle(), DEFAULT_SETTINGS (+10 more)

### Community 62 - "formatter"
Cohesion: 0.25
Nodes (8): formatter, attributePosition, enabled, formatWithErrors, indentStyle, indentWidth, lineEnding, lineWidth

### Community 63 - "Records"
Cohesion: 0.32
Nodes (8): Allocator, Budgets, Categories, Dashboard, Statement-allocation-record model, Monthly Budgets, Records, Statement importer

### Community 64 - "STYLE.md"
Cohesion: 0.13
Nodes (17): Old Laravel Api/*Controller mapping, Laravel-shaped { field: string[] } error maps, ValidationError, Validator, APIs, Arguments, And Props, Code Style, Consistency, Copy (+9 more)

### Community 65 - "Domain docs (single-context layout)"
Cohesion: 0.40
Nodes (6): Agent skills, CONTEXT.md, Domain docs (single-context layout), Domain Language, Issue tracker (local specs and tickets), .scratch/ local work tracking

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

### Community 71 - "utils.ts"
Cohesion: 0.17
Nodes (23): CandidateResults(), PendingCard(), AllocateBar(), Mover, DuplicateReviewDialog(), StatementTile(), Amount(), dateDifferenceLabel() (+15 more)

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

### Community 94 - "LocationIndex"
Cohesion: 0.34
Nodes (3): LocationIndex, same(), listLocationTree()

### Community 95 - "record-places.test.ts"
Cohesion: 0.18
Nodes (12): customLocation(), hasCustomSettings(), digestSnapshot(), hashLegacySnapshot(), Snapshot, syncedTables(), at(), decided() (+4 more)

### Community 96 - "icon.tsx"
Cohesion: 0.09
Nodes (42): AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow() (+34 more)

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.15
Nodes (22): partsText(), flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam(), getMonthlyRecords() (+14 more)

### Community 99 - "createRecord"
Cohesion: 0.24
Nodes (11): asPending(), createBudget(), placeLocation(), analyticsValues(), checkMonthlyBudget(), ConflictError, createRecord(), updateRecord() (+3 more)

### Community 100 - "scripts/city-list.ts"
Cohesion: 0.18
Nodes (9): byCountry, byName, cities, City, cityStates, data, kept, regions (+1 more)

### Community 101 - "suggestions.test.ts"
Cohesion: 0.39
Nodes (6): decided(), Details, live(), placed(), record(), statement()

### Community 102 - "app/layout.tsx"
Cohesion: 0.22
Nodes (8): bun test, IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), String primary keys (not auto-increment), Verification, metadata, RootLayout(), viewport

### Community 103 - "budgets/[id]/page.tsx"
Cohesion: 0.25
Nodes (12): BudgetPage(), getCategoryData(), Legend(), outsideKey(), BudgetProgressChart(), OUTSIDE, CategorySpendingMix(), SelectionBar() (+4 more)

### Community 104 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 105 - "State persistence rule (ephemeral UI state vs IndexedDB)"
Cohesion: 0.33
Nodes (5): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), Pages take no props, Root Suspense (keeps routes static), URL search params (filters and pagination)

### Community 106 - "animations/tables.e2e.ts"
Cohesion: 0.15
Nodes (20): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, attachSamplingFailure(), expectModalEntrance(), expectModalExit(), expectPopupEntrance() (+12 more)

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 694 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `(month)/page.tsx`, `ref_types`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `ui/field.tsx`, `alert-dialog.tsx`, `command.tsx`, `accounts/[id]/page.tsx`, `records/page.tsx`, `themeColor`, `settings/page.tsx`, `Button`, `input-group.tsx`, `pagination.tsx`, `location-field.tsx`, `lucide-react`, `sync/page.tsx`, `spending-calendar.tsx`, `utils.ts`, `icon.tsx`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1111111111111111 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `auto-sync.ts`, `app/layout.tsx`?**
  _High betweenness centrality (0.067) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.10227272727272728 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Button` to `auto-sync.ts`, `(month)/page.tsx`, `ref_types`, `primitives.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `cn`, `ui/field.tsx`, `alert-dialog.tsx`, `command.tsx`, `package.json`, `accounts/[id]/page.tsx`, `records/page.tsx`, `(month)/layout.tsx`, `settings/page.tsx`, `input-group.tsx`, `pagination.tsx`, `location-field.tsx`, `app-sidebar.tsx`, `lucide-react`, `sync/page.tsx`, `spending-calendar.tsx`, `utils.ts`, `icon.tsx`, `app/layout.tsx`, `budgets/[id]/page.tsx`, `monthly-budget-usage.tsx`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Should `google-drive.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.1028225806451613 - nodes in this community are weakly interconnected._