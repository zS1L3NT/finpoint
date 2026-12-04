# Graph Report - ai-record-statement-pre-5f138a96d9227cc6  (2026-12-05)

## Corpus Check
- 293 files · ~246,577 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2202 nodes · 8619 edges · 104 communities (94 shown, 10 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 140 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `57e3df05`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- Button
- themeColor
- Tests README
- (month)/page.tsx
- records-sheet.tsx
- cn
- trend-chart.tsx
- @playwright/test
- db.ts
- lib/motion.ts
- compilerOptions
- core/editors.e2e.ts
- Button
- Validator
- allocator/page.tsx
- dependencies
- collectTests
- combobox.tsx
- formatCurrency
- vite.config.ts
- use-sync-status.ts
- category-history-chart.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- spending-calendar.tsx
- support/motion.ts
- displays.tsx
- primitives.tsx
- UI layer (app pages + components)
- auto-sync.ts
- components.json
- ValidationError
- duplicates/page.tsx
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- app-sidebar.tsx
- scripts
- sync/page.tsx
- export-import.ts
- budgets/[id]/page.tsx
- core/routes.e2e.ts
- formatter
- devDependencies
- pagination.tsx
- statements.ts
- Commands
- Next.js agent rules block ("This is NOT the Next.js you know")
- google-drive.ts
- optionalDependencies
- biome.json
- rules
- manifest.json
- category-filter.tsx
- statement-rules.ts
- records/page.tsx
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- drive-sync.ts
- STYLE.md
- tsconfig.e2e.json
- style
- app.tsx
- fixtures.ts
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
- records.ts
- (month)/layout.tsx
- workflows.e2e.ts
- radix-ui
- drive-auth-redirect.test.ts
- lucide-react
- auto-sync.test.ts
- alert.tsx

## God Nodes (most connected - your core abstractions)
1. `cn()` - 333 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 118 edges
4. `react` - 100 edges
5. `formatCurrency()` - 84 edges
6. `UiIcon()` - 63 edges
7. `RecordCreatorDialog()` - 62 edges
8. `AllocatorPendingPage()` - 48 edges
9. `round2()` - 48 edges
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

## Communities (104 total, 10 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.15
Nodes (33): CategoryRow, AnalyticsRecord, AnalyticsSummary, contribution(), summarize(), avg(), buildCashflowHistory(), buildCategories() (+25 more)

### Community 1 - "Button"
Cohesion: 0.06
Nodes (139): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, @base-ui/react, framer-motion, react, sonner, @tanstack/react-form, AllocationMismatch() (+131 more)

### Community 2 - "themeColor"
Cohesion: 0.18
Nodes (17): CashflowChart(), CashflowPoint, CategoryMovers(), Mover, DailySpendingChart(), MonthlyBudgetLine, SurplusPoint, TotalSpendingChart() (+9 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.12
Nodes (21): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardView, deltaOf() (+13 more)

### Community 5 - "records-sheet.tsx"
Cohesion: 0.16
Nodes (33): dexie-react-hooks, BudgetRecordsSheet(), byRecordDay, Shown, PendingStatementConfirmationSheet(), RecordSearchSheet(), WIDEN, byRecordDay (+25 more)

### Community 6 - "cn"
Cohesion: 0.13
Nodes (31): AppearanceSwitch(), SidebarContent(), SidebarContext, SidebarContextProps, SidebarFooter(), SidebarGroup(), SidebarGroupAction(), SidebarGroupContent() (+23 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.15
Nodes (18): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), arc() (+10 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (26): dexie, fake-indexeddb, luxon, DB_NAME, DB_VERSION, MetaRow, SettingsRow, digestSnapshot() (+18 more)

### Community 10 - "lib/motion.ts"
Cohesion: 0.18
Nodes (27): @tanstack/react-table, DataTable(), PaginatedDataTable(), GroupHeaderRow(), groupStarts(), GroupTotal(), isInteractiveTarget(), LeavingRows() (+19 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.09
Nodes (21): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), expectVisibleBackdrop() (+13 more)

### Community 13 - "Button"
Cohesion: 0.09
Nodes (40): BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow(), CategoriesPage(), CategoryDialogState, CategoryGroup() (+32 more)

### Community 14 - "Validator"
Cohesion: 0.25
Nodes (18): updateAccount(), createBudget(), validateBudget(), cleanInput(), dismissDuplicatePair(), restoreDuplicatePair(), createMonthlyBudget(), setMonthlyBudgetAmount() (+10 more)

### Community 15 - "allocator/page.tsx"
Cohesion: 0.13
Nodes (28): AccountPage(), AccountCard(), AccountRow, AccountsPage(), AllocatorPage(), RecordsPage(), StatementsPage(), PageContent() (+20 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 18 - "combobox.tsx"
Cohesion: 0.14
Nodes (20): ComboboxChip(), ComboboxChips(), ComboboxChipsInput(), ComboboxClear(), ComboboxCollection(), ComboboxEmpty(), ComboboxGroup(), ComboboxInput() (+12 more)

### Community 19 - "formatCurrency"
Cohesion: 0.12
Nodes (28): AllocateBar(), Amount(), Icon(), RecordAmount(), RecordOption(), StatementOption(), amountTone(), formatRowTime() (+20 more)

### Community 20 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 21 - "use-sync-status.ts"
Cohesion: 0.60
Nodes (4): useSyncStatus(), getSyncSnapshot(), subscribeSync(), SyncSnapshot

### Community 22 - "category-history-chart.tsx"
Cohesion: 0.14
Nodes (31): ImporterPage(), Step(), DashboardPage(), ScopedCardTitle(), ScopeLabel(), metadata, PrivacyPage(), SECTIONS (+23 more)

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
Cohesion: 0.10
Nodes (40): descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue, companionsOf() (+32 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.19
Nodes (8): bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), scrollWithInput(), settledOverlayAlpha()

### Community 29 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 30 - "support/motion.ts"
Cohesion: 0.12
Nodes (21): desktopOnly, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, attachSamplingFailure(), expectModalEntrance(), expectModalExit(), expectPopupEntrance() (+13 more)

### Community 31 - "displays.tsx"
Cohesion: 0.26
Nodes (11): Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric(), ValueSwap(), DURATION, EASE_OUT (+3 more)

### Community 32 - "primitives.tsx"
Cohesion: 0.10
Nodes (45): CardFooter(), DropdownMenu(), DropdownMenuCheckboxItem(), DropdownMenuContent(), DropdownMenuGroup(), DropdownMenuItem(), DropdownMenuLabel(), DropdownMenuPortal() (+37 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.15
Nodes (17): app/**/page.tsx, Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Interactive routes are "use client" (search params via next/navigation), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), Pages take no props (+9 more)

### Community 34 - "auto-sync.ts"
Cohesion: 0.15
Nodes (28): isDriveConfigured(), armPushTimer(), cycle(), emit(), eventListeners, exclusive(), finishCycle(), flushOnHide() (+20 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.17
Nodes (21): xlsx, ensureAccount(), combine(), dbsDescriptionKey(), debitCreditAmount(), descriptionKey(), importDbs(), importFiles() (+13 more)

### Community 37 - "duplicates/page.tsx"
Cohesion: 0.15
Nodes (27): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPendingPage(), CandidatePage (+19 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "types.d.ts"
Cohesion: 0.12
Nodes (16): Account, AnalyticsSummary, Appearance, Budget, Category, LocationValue, MonthlyBudget, MonthlyBudgetChoice (+8 more)

### Community 40 - "STYLE.md"
Cohesion: 0.18
Nodes (16): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+8 more)

### Community 41 - "app-sidebar.tsx"
Cohesion: 0.05
Nodes (78): POST(), POST(), POST(), metadata, RootLayout(), viewport, ReviewLinks(), NotFound() (+70 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "sync/page.tsx"
Cohesion: 0.15
Nodes (24): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+16 more)

### Community 44 - "export-import.ts"
Cohesion: 0.09
Nodes (34): FinpointDB, withoutActionModes(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, brokenReferences(), EXPORT_VERSION, FinpointExport, monthlyBudgetFields() (+26 more)

### Community 45 - "budgets/[id]/page.tsx"
Cohesion: 0.15
Nodes (19): BudgetPage(), attach(), detach(), getCategoryData(), Legend(), outsideKey(), BudgetProgressChart(), OUTSIDE (+11 more)

### Community 46 - "core/routes.e2e.ts"
Cohesion: 0.14
Nodes (17): denseCardConsumers, Child, october, september, PREMATURE, routeReady, titles, IDS (+9 more)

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
Nodes (48): handleSubmit(), asPending(), round2(), AccountActivity, NO_ACTIVITY, allocationOutcome(), descriptionAnchors(), dismissedDuplicatePairs() (+40 more)

### Community 51 - "Commands"
Cohesion: 0.20
Nodes (11): Agent Behavior, Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands (+3 more)

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.18
Nodes (9): app/api/auth/* Route Handlers, bun test, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Domain and importer tests (Dexie with in-memory IndexedDB), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173) (+1 more)

### Community 53 - "google-drive.ts"
Cohesion: 0.15
Nodes (19): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, DriveAction, DriveFileMeta, ensureDriveToken(), ensureDriveTokenSilent() (+11 more)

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

### Community 58 - "category-filter.tsx"
Cohesion: 0.21
Nodes (17): CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty(), CommandGroup(), CommandInput(), CommandItem(), CommandList() (+9 more)

### Community 59 - "statement-rules.ts"
Cohesion: 0.09
Nodes (25): StatementRow, CategoryInput, checkReferences(), createCategory(), updateCategory(), TREATMENT_VALUES, byCreation(), conditionPattern() (+17 more)

### Community 60 - "records/page.tsx"
Cohesion: 0.39
Nodes (14): ScopeSelect(), RecordFilters(), learnedSignals(), SettingsPage(), FilterField(), FilterSelect(), Select(), SelectContent() (+6 more)

### Community 61 - "data.ts"
Cohesion: 0.14
Nodes (20): AccountRow, AllocationRow, AnalyticsMonthRow, BudgetRecordRow, BudgetRow, DuplicateDismissalRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow (+12 more)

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

### Community 66 - "drive-sync.ts"
Cohesion: 0.30
Nodes (16): completeDriveRedirect(), downloadBackupFile(), driveFetch(), findBackupFile(), getClockSkewMs(), getFileMeta(), uploadBackupFile(), SEED_HASH_KEY (+8 more)

### Community 67 - "STYLE.md"
Cohesion: 0.17
Nodes (13): APIs, Arguments, And Props, Code Style, Consistency, Copy, Core, Earning Its Place, Finpoint Style Additions, Grouping And Order (+5 more)

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "app.tsx"
Cohesion: 0.32
Nodes (5): react-dom, App(), HarnessSection, sectionFromLocation(), root

### Community 71 - "fixtures.ts"
Cohesion: 0.24
Nodes (11): ScenarioName, WorkspaceDataset, WorkspaceTables, assertSeeded(), checkSeededMarker(), countStore(), seedInBrowser(), seedWorkspace() (+3 more)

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

### Community 95 - "records.ts"
Cohesion: 0.09
Nodes (40): db, RecordRow, locationLabel(), compareRecords(), flagParam(), listParam(), looseFlagParam(), numberParam() (+32 more)

### Community 96 - "(month)/layout.tsx"
Cohesion: 0.23
Nodes (10): MonthLayout(), MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition(), Replace (+2 more)

### Community 97 - "workflows.e2e.ts"
Cohesion: 0.15
Nodes (3): StatementRule, DBS_VALID, learnedCoffee()

### Community 98 - "radix-ui"
Cohesion: 0.27
Nodes (9): radix-ui, AppHeader(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator(), Separator() (+1 more)

### Community 99 - "drive-auth-redirect.test.ts"
Cohesion: 0.18
Nodes (9): disconnectDrive(), takeDriveRedirectCallback(), wasVaultProven(), disconnectDriveSync(), FakeWindow, realEnv, realNavigatorDescriptor, realWindowDescriptor (+1 more)

### Community 100 - "lucide-react"
Cohesion: 0.22
Nodes (11): lucide-react, react-day-picker, buttonVariants, Calendar(), CalendarDayButton(), ButtonVariant, Month, MonthCal() (+3 more)

### Community 101 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 102 - "alert.tsx"
Cohesion: 0.33
Nodes (6): class-variance-authority, Alert(), AlertAction(), AlertDescription(), AlertTitle(), alertVariants

## Knowledge Gaps
- **84 isolated node(s):** `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)`, `gitmoji.dev`, `Test areas (one file per area)` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 686 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `Button`, `themeColor`, `(month)/page.tsx`, `records-sheet.tsx`, `trend-chart.tsx`, `lib/motion.ts`, `Button`, `allocator/page.tsx`, `combobox.tsx`, `formatCurrency`, `category-history-chart.tsx`, `spending-calendar.tsx`, `displays.tsx`, `primitives.tsx`, `duplicates/page.tsx`, `app-sidebar.tsx`, `sync/page.tsx`, `pagination.tsx`, `category-filter.tsx`, `records/page.tsx`, `alert-dialog.tsx`, `radix-ui`, `lucide-react`, `alert.tsx`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **What connects `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14789915966386555 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Button` to `(month)/page.tsx`, `records-sheet.tsx`, `cn`, `trend-chart.tsx`, `lib/motion.ts`, `Button`, `allocator/page.tsx`, `combobox.tsx`, `formatCurrency`, `use-sync-status.ts`, `category-history-chart.tsx`, `package.json`, `spending-calendar.tsx`, `displays.tsx`, `primitives.tsx`, `duplicates/page.tsx`, `app-sidebar.tsx`, `sync/page.tsx`, `budgets/[id]/page.tsx`, `pagination.tsx`, `category-filter.tsx`, `records/page.tsx`, `app.tsx`, `alert-dialog.tsx`, `(month)/layout.tsx`, `radix-ui`, `lucide-react`, `alert.tsx`?**
  _High betweenness centrality (0.059) - this node is a cross-community bridge._
- **Should `Button` be split into smaller, more focused modules?**
  _Cohesion score 0.055739610578320255 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `UI layer (app pages + components)` to `app-sidebar.tsx`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.05446853516657853 - nodes in this community are weakly interconnected._