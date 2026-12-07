# Graph Report - ai-record-statement-pre-5f138a96d9227cc6  (2026-12-07)

## Corpus Check
- 293 files · ~251,265 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 5, .example 1, .lock 1)

## Summary
- 2227 nodes · 8672 edges · 105 communities (95 shown, 10 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 139 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `74971e7d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- dashboard.ts
- pending-statement.tsx
- auto-sync.ts
- Tests README
- (month)/page.tsx
- amount-filter.tsx
- cn
- utils.ts
- @playwright/test
- db.ts
- lib/motion.ts
- compilerOptions
- core/editors.e2e.ts
- snapshot-hash.ts
- Validator
- category-history-chart.tsx
- dependencies
- collectTests
- export-import.ts
- statement-rules/page.tsx
- vite.config.ts
- app-sidebar.tsx
- duplicates/page.tsx
- suspicious
- package.json
- ledger.e2e.ts
- correctness
- suggestions.ts
- core/components.e2e.ts
- suggestions.test.ts
- support/motion.ts
- displays.tsx
- record-editor.tsx
- UI layer (app pages + components)
- google-drive.ts
- components.json
- ValidationError
- accounts/page.tsx
- transaction-checks.test.ts
- budgets/[id]/page.tsx
- STYLE.md
- sync/page.tsx
- scripts
- Button
- TextField
- budgets.ts
- test-data.ts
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
- category-filter.tsx
- statement-rule.tsx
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
- cn
- record-creator.tsx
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
- react
- auto-sync.test.ts
- monthly.ts
- combobox.tsx
- round2
- drive-auth-redirect.test.ts
- AmountField
- record-places.test.ts

## God Nodes (most connected - your core abstractions)
1. `cn()` - 332 edges
2. `PrimitivesSection()` - 181 edges
3. `Button()` - 122 edges
4. `react` - 99 edges
5. `formatCurrency()` - 82 edges
6. `UiIcon()` - 62 edges
7. `RecordCreatorDialog()` - 59 edges
8. `AllocatorPendingPage()` - 49 edges
9. `round2()` - 49 edges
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
- 3-file cycle: `src/data/db.ts -> src/data/snapshot-hash.ts -> src/data/settings.ts -> src/data/db.ts`

## Hyperedges (group relationships)
- **Change-scoped required checks that always report** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Group matrix to gate and merged HTML report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_blob_report_merge, github_workflows_ci_core, github_workflows_ci_animations [EXTRACTED 0.95]
- **Test file to CI group membership enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, tests_readme_areas, github_workflows_ci_ci [EXTRACTED 0.95]
- **CI browser test pipeline: setup, grouped runs, gated report merge** — github_actions_setup_action_setup, github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, _github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Change-scoped job skipping with required checks still reporting** — github_workflows_ci_changes, github_workflows_ci_checks, github_workflows_ci_domain, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_required_checks [EXTRACTED 1.00]
- **Test group to gate to merged report flow** — github_workflows_ci_core_group, github_workflows_ci_animations_group, github_workflows_ci_core, github_workflows_ci_animations, github_workflows_ci_blob_report_merge [EXTRACTED 1.00]
- **Every browser test file joins exactly one CI group, enforced by the ledger** — tests_readme_behaviour_ledger, tests_readme_ci_groups, github_workflows_ci_core_group, github_workflows_ci_animations_group, agents_verification_rules [INFERRED 0.95]

## Communities (105 total, 10 thin omitted)

### Community 0 - "dashboard.ts"
Cohesion: 0.12
Nodes (36): AnalyticsMonthRow, CategoryRow, MonthlyBudgetAmountRow, MonthlyBudgetDefaultRow, AnalyticsRecord, summarize(), avg(), buildCashflowHistory() (+28 more)

### Community 1 - "pending-statement.tsx"
Cohesion: 0.16
Nodes (43): sonner, AccountDialog(), BudgetCreatorDialog(), BudgetEditorDialog(), DuplicateReviewDialog(), StatementTile(), COLOURS, MonthlyBudgetDialog() (+35 more)

### Community 2 - "auto-sync.ts"
Cohesion: 0.12
Nodes (31): useSyncStatus(), armPushTimer(), cycle(), emit(), eventListeners, exclusive(), finishCycle(), flushOnHide() (+23 more)

### Community 3 - "Tests README"
Cohesion: 0.07
Nodes (39): Build harness step (vite build tests/harness), Playwright browser cache keyed on bun.lock, blob report merge, Commit Guide, Per-feature Evidence details block, Upload evidence to GitHub user-attachments, gitmoji.dev, Never commit PR evidence assets (+31 more)

### Community 4 - "(month)/page.tsx"
Cohesion: 0.09
Nodes (38): Comparison, comparisonRateText(), comparisonText(), ComparisonValue, DashboardData, DashboardMonthlyBudget, DashboardPage(), DashboardView (+30 more)

### Community 5 - "amount-filter.tsx"
Cohesion: 0.15
Nodes (29): BudgetRecordsSheet(), byRecordDay, Shown, RecordSearchSheet(), StatementOption(), StatementSearchSheet(), AmountFilter(), AmountRange (+21 more)

### Community 6 - "cn"
Cohesion: 0.10
Nodes (50): AppearanceSwitch(), DropdownMenu(), DropdownMenuCheckboxItem(), DropdownMenuContent(), DropdownMenuGroup(), DropdownMenuItem(), DropdownMenuLabel(), DropdownMenuPortal() (+42 more)

### Community 7 - "utils.ts"
Cohesion: 0.11
Nodes (29): luxon, bar(), BarChart(), BarSeries, PAD, BudgetProgressChart(), OUTSIDE, CashflowChart() (+21 more)

### Community 8 - "@playwright/test"
Cohesion: 0.13
Nodes (9): @playwright/test, cardTitles, expectBackAboveHeadingFromKeyboardNavigation(), keyboardBack(), card(), chartTooltip, overview, overviewCharts (+1 more)

### Community 9 - "db.ts"
Cohesion: 0.06
Nodes (20): dexie, fake-indexeddb, xlsx, BudgetRecordRow, BudgetRow, DB_NAME, DB_VERSION, DuplicateDismissalRow (+12 more)

### Community 10 - "lib/motion.ts"
Cohesion: 0.16
Nodes (29): @tanstack/react-table, DataTable(), PaginatedDataTable(), clickRow(), leave(), GroupHeaderRow(), groupStarts(), GroupTotal() (+21 more)

### Community 11 - "compilerOptions"
Cohesion: 0.06
Nodes (33): compilerOptions, allowJs, allowSyntheticDefaultImports, allowUnusedLabels, esModuleInterop, forceConsistentCasingInFileNames, incremental, isolatedModules (+25 more)

### Community 12 - "core/editors.e2e.ts"
Cohesion: 0.08
Nodes (21): Editor, editors, editors, longName, expectHeldRead(), expectRetainedRows(), expectSilentSheet(), getScenario() (+13 more)

### Community 13 - "snapshot-hash.ts"
Cohesion: 0.18
Nodes (14): DEFAULT_SETTINGS, FinpointSettings, readSettings(), replaceSettings(), digestSnapshot(), hashLegacySnapshot(), hashSnapshot(), Snapshot (+6 more)

### Community 14 - "Validator"
Cohesion: 0.26
Nodes (17): updateAccount(), validateBudget(), cleanInput(), dismissDuplicatePair(), pairIds(), restoreDuplicatePair(), createMonthlyBudget(), setMonthlyBudgetAmount() (+9 more)

### Community 15 - "category-history-chart.tsx"
Cohesion: 0.10
Nodes (30): nextConfig, next, aggregateSeries(), CategoryHistoryChart(), ChartMonth, ChartSeries, MonthBreakdown(), MonthTick() (+22 more)

### Community 16 - "dependencies"
Cohesion: 0.07
Nodes (30): dependencies, @base-ui/react, class-variance-authority, clsx, cmdk, dexie, dexie-react-hooks, @fontsource-variable/inter (+22 more)

### Community 17 - "collectTests"
Cohesion: 0.28
Nodes (16): collectTests(), conditionBranch(), detailsTags(), disabled(), mentionsMotion(), record(), splitTestCallee(), tagValues() (+8 more)

### Community 18 - "export-import.ts"
Cohesion: 0.14
Nodes (24): StatementRow, withoutActionModes(), brokenReferences(), clearAllData(), downloadExport(), exportData(), importData(), monthlyBudgetFields() (+16 more)

### Community 19 - "statement-rules/page.tsx"
Cohesion: 0.11
Nodes (30): Rule, RuleSentence(), StatementRulesPage(), applyRecommendation(), ruleSuggestions(), touch(), RuleSuggestions(), ruleValueLabel() (+22 more)

### Community 20 - "vite.config.ts"
Cohesion: 0.29
Nodes (4): vite, @vitejs/plugin-react, harnessDir, repoRoot

### Community 21 - "app-sidebar.tsx"
Cohesion: 0.07
Nodes (57): POST(), POST(), POST(), NotFound(), jose, AppearanceOption, APPEARANCES, AppSidebar() (+49 more)

### Community 22 - "duplicates/page.tsx"
Cohesion: 0.05
Nodes (107): AccountPage(), CARD_MOTION, DuplicateGroupCard(), FixDuplicatesPage(), GroupHeader(), highlightDifferences(), VIEWS, AllocatorPage() (+99 more)

### Community 23 - "suspicious"
Cohesion: 0.07
Nodes (28): suspicious, noAssignInExpressions, noAsyncPromiseExecutor, noCatchAssign, noClassAssign, noCompareNegZero, noControlCharactersInRegex, noDebugger (+20 more)

### Community 24 - "package.json"
Cohesion: 0.07
Nodes (29): private, $schema, type, babel-plugin-react-compiler, @biomejs/biome, clsx, cmdk, @fontsource-variable/inter (+21 more)

### Community 25 - "ledger.e2e.ts"
Cohesion: 0.10
Nodes (25): behaviourCoverage, componentInventory, facetNotApplicable, InventoryEntry, modalAnimationCoverage, notApplicable, openFacets, RouteEntry (+17 more)

### Community 26 - "correctness"
Cohesion: 0.08
Nodes (26): noConstantCondition, noConstAssign, noEmptyCharacterClassInRegex, noEmptyPattern, noGlobalObjectCalls, noInvalidBuiltinInstantiation, noInvalidConstructorSuper, noNonoctalDecimalEscape (+18 more)

### Community 27 - "suggestions.ts"
Cohesion: 0.09
Nodes (35): MonthlyBudgetRow, descriptionTokens(), allocatedStatements(), asOf(), byDate(), CHIP_LIMIT, CHOICES, Clue (+27 more)

### Community 28 - "core/components.e2e.ts"
Cohesion: 0.13
Nodes (12): desktopOnly, bounds(), contained(), expectWheelScrollsPageWhileOpen(), containedFooter(), expectDropdownPreservesScroll(), expectPointerCursor(), expectVisibleBackdrop() (+4 more)

### Community 29 - "suggestions.test.ts"
Cohesion: 0.53
Nodes (4): decided(), live(), record(), statement()

### Community 30 - "support/motion.ts"
Cohesion: 0.15
Nodes (20): denseCardConsumers, denseRowConsumers, expectConsumerEntrance(), populatedConsumers, attachSamplingFailure(), expectModalEntrance(), expectModalExit(), expectPopupEntrance() (+12 more)

### Community 31 - "displays.tsx"
Cohesion: 0.19
Nodes (15): framer-motion, AllocateBar(), Sparkline(), DetailSummary(), DetailSummaryItem(), Delta, Metric(), RecordAmount() (+7 more)

### Community 32 - "record-editor.tsx"
Cohesion: 0.14
Nodes (34): AllocationMismatch(), allocatedOf(), AllocationEditCard(), AllocationList(), BankMark(), PreviewHeader(), PreviewItem(), PreviewRoute() (+26 more)

### Community 33 - "UI layer (app pages + components)"
Cohesion: 0.22
Nodes (11): app/**/page.tsx, Interactive routes are "use client" (search params via next/navigation), (month) route-group shell (Overview + Monthly Records), Pages take no props, Project Shape, React Compiler (enabled), Root Suspense (keeps routes static), src/routes.ts (centralized route paths) (+3 more)

### Community 34 - "google-drive.ts"
Cohesion: 0.11
Nodes (39): AuthNeededError, AuthRedirectError, cacheToken(), CodeResponse, completeDriveRedirect(), disconnectDrive(), downloadBackupFile(), DriveAction (+31 more)

### Community 35 - "components.json"
Cohesion: 0.09
Nodes (21): aliases, components, hooks, lib, ui, utils, iconLibrary, menuAccent (+13 more)

### Community 36 - "ValidationError"
Cohesion: 0.26
Nodes (20): ensureAccount(), combine(), dbsDescriptionKey(), debitCreditAmount(), descriptionKey(), importDbs(), importFiles(), importOcbc() (+12 more)

### Community 37 - "accounts/page.tsx"
Cohesion: 0.11
Nodes (26): AccountCard(), AccountRow, AccountsPage(), BUDGET_STATES, BudgetCard(), BudgetsPage(), formatBudgetDateWindow(), MonthLayout() (+18 more)

### Community 38 - "transaction-checks.test.ts"
Cohesion: 0.20
Nodes (3): HELD, raceGap(), reset()

### Community 39 - "budgets/[id]/page.tsx"
Cohesion: 0.12
Nodes (29): CategoriesPage(), CategoryDialogState, CategoryGroup(), CategoryRow(), DefaultMonthlyBudget(), SECTIONS, dexie-react-hooks, Icon() (+21 more)

### Community 40 - "STYLE.md"
Cohesion: 0.09
Nodes (29): CONTEXT.md (domain vocabulary), Account, Allocation, Budget, Category, Duplicate Statement, Finpoint Domain Glossary, Monthly Budget (+21 more)

### Community 41 - "sync/page.tsx"
Cohesion: 0.12
Nodes (34): BudgetPage(), detach(), Legend(), outsideKey(), ACCEPT, BANKS_REQUIRING_ADDITIONAL_INFO, ImporterPage(), Step() (+26 more)

### Community 42 - "scripts"
Cohesion: 0.22
Nodes (9): scripts, build, dev, lint, lint:check, start, test:e2e, types:check (+1 more)

### Community 43 - "Button"
Cohesion: 0.16
Nodes (27): BudgetState, react-day-picker, deleteButton(), DateField(), Props, DateRange(), DateRangeValue, formatRange() (+19 more)

### Community 44 - "TextField"
Cohesion: 0.19
Nodes (19): @base-ui/react, Props, ComboboxField(), Props, AUTOPOPULATED_BORDER, FieldErrorItem, FormField(), FormFieldProps (+11 more)

### Community 45 - "budgets.ts"
Cohesion: 0.17
Nodes (15): attach(), getCategoryData(), AnalyticsSummary, compareRecords(), contribution(), attachBudgetRecord(), BudgetDetail, BudgetFilters (+7 more)

### Community 46 - "test-data.ts"
Cohesion: 0.12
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

### Community 50 - "statements.ts"
Cohesion: 0.10
Nodes (36): handleSubmit(), asPending(), allocationOutcome(), descriptionAnchors(), DuplicateGroup, DuplicateStatement, eligible(), fixDuplicates() (+28 more)

### Community 51 - "Commands"
Cohesion: 0.38
Nodes (7): Biome (biome check --write), bun install, bun lint (write-mode), bun lint:check, bun run build, bun types:check, Commands

### Community 52 - "Next.js agent rules block ("This is NOT the Next.js you know")"
Cohesion: 0.25
Nodes (6): app/api/auth/* Route Handlers, node_modules/next/dist/server/lib/generate-agent-files.js, Google OAuth broker (exchange/token/logout), Next.js App Router app (mostly client-side), node_modules/next/dist/docs/, npm run dev (port 5173)

### Community 53 - "core/routes.e2e.ts"
Cohesion: 0.12
Nodes (22): Child, october, september, PREMATURE, routeReady, titles, installDateOnly(), revisions (+14 more)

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
Cohesion: 0.33
Nodes (11): CategoryFilter(), CategoryFilterItem(), Command(), CommandEmpty(), CommandGroup(), CommandInput(), CommandItem(), CommandList() (+3 more)

### Community 59 - "statement-rule.tsx"
Cohesion: 0.19
Nodes (19): CategoryDialog(), CategoryFormValues, EMPTY_FORM_VALUES, iconLabel(), isChildCategory(), highlight(), Rule, StatementRuleDialog() (+11 more)

### Community 60 - "src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)"
Cohesion: 0.31
Nodes (8): Background Drive sync, bun test, src/data/* (persistence, migrations, seeding, backup serialization, Drive storage), IndexedDB (Dexie), Domain and importer tests (Dexie with in-memory IndexedDB), src/logic/* (domain reads and operations), Verification, Workspace backup/reset operations

### Community 61 - "data.ts"
Cohesion: 0.11
Nodes (18): DBS_VALID, money(), previewAllocation(), buildDense(), buildEmpty(), buildPopulated(), cycle(), DEFAULT_SETTINGS (+10 more)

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

### Community 70 - "cn"
Cohesion: 0.08
Nodes (41): class-variance-authority, radix-ui, Alert(), AlertAction(), alertVariants, ButtonGroup(), ButtonGroupSeparator(), ButtonGroupText() (+33 more)

### Community 71 - "record-creator.tsx"
Cohesion: 0.20
Nodes (12): @tanstack/react-form, RecordCreatorDialog(), COLLAPSE_MOTION, FIELD_NOTE_COLLAPSE_MOTION, inferRecordDatetime(), createMatchingRecords(), createModel(), loadTables() (+4 more)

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
Cohesion: 0.14
Nodes (22): db, RecordRow, duplicateStatementIds(), expandCategoryIds(), pendingStatementIds(), resolveRecordChoices(), analyticsValues(), budgetCovers() (+14 more)

### Community 96 - "react"
Cohesion: 0.08
Nodes (29): metadata, RootLayout(), viewport, Boot(), Providers(), lucide-react, react, AppHeader() (+21 more)

### Community 97 - "auto-sync.test.ts"
Cohesion: 0.18
Nodes (7): drive, listeners, nav, realDrive, realSync, timers, win

### Community 98 - "monthly.ts"
Cohesion: 0.29
Nodes (11): flagParam(), listParam(), looseFlagParam(), numberParam(), ParamSource, textParam(), MonthlyFilters, parseMonthlyFilters() (+3 more)

### Community 99 - "combobox.tsx"
Cohesion: 0.14
Nodes (19): ComboboxChip(), ComboboxChips(), ComboboxChipsInput(), ComboboxClear(), ComboboxCollection(), ComboboxEmpty(), ComboboxGroup(), ComboboxInput() (+11 more)

### Community 100 - "round2"
Cohesion: 0.31
Nodes (9): AccountRow, AllocationRow, round2(), AccountActivity, NO_ACTIVITY, AllocationTally, tallyAllocations(), hasAllocable() (+1 more)

### Community 101 - "drive-auth-redirect.test.ts"
Cohesion: 0.22
Nodes (7): takeDriveRedirectCallback(), wasVaultProven(), FakeWindow, realEnv, realNavigatorDescriptor, realWindowDescriptor, storage

### Community 102 - "AmountField"
Cohesion: 0.60
Nodes (5): AmountField(), commitText(), stepValue(), toggleSign(), format()

### Community 103 - "record-places.test.ts"
Cohesion: 0.60
Nodes (3): decided(), record(), statement()

## Knowledge Gaps
- **84 isolated node(s):** `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)`, `gitmoji.dev`, `Test areas (one file per area)` (+79 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 691 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `pending-statement.tsx`, `(month)/page.tsx`, `amount-filter.tsx`, `cn`, `utils.ts`, `lib/motion.ts`, `category-history-chart.tsx`, `statement-rules/page.tsx`, `duplicates/page.tsx`, `displays.tsx`, `record-editor.tsx`, `accounts/page.tsx`, `budgets/[id]/page.tsx`, `sync/page.tsx`, `Button`, `TextField`, `pagination.tsx`, `category-filter.tsx`, `statement-rule.tsx`, `record-creator.tsx`, `alert-dialog.tsx`, `react`, `combobox.tsx`, `AmountField`?**
  _High betweenness centrality (0.108) - this node is a cross-community bridge._
- **What connects `Build app step`, `Build harness step (tests/harness/vite.config.ts)`, `Playwright browser cache (keyed on bun.lock)` to the rest of the system?**
  _84 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `dashboard.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12462462462462462 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `pending-statement.tsx`, `auto-sync.ts`, `(month)/page.tsx`, `amount-filter.tsx`, `cn`, `utils.ts`, `lib/motion.ts`, `category-history-chart.tsx`, `statement-rules/page.tsx`, `app-sidebar.tsx`, `duplicates/page.tsx`, `package.json`, `displays.tsx`, `record-editor.tsx`, `accounts/page.tsx`, `budgets/[id]/page.tsx`, `sync/page.tsx`, `Button`, `TextField`, `pagination.tsx`, `category-filter.tsx`, `statement-rule.tsx`, `cn`, `record-creator.tsx`, `alert-dialog.tsx`, `records.ts`, `combobox.tsx`?**
  _High betweenness centrality (0.067) - this node is a cross-community bridge._
- **Should `auto-sync.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12310606060606061 - nodes in this community are weakly interconnected._
- **Why does `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` connect `src/data/* (persistence, migrations, seeding, backup serialization, Drive storage)` to `react`, `UI layer (app pages + components)`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Should `Tests README` be split into smaller, more focused modules?**
  _Cohesion score 0.06531204644412192 - nodes in this community are weakly interconnected._