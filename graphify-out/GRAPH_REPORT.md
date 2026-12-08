# Graph Report - t3-b2f4df73-c9b6c44d38b04069  (2026-12-08)

## Corpus Check
- 292 files · ~277,901 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2197 nodes · 8760 edges · 104 communities (95 shown, 9 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 141 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b6564d54`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- Button
- sync/page.tsx
- Tests README
- (month)/page.tsx
- amount-filter.tsx
- cn
- trend-chart.tsx
- fixtures.ts
- db.ts
- row-groups.tsx
- compilerOptions
- editors.ts
- export-import.ts
- Validator
- category-history-chart.tsx
- dependencies
- settings/page.tsx
- allocator/page.tsx
- statement-rules.ts
- accounts/page.tsx
- alert-dialog.tsx
- records/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- (month)/layout.tsx
- animations/tables.e2e.ts
- record-creator.tsx
- duplicates/page.tsx
- IndexedDB (Dexie)
- themeColor
- components.json
- ValidationError
- collectTests
- transaction-checks.test.ts
- types.d.ts
- STYLE.md
- icon.tsx
- scripts
- calendar.tsx
- fixtures.ts
- ui/field.tsx
- framer-motion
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
- app-sidebar.tsx
- FormsSection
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
- radix-ui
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
- app/layout.tsx
- auth-vault.ts
- monthly-budget-usage.tsx
- auto-sync.test.ts
- records.ts
- utils.ts
- sidebar.tsx
- react
- budgets/[id]/page.tsx
- test

## God Nodes (most connected - your core abstractions)
1. `cn()` - 338 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 123 edges
4. `react` - 102 edges
5. `formatCurrency()` - 83 edges
6. `UiIcon()` - 61 edges
7. `RecordCreatorDialog()` - 57 edges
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
- `SECTIONS` --calls--> `treatmentLabel()`  [EXTRACTED]
  app/categories/page.tsx → src/lib/analytics.ts
- `Boot()` --indirect_call--> `preloadCategoryIcons()`  [INFERRED]
  app/providers.tsx → src/components/icon.tsx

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

## Communities (104 total, 9 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.10
Nodes (45): AccountRow, AnalyticsMonthRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, round2(), AccountActivity, NO_ACTIVITY, AnalyticsRecord (+37 more)

### Community 1 - "Button"
Cohesion: 0.23
Nodes (36): sonner, AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), DuplicateReviewDialog(), StatementTile(), COLOURS, MonthlyBudgetDialog() (+28 more)

### Community 2 - "sync/page.tsx"
Cohesion: 0.05
Nodes (90): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+82 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.13
Nodes (26): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+18 more)

### Community 5 - "amount-filter.tsx"
Cohesion: 0.17
Nodes (32): BudgetRecordsSheet(), byRecordDay, Shown, RecordSearchSheet(), WIDEN, byRecordDay, RecordsSheet(), StatementOption() (+24 more)

### Community 6 - "cn"
Cohesion: 0.09
Nodes (68): AlertAction(), CardAction(), CardFooter(), ComboboxChip(), ComboboxChips(), ComboboxChipsInput(), ComboboxClear(), ComboboxCollection() (+60 more)

### Community 7 - "trend-chart.tsx"
Cohesion: 0.20
Nodes (15): bar(), BarChart(), BarSeries, PAD, ChartFrame(), ChartSize, ReadoutRows(), PAD (+7 more)

### Community 8 - "fixtures.ts"
Cohesion: 0.23
Nodes (7): @playwright/test, cardTitles, card(), chartTooltip, overview, overviewCharts, themedRgb()

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (18): dexie, fake-indexeddb, luxon, xlsx, DB_NAME, DB_VERSION, MetaRow, SettingsRow (+10 more)

### Community 10 - "row-groups.tsx"
Cohesion: 0.21
Nodes (27): @tanstack/react-table, DataTable(), PaginatedDataTable(), GroupHeaderRow(), groupStarts(), GroupTotal(), isInteractiveTarget(), LeavingRows() (+19 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "editors.ts"
Cohesion: 0.08
Nodes (21): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), getScenario() (+13 more)

### Community 13 - "export-import.ts"
Cohesion: 0.07
Nodes (53): db, FinpointDB, withoutActionModes(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, brokenReferences(), clearAllData(), downloadExport() (+45 more)

### Community 14 - "Validator"
Cohesion: 0.23
Nodes (20): updateAccount(), createBudget(), validateBudget(), cleanInput(), dismissDuplicatePair(), fixDuplicates(), restoreDuplicatePair(), createMonthlyBudget() (+12 more)

### Community 15 - "category-history-chart.tsx"
Cohesion: 0.23
Nodes (13): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+5 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "settings/page.tsx"
Cohesion: 0.15
Nodes (26): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step(), metadata, PrivacyPage(), SECTIONS, learnedSignals() (+18 more)

### Community 18 - "allocator/page.tsx"
Cohesion: 0.26
Nodes (24): AccountPage(), AllocatorPage(), RecordsPage(), StatementsPage(), StatementDialog(), byDay(), StatementAmount(), StatementBadges() (+16 more)

### Community 19 - "statement-rules.ts"
Cohesion: 0.15
Nodes (16): StatementRow, byCreation(), conditionPattern(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule(), RuleRecommendation (+8 more)

### Community 20 - "accounts/page.tsx"
Cohesion: 0.15
Nodes (22): AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), formatBudgetDateWindow(), CategoriesPage() (+14 more)

### Community 21 - "alert-dialog.tsx"
Cohesion: 0.34
Nodes (12): DriveOverwriteConfirmation(), AlertDialog(), AlertDialogAction(), AlertDialogCancel(), AlertDialogContent(), AlertDialogDescription(), AlertDialogFooter(), AlertDialogHeader() (+4 more)

### Community 22 - "records/page.tsx"
Cohesion: 0.22
Nodes (22): LocationFilter(), TreeGuides(), DateField(), Props, CategoryFilter(), CategoryFilterItem(), FilterField(), Command() (+14 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (27): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+19 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.10
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.06
Nodes (57): PreviewStop(), AllocationRow, MonthlyBudgetRow, buildLocationList(), buildLocationTree(), expandKnownLocations(), indexLocations(), locationInputSuggestions() (+49 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.14
Nodes (10): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), expectDropdownPreservesScroll(), expectVisibleBackdrop(), scrollWithInput(), settledOverlayAlpha() (+2 more)

### Community 29 - "(month)/layout.tsx"
Cohesion: 0.18
Nodes (14): MonthLayout(), MonthHeaderPortal(), MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, useMonthParams(), armMonthTransition(), FILTER_KEYS (+6 more)

### Community 30 - "animations/tables.e2e.ts"
Cohesion: 0.12
Nodes (25): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, Child, october, september, installDateOnly() (+17 more)

### Community 31 - "record-creator.tsx"
Cohesion: 0.15
Nodes (18): RecordCreatorHost(), @tanstack/react-form, RecordCreatorDialog(), TextareaField(), ScrollArea(), ScrollBar(), COLLAPSE_MOTION, FIELD_NOTE_COLLAPSE_MOTION (+10 more)

### Community 32 - "duplicates/page.tsx"
Cohesion: 0.15
Nodes (42): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPendingPage(), CandidatePage (+34 more)

### Community 33 - "IndexedDB (Dexie)"
Cohesion: 0.29
Nodes (6): IndexedDB (Dexie), Interactive routes are "use client" (search params via next/navigation), Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), URL search params (filters and pagination)

### Community 34 - "themeColor"
Cohesion: 0.20
Nodes (13): CashflowChart(), CashflowPoint, CategoryMovers(), Mover, CategorySpendingMix(), DailySpendingChart(), MonthlyBudgetLine, SurplusPoint (+5 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.19
Nodes (25): ensureAccount(), CategoryInput, checkReferences(), createCategory(), updateCategory(), combine(), dbsDescriptionKey(), debitCreditAmount() (+17 more)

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

### Community 41 - "icon.tsx"
Cohesion: 0.25
Nodes (9): DynamicUiIcon(), ICON_NAMES, iconNameSet, loadedIcons, loadIcon(), loadingIcons, normalize(), preloadCategoryIcons() (+1 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "calendar.tsx"
Cohesion: 0.23
Nodes (10): react-day-picker, buttonVariants, Calendar(), CalendarDayButton(), ButtonVariant, Month, MonthCal(), MonthCalProps (+2 more)

### Community 44 - "fixtures.ts"
Cohesion: 0.27
Nodes (10): ScenarioName, WorkspaceTables, assertSeeded(), checkSeededMarker(), countStore(), seedInBrowser(), seedWorkspace(), STORE_NAMES (+2 more)

### Community 45 - "ui/field.tsx"
Cohesion: 0.10
Nodes (41): BudgetState, @base-ui/react, format(), Props, ComboboxField(), Props, DateRange(), DateRangeValue (+33 more)

### Community 46 - "framer-motion"
Cohesion: 0.26
Nodes (9): framer-motion, Sparkline(), DetailSummary(), DetailSummaryItem(), Metric(), ValueSwap(), DURATION, EASE_OUT (+1 more)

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
Nodes (47): asPending(), descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups(), duplicateReview(), DuplicateStatement, duplicateStatementIds() (+39 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.18
Nodes (9): app/api/auth/* Route Handlers, bun test, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Domain and importer tests (Dexie with in-memory IndexedDB), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173) (+1 more)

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

### Community 58 - "app-sidebar.tsx"
Cohesion: 0.07
Nodes (59): NotFound(), Boot(), lucide-react, @vercel/analytics, @vercel/speed-insights, AppearanceOption, APPEARANCES, AppSidebar() (+51 more)

### Community 59 - "FormsSection"
Cohesion: 0.31
Nodes (6): react-dom, App(), HarnessSection, sectionFromLocation(), FormsSection(), root

### Community 60 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.38
Nodes (8): Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), src/routes.ts (centralized route paths), Static content pages (privacy, terms) are server components, UI layer (app pages + components), Workspace backup/reset operations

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

### Community 66 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 67 - "src/components/*"
Cohesion: 0.20
Nodes (7): Agent Behavior, app/**/page.tsx, Generated / Ignored Files, Pages take no props, src/components/*, src/components/ui/**/*, useLiveQuery

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 71 - "radix-ui"
Cohesion: 0.17
Nodes (13): class-variance-authority, radix-ui, AppHeader(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator() (+5 more)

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

### Community 94 - "app/layout.tsx"
Cohesion: 0.50
Nodes (3): metadata, RootLayout(), viewport

### Community 95 - "auth-vault.ts"
Cohesion: 0.29
Nodes (14): POST(), POST(), POST(), jose, AUTH_COOKIE_NAME, authCookie(), authCookieConfig(), clientIp() (+6 more)

### Community 96 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "records.ts"
Cohesion: 0.11
Nodes (31): CategoryRow, RecordRow, compareRecords(), loadDashboardTables(), flagParam(), listParam(), looseFlagParam(), numberParam() (+23 more)

### Community 99 - "utils.ts"
Cohesion: 0.14
Nodes (41): AllocateBar(), AllocationMismatch(), allocatedOf(), AllocationEditCard(), AllocationList(), BankMark(), PreviewHeader(), PreviewItem() (+33 more)

### Community 100 - "sidebar.tsx"
Cohesion: 0.09
Nodes (31): Providers(), AppearanceSwitch(), SidebarContent(), SidebarContext, SidebarContextProps, SidebarFooter(), SidebarGroup(), SidebarGroupAction() (+23 more)

### Community 102 - "react"
Cohesion: 0.12
Nodes (39): Rule, RuleSentence(), StatementRulesPage(), react, CategoryDialog(), CategoryFormValues, EMPTY_FORM_VALUES, iconLabel() (+31 more)

### Community 103 - "budgets/[id]/page.tsx"
Cohesion: 0.17
Nodes (19): BudgetPage(), getCategoryData(), Legend(), outsideKey(), BudgetProgressChart(), OUTSIDE, MetricGrid(), SelectionBar() (+11 more)

### Community 106 - "test"
Cohesion: 0.19
Nodes (5): expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), test, expectModalEntrance(), expectModalExit()

## Knowledge Gaps
- **84 isolated node(s):** `@fontsource-variable/inter`, `shadcn`, `tailwindcss`, `tw-animate-css`, `@biomejs/biome` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 673 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `Button`, `sync/page.tsx`, `(month)/page.tsx`, `amount-filter.tsx`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `settings/page.tsx`, `allocator/page.tsx`, `accounts/page.tsx`, `alert-dialog.tsx`, `records/page.tsx`, `suggestions.ts`, `record-creator.tsx`, `duplicates/page.tsx`, `themeColor`, `icon.tsx`, `calendar.tsx`, `ui/field.tsx`, `framer-motion`, `pagination.tsx`, `app-sidebar.tsx`, `spending-calendar.tsx`, `radix-ui`, `monthly-budget-usage.tsx`, `utils.ts`, `sidebar.tsx`, `react`, `budgets/[id]/page.tsx`?**
  _High betweenness centrality (0.114) - this node is a cross-community bridge._
- **What connects `@fontsource-variable/inter`, `shadcn`, `tailwindcss` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0965166908563135 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `Button`, `sync/page.tsx`, `(month)/page.tsx`, `amount-filter.tsx`, `cn`, `trend-chart.tsx`, `row-groups.tsx`, `category-history-chart.tsx`, `settings/page.tsx`, `allocator/page.tsx`, `accounts/page.tsx`, `alert-dialog.tsx`, `records/page.tsx`, `package.json`, `(month)/layout.tsx`, `record-creator.tsx`, `duplicates/page.tsx`, `icon.tsx`, `calendar.tsx`, `ui/field.tsx`, `framer-motion`, `pagination.tsx`, `statements.ts`, `app-sidebar.tsx`, `FormsSection`, `spending-calendar.tsx`, `radix-ui`, `app/layout.tsx`, `monthly-budget-usage.tsx`, `utils.ts`, `sidebar.tsx`, `budgets/[id]/page.tsx`?**
  _High betweenness centrality (0.070) - this node is a cross-community bridge._
- **Should `sync/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.054343434343434346 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `IndexedDB (Dexie)`, `app-sidebar.tsx`?**
  _High betweenness centrality (0.060) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.05446853516657853 - nodes in this community are weakly interconnected._