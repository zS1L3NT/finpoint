# Graph Report - ai-record-statement-pre-5f138a96d9227cc6  (2026-12-06)

## Corpus Check
- 293 files · ~248,659 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2205 nodes · 8631 edges · 108 communities (97 shown, 11 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 140 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e27b8f21`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- Button
- budgets.ts
- Tests README
- (month)/page.tsx
- records-sheet.tsx
- cn
- category-history-chart.tsx
- @playwright/test
- db.ts
- lib/motion.ts
- compilerOptions
- core/editors.e2e.ts
- accounts/page.tsx
- Validator
- allocator/page.tsx
- dependencies
- collectTests
- text-field.tsx
- record-columns.tsx
- vite.config.ts
- record-editor.tsx
- sync/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- spending-calendar.tsx
- support/motion.ts
- trend-chart.tsx
- primitives.tsx
- UI layer (app pages + components)
- duplicate-review.tsx
- components.json
- ValidationError
- records/page.tsx
- transaction-checks.test.ts
- duplicates/page.tsx
- STYLE.md
- app-sidebar.tsx
- scripts
- auth-vault.ts
- export-import.ts
- budgets/[id]/page.tsx
- core/routes.e2e.ts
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
- cn
- statement-rules.ts
- statement-rule.tsx
- data.ts
- formatter
- Records
- Validation rule (ValidationError + Validator)
- Domain docs (single-context layout)
- luxon
- STYLE.md
- tsconfig.e2e.json
- style
- record-creator.tsx
- use-appearance.tsx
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
- providers.tsx
- core/editors.e2e.ts
- duplicates.ts
- monthly-budgets.test.ts
- (month)/layout.tsx
- auto-sync.test.ts
- animations/components.e2e.ts
- monthly-budget-usage.tsx
- icon.tsx
- tests_support_fixtures_expect
- Providers

## God Nodes (most connected - your core abstractions)
1. `cn()` - 330 edges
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

## Communities (108 total, 11 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.17
Nodes (31): contribution(), summarize(), avg(), buildCashflowHistory(), buildCategories(), buildComparison(), buildMonthlyBudgets(), buildProjection() (+23 more)

### Community 1 - "Button"
Cohesion: 0.10
Nodes (44): ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, react-day-picker, @tanstack/react-form, BudgetEditorDialog(), AmountField(), Props, DateField() (+36 more)

### Community 2 - "budgets.ts"
Cohesion: 0.15
Nodes (17): AnalyticsRecord, AnalyticsSummary, compareRecords(), BudgetDetail, BudgetFilters, budgetProgress(), budgetSpent(), createBudget() (+9 more)

### Community 3 - "Tests README"
Cohesion: 0.05
Nodes (45): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Committed graph artifacts (graph.json, GRAPH_REPORT.md, manifest.json, .graphify_labels.json), Graph health warnings and refresh failure reporting, graphify-out/graph.json, graphify skill (--update), graphify update . (+37 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.14
Nodes (23): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+15 more)

### Community 5 - "records-sheet.tsx"
Cohesion: 0.14
Nodes (36): react, BudgetRecordsSheet(), byRecordDay, Shown, PendingStatementConfirmationSheet(), RecordOption(), RecordSearchSheet(), WIDEN (+28 more)

### Community 6 - "cn"
Cohesion: 0.09
Nodes (43): radix-ui, AppHeader(), AppearanceSwitch(), ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText(), buttonGroupVariants, FieldSeparator() (+35 more)

### Community 7 - "category-history-chart.tsx"
Cohesion: 0.17
Nodes (18): aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick(), monthTotal(), prepareMonths() (+10 more)

### Community 8 - "@playwright/test"
Cohesion: 0.15
Nodes (14): @playwright/test, cardTitles, Child, october, september, card(), chartTooltip, overview (+6 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (16): dexie, fake-indexeddb, xlsx, DB_NAME, DB_VERSION, MetaRow, SettingsRow, base (+8 more)

### Community 10 - "lib/motion.ts"
Cohesion: 0.09
Nodes (44): framer-motion, @tanstack/react-table, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric() (+36 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.12
Nodes (19): Editor, editors, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), expectVisibleBackdrop(), account, budget (+11 more)

### Community 13 - "accounts/page.tsx"
Cohesion: 0.10
Nodes (32): AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), BudgetState, formatBudgetDateWindow() (+24 more)

### Community 14 - "Validator"
Cohesion: 0.27
Nodes (17): updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), fixDuplicates(), restoreDuplicatePair(), createMonthlyBudget(), setMonthlyBudgetAmount() (+9 more)

### Community 15 - "allocator/page.tsx"
Cohesion: 0.17
Nodes (24): AccountPage(), AllocatorPage(), RecordsPage(), StatementsPage(), StatementDialog(), PageContent(), byDay(), StatementTitle() (+16 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 18 - "text-field.tsx"
Cohesion: 0.25
Nodes (12): @base-ui/react, CategoryField(), ComboboxField(), Props, AUTOPOPULATED_BORDER, PeopleField(), Props, Props (+4 more)

### Community 19 - "record-columns.tsx"
Cohesion: 0.07
Nodes (37): amountTone(), formatRowTime(), PendingBadge(), pendingReason(), RecordAmountCell(), RecordDetails(), RecordMonthlyBudget(), RecordRow (+29 more)

### Community 20 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 21 - "record-editor.tsx"
Cohesion: 0.12
Nodes (39): CandidateResults(), PendingCard(), AllocationMismatch(), allocatedOf(), AllocationList(), PreviewHeader(), PreviewItem(), PreviewSection() (+31 more)

### Community 22 - "sync/page.tsx"
Cohesion: 0.10
Nodes (27): COUNT_ROWS, DataSettingsPage(), LINK_TONES, LinkTone, STATUS_TONES, StatusTone, SyncEndpoint(), WorkspaceRow() (+19 more)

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
Cohesion: 0.09
Nodes (39): AllocationRow, MonthlyBudgetRow, descriptionSimilarity(), descriptionTokens(), SAME_ACTIVITY, allocatedStatements(), asOf(), byDate() (+31 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.19
Nodes (8): bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), scrollWithInput(), settledOverlayAlpha()

### Community 29 - "spending-calendar.tsx"
Cohesion: 0.29
Nodes (9): compact(), heat(), INK, LEVELS, quantile(), rampCap(), SpendingCalendar(), STRENGTH (+1 more)

### Community 30 - "support/motion.ts"
Cohesion: 0.16
Nodes (19): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, pickOption(), attachSamplingFailure(), expectPopupEntrance(), expectReducedRowMovement() (+11 more)

### Community 31 - "trend-chart.tsx"
Cohesion: 0.17
Nodes (17): bar(), BarChart(), BarSeries, PAD, OUTSIDE, ChartFrame(), ChartSize, ReadoutRows() (+9 more)

### Community 32 - "primitives.tsx"
Cohesion: 0.09
Nodes (53): AlertAction(), CardFooter(), ComboboxChip(), ComboboxChips(), ComboboxChipsInput(), ComboboxCollection(), ComboboxEmpty(), ComboboxGroup() (+45 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.15
Nodes (17): app/**/page.tsx, Background Drive sync, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Interactive routes are "use client" (search params via next/navigation), src/logic/* (domain reads and operations), (month) route-group shell (Overview + Monthly Records), Pages take no props (+9 more)

### Community 34 - "duplicate-review.tsx"
Cohesion: 0.22
Nodes (32): AccountDialog(), BudgetCreatorDialog(), DuplicateReviewDialog(), StatementTile(), COLOURS, MonthlyBudgetDialog(), PendingStatementDialog(), dateDifferenceLabel() (+24 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.24
Nodes (22): ImporterPage(), Step(), ensureAccount(), combine(), dbsDescriptionKey(), debitCreditAmount(), descriptionKey(), importDbs() (+14 more)

### Community 37 - "records/page.tsx"
Cohesion: 0.18
Nodes (25): AllocatorPendingPage(), CandidatePage, ScopeSelect(), RecordCreatorHost(), RecordFilters(), learnedSignals(), SettingsPage(), ClearFiltersButton() (+17 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.22
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "duplicates/page.tsx"
Cohesion: 0.19
Nodes (15): CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, Replace, UrlParams (+7 more)

### Community 40 - "STYLE.md"
Cohesion: 0.18
Nodes (16): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+8 more)

### Community 41 - "app-sidebar.tsx"
Cohesion: 0.14
Nodes (31): NotFound(), nextConfig, dexie-react-hooks, lucide-react, next, AppearanceOption, APPEARANCES, AppSidebar() (+23 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "auth-vault.ts"
Cohesion: 0.29
Nodes (14): POST(), POST(), POST(), jose, AUTH_COOKIE_NAME, authCookie(), authCookieConfig(), clientIp() (+6 more)

### Community 44 - "export-import.ts"
Cohesion: 0.14
Nodes (25): FinpointDB, withoutActionModes(), brokenReferences(), clearAllData(), downloadExport(), exportData(), importData(), monthlyBudgetFields() (+17 more)

### Community 45 - "budgets/[id]/page.tsx"
Cohesion: 0.17
Nodes (22): BudgetPage(), attach(), detach(), getCategoryData(), Legend(), outsideKey(), metadata, PrivacyPage() (+14 more)

### Community 46 - "core/routes.e2e.ts"
Cohesion: 0.11
Nodes (10): StatementRule, PREMATURE, routeReady, titles, DBS_VALID, IDS, statementRules(), fits() (+2 more)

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
Nodes (30): handleSubmit(), asPending(), round2(), AccountActivity, NO_ACTIVITY, removeStatementDismissals(), dayDifference(), ensureCanReplace() (+22 more)

### Community 51 - "Commands"
Cohesion: 0.20
Nodes (11): Agent Behavior, Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands (+3 more)

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.18
Nodes (9): app/api/auth/* Route Handlers, bun test, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Domain and importer tests (Dexie with in-memory IndexedDB), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173) (+1 more)

### Community 53 - "auto-sync.ts"
Cohesion: 0.08
Nodes (61): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), downloadBackupFile(), DriveAction (+53 more)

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

### Community 58 - "cn"
Cohesion: 0.15
Nodes (22): class-variance-authority, CategoryFilter(), CategoryFilterItem(), ComboboxClear(), ComboboxInput(), ComboboxTrigger(), Command(), CommandEmpty() (+14 more)

### Community 59 - "statement-rules.ts"
Cohesion: 0.13
Nodes (19): StatementRow, byCreation(), conditionPattern(), deleteStatementRule(), listStatementRules(), matchesStatement(), NAME_ORDER, previewStatementRule() (+11 more)

### Community 60 - "statement-rule.tsx"
Cohesion: 0.16
Nodes (18): Rule, sonner, CategoryDialog(), CategoryFormValues, EMPTY_FORM_VALUES, iconLabel(), isChildCategory(), highlight() (+10 more)

### Community 61 - "data.ts"
Cohesion: 0.09
Nodes (32): AccountRow, AnalyticsMonthRow, BudgetRecordRow, BudgetRow, CategoryRow, DuplicateDismissalRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow (+24 more)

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
Cohesion: 0.23
Nodes (13): luxon, CashflowChart(), CashflowPoint, DailySpendingChart(), MonthlyBudgetLine, SurplusPoint, TotalSpendingChart(), MonthlyBudgetBadge() (+5 more)

### Community 67 - "STYLE.md"
Cohesion: 0.17
Nodes (13): APIs, Arguments, And Props, Code Style, Consistency, Copy, Core, Earning Its Place, Finpoint Style Additions, Grouping And Order (+5 more)

### Community 68 - "tsconfig.e2e.json"
Cohesion: 0.29
Nodes (6): ./tsconfig.json, compilerOptions, incremental, exclude, extends, include

### Community 69 - "style"
Cohesion: 0.33
Nodes (6): style, noNamespace, noNonNullAssertion, useArrayLiterals, useAsConstAssertion, useBlockStatements

### Community 70 - "record-creator.tsx"
Cohesion: 0.13
Nodes (27): RuleSentence(), StatementRulesPage(), RecordCreatorDialog(), applyRecommendation(), ruleSuggestions(), touch(), RecordAnalyticsFields(), RuleSuggestions() (+19 more)

### Community 71 - "use-appearance.tsx"
Cohesion: 0.24
Nodes (14): Appearance, applyAppearance(), getStoredAppearance(), handleSystemThemeChange(), initializeAppearance(), isDarkMode(), listeners, mediaQuery() (+6 more)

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
Cohesion: 0.11
Nodes (32): db, flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam(), getMonthlyRecords() (+24 more)

### Community 96 - "providers.tsx"
Cohesion: 0.10
Nodes (27): Boot(), DEFAULT_CATEGORIES, DEFAULT_MONTHLY_BUDGETS, EXPORT_VERSION, FinpointExport, tableCounts(), SEED_HASH_KEY, seedIfEmpty() (+19 more)

### Community 97 - "core/editors.e2e.ts"
Cohesion: 0.12
Nodes (3): editors, longName, select()

### Community 98 - "duplicates.ts"
Cohesion: 0.22
Nodes (15): descriptionAnchors(), dismissedDuplicatePairs(), DuplicateGroup, duplicateGroups(), duplicateReview(), DuplicateStatement, duplicateStatementIds(), eligible() (+7 more)

### Community 99 - "monthly-budgets.test.ts"
Cohesion: 0.31
Nodes (7): digestSnapshot(), hashLegacySnapshot(), hashSnapshot(), Snapshot, input, legacyPaceKey, today

### Community 100 - "(month)/layout.tsx"
Cohesion: 0.13
Nodes (19): MonthLayout(), react-dom, MonthHeaderSlot, MonthHeaderSlotProvider, MonthHeaderSlots, ButtonVariant, Month, MonthCal() (+11 more)

### Community 101 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 102 - "animations/components.e2e.ts"
Cohesion: 0.32
Nodes (3): desktopOnly, APP_URL, HARNESS_URL

### Community 104 - "monthly-budget-usage.tsx"
Cohesion: 0.60
Nodes (4): arc(), centerCurrency(), MonthlyBudgetUsage(), MonthlyBudgetUsageItem

### Community 105 - "icon.tsx"
Cohesion: 0.23
Nodes (11): deleteButton(), DynamicUiIcon(), ICON_NAMES, iconNameSet, loadedIcons, loadIcon(), loadingIcons, normalize() (+3 more)

### Community 107 - "Providers"
Cohesion: 0.16
Nodes (11): metadata, RootLayout(), viewport, Providers(), SidebarProvider(), Toaster(), TooltipProvider(), App() (+3 more)

## Knowledge Gaps
- **84 isolated node(s):** `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)`, `Graph health warnings and refresh failure reporting`, `gitmoji.dev` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 690 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `Button`, `(month)/page.tsx`, `records-sheet.tsx`, `category-history-chart.tsx`, `lib/motion.ts`, `accounts/page.tsx`, `allocator/page.tsx`, `text-field.tsx`, `record-columns.tsx`, `record-editor.tsx`, `sync/page.tsx`, `spending-calendar.tsx`, `trend-chart.tsx`, `primitives.tsx`, `duplicate-review.tsx`, `ValidationError`, `records/page.tsx`, `duplicates/page.tsx`, `app-sidebar.tsx`, `budgets/[id]/page.tsx`, `pagination.tsx`, `cn`, `statement-rule.tsx`, `luxon`, `record-creator.tsx`, `alert-dialog.tsx`, `(month)/layout.tsx`, `monthly-budget-usage.tsx`, `icon.tsx`, `Providers`?**
  _High betweenness centrality (0.093) - this node is a cross-community bridge._
- **What connects `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Button` be split into smaller, more focused modules?**
  _Cohesion score 0.10338983050847457 - nodes in this community are weakly interconnected._
- **Why does `react` connect `records-sheet.tsx` to `Button`, `(month)/page.tsx`, `cn`, `category-history-chart.tsx`, `lib/motion.ts`, `accounts/page.tsx`, `allocator/page.tsx`, `text-field.tsx`, `record-columns.tsx`, `record-editor.tsx`, `sync/page.tsx`, `package.json`, `spending-calendar.tsx`, `trend-chart.tsx`, `primitives.tsx`, `duplicate-review.tsx`, `records/page.tsx`, `duplicates/page.tsx`, `app-sidebar.tsx`, `budgets/[id]/page.tsx`, `pagination.tsx`, `cn`, `statement-rule.tsx`, `record-creator.tsx`, `use-appearance.tsx`, `alert-dialog.tsx`, `providers.tsx`, `(month)/layout.tsx`, `monthly-budget-usage.tsx`, `icon.tsx`, `Providers`?**
  _High betweenness centrality (0.092) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.05446853516657853 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `UI layer (app pages + components)` to `providers.tsx`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Should `(month)/page.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.14 - nodes in this community are weakly interconnected._