# Product decisions

The product decisions the operator has made for Finpoint, as they stand now. Each line says what the app must do, whether the code does it, and what stops it being undone without anyone noticing.

- **Status**: *holds* (the code does this), *broken, to restore* (the code drifted without the operator agreeing), *retired* (a later decision replaced it), *to be confirmed by its guard* (the source looks right, but only running the app settles it).
- **Guard**: *browser test*, *domain test* (a `bun test` through `src/logic`), *lint rule*, or *review* (a reviewer checks it by eye).
- A decision changes only when the operator says so. Change the line here in the same commit as the code and its guard.
- The ids (D-001...) are stable. A decision guarded by a *browser test* or a *domain test* has exactly one test, in `tests/features`, `tests/motion` or `tests/logic`, whose title ends with its id in parentheses: `Records list: columns read Amount, Time, Description (D-042)`.
- A decision that is *broken, to restore* keeps its one guard, written as the decision states, but marked `test.fixme` (`test.todo` in `bun test`). The commit that restores the code removes the mark and changes the status here.
- `bun run guards` fails when such a decision has no guard test, when a test names an id this file lacks, when two tests name one id, or when a guard runs or is held back against its status. Each running guard was proven red with `bun run prove-red` when it was written (`tests/README.md`).

## Lists and filters

- **D-001** Clicking anywhere on a list row (Record, Statement, Budget, Account) opens it; there is no arrow or title-only navigation. *holds; browser test.*
- **D-002** Rows in the Records sheet show hover feedback, like every other clickable row. *holds; browser test.*
- **D-003** Every list offers 25, 50 and 100 rows per page; the default is one Settings value (25 until changed) shared by every paginated table, and it accepts a custom number. *holds; domain test.*
- **D-004** Every filter button has the same width (9.5rem from sm up) on every page; long values such as a date range truncate inside it; an active filter has a light primary (white in dark mode) border. *holds; browser test.*
- **D-005** Clear filters is a quiet ghost button sized to its content, never red. *holds; lint rule.*
- **D-006** Filter values are centred inside their controls. *retired; review.*
- **D-007** Filter values sit left-aligned inside their controls. *holds; review.*
- **D-008** Start and end date filters sit side by side on phones. *retired; review.*
- **D-009** Bank account and card numbers are masked wherever a Statement description shows (lists, allocation cards, Duplicates, search). *holds; domain test.*
- **D-010** While local data loads, pages render nothing: no skeletons, spinners, empty-state, "no matches" or not-found copy; the reveal plays once data arrives. *holds in code review, to be confirmed by its guard; browser test.*

## Navigation and shell

- **D-011** The sidebar stays; Categories, Statement Rules and Data keep their own sidebar routes; there is no top-bar navigation and no Settings tabs. *holds; browser test.*
- **D-012** Replace the sidebar with top-bar buttons and move Categories, Statement Rules and Data into Settings. *retired; review.*
- **D-013** The sidebar has no hover rail that looks like a resize handle. *holds; lint rule.*
- **D-014** Phones keep the standard sidebar sheet: no tab bar, edge-swipe drawer or folded filter sheet. *holds; review.*
- **D-015** Records and Statements have no pages of their own: they open in a read-only preview over their list that edits in place, and old /records/:id and /statements/:id links open that preview. *holds; browser test.*
- **D-016** Every Dashboard drill opens the Records sheet over the Dashboard from the URL (records=1 plus filters); Monthly Records is not a page and /records/monthly redirects there. *holds; browser test.*
- **D-017** The Records sheet is a bottom sheet on phones and a side sheet on wider screens, both with a backdrop blur; there is no fullscreen variant. *holds in code review, to be confirmed by its guard; browser test.*
- **D-018** Previews stack without a depth limit; each level darkens the backdrop again, and clicking a backdrop closes only the top preview. *holds in code review, to be confirmed by its guard; browser test.*

## Dashboard

- **D-019** The Dashboard summary tiles and the investment in/out cards open the Records behind them; there is no View records button. *holds; browser test.*
- **D-020** Dashboard summary cards keep their sparklines. *holds; browser test.*
- **D-021** The spending pace section keeps its metric tiles. *holds; browser test.*
- **D-022** The Dashboard has no Spending by weekday chart. *holds; browser test.*
- **D-023** Monthly Budget rows show their colour dot and hover colour; hovering never changes the selection; only a click selects. *holds in code review, to be confirmed by its guard; browser test.*
- **D-024** The combined scope is called All budgets: it leads the Dashboard scope picker and the Records Monthly Budget filter, and Unbudgeted ends that filter. *holds; browser test.*
- **D-025** The Dashboard calls Records incomplete, never pending: review links, the Records sheet title and the Workflows allocate sheet included. *broken, to restore; lint rule.*
- **D-026** An empty Dashboard offers demo data. *holds; browser test.*
- **D-027** The Dashboard header dropdowns (scope and month) sit close together. *holds in code review, to be confirmed by its guard; review.*
- **D-028** The Monthly budgets donut grows to fill its card until the budget list touches the bottom. *holds; browser test.*
- **D-029** Dashboard card spacing is even, with no oversized gap between neighbouring sections. *holds in code review, to be confirmed by its guard; review.*
- **D-030** Dashboard and Budget cards have no header divider; every card shares one header treatment. *holds; review.*
- **D-031** Categories this month, Biggest changes and Budget Spending by category share one row and hover style but show visibly distinct data. *holds in code review, to be confirmed by its guard; review.*
- **D-032** The allocation modal animates smoothly even with many unallocated Records. *holds in code review, to be confirmed by its guard; review.*

## Charts

- **D-033** The spending forecast rises to include scheduled future payments, and the chart names them in a Scheduled legend. *holds; browser test.*
- **D-034** The spending forecast's combined budget line stays named Total. *holds; browser test.*
- **D-035** Clicking a Spending calendar day opens the Records sheet at once; the day is not left highlighted and there is no View Records button. *holds in code review, to be confirmed by its guard; browser test.*
- **D-036** The Spending forecast chart works by tap on touch devices; nothing depends on hover. *holds in code review, to be confirmed by its guard; browser test.*
- **D-037** Month-driven chart selection changes only when a month is clicked, never on hover. *holds in code review, to be confirmed by its guard; browser test.*
- **D-038** Budget charts show spending before and after the Budget window as Before and After points, and clicking a chart opens the Records sheet like the Dashboard. *holds; browser test.*
- **D-039** Chart card descriptions are one short line about what the card shows, with no totals and no interaction instructions. *holds; lint rule.*

## Record lists and status

- **D-040** Money amounts in lists are red for money out and green for money in. *holds; browser test.*
- **D-041** Every Record list shows the Record's Monthly Budget on its second line, never the Category name. *holds; browser test.*
- **D-042** Record and Statement list columns read Amount, then Time, then Description, sized so Description takes the rest. *broken, to restore; browser test.*
- **D-043** Status badges sit right after the title on desktop; on phones they start the second line. *holds; browser test.*
- **D-044** Detail tables sort by date, newest first; Statements can be filtered by Account. *holds in code review, to be confirmed by its guard; domain test.*
- **D-045** Editing a Record refreshes the list it was opened from right away. *holds; browser test.*
- **D-046** Record status: Mismatch when allocations do not tally (none, partial or over share it), Pending when an allocated Statement is still a Pending Statement; both stack. The status filter says Complete or Incomplete. Statements read Pending or Confirmed. *holds; domain test.*
- **D-047** A Record of $0.00 whose allocations total $0.00 is complete; a Record with no allocations is incomplete. *holds; domain test.*
- **D-048** The Records list create button says Create Record. *holds; browser test.*
- **D-049** Record files exist only for users who keep their data on Finpoint servers; there is no browser or Drive storage for them. *holds; review.*

## Record and Statement previews

- **D-050** Record and Statement previews are one column: information, then Analytics, then allocations; allocations are never split left and right. *holds in code review, to be confirmed by its guard; browser test.*
- **D-051** Preview headers do not repeat date & time, Category, Account or Description; those live in the details. *holds in code review, to be confirmed by its guard; browser test.*
- **D-052** Each preview fact label carries a small icon, with no box behind the icon. *holds; browser test.*
- **D-053** Allocation lists in previews are lightly tinted so they read as clickable. *holds; browser test.*
- **D-054** Record allocation rows inside a Statement look like Records list rows, and Statement allocation rows look like Statement rows; their badges wrap under a long title and show a still-pending Statement allocation. *holds in code review, to be confirmed by its guard; review.*
- **D-055** In the preview, Location is plain non-clickable text showing the full Location, flush with Description; an empty Location shows -. *holds; browser test.*
- **D-056** Analytics is a divider section, not a card, in previews and editors, with Treatment and Monthly Budget side by side and Set by X on its own line under the value. *holds in code review, to be confirmed by its guard; review.*
- **D-057** The date fact is labelled Date & time. *holds; browser test.*

## Record editor

- **D-058** When a Record's amount does not match its Allocations, the Amount field gets an amber border and one quiet line under it (Mismatch · Allocated $X · Use total); never an alert box and never an always-on Allocated line. *holds; browser test.*
- **D-059** Autofilled fields show a green border and a screen-reader note naming the rule. *holds; browser test.*
- **D-060** Date and time are separate fields, each with its own autofill border; filling the date never makes the time look filled, and a date-only Statement leaves time unmarked. *holds; browser test.*
- **D-061** Each form field and its suggestions share one wrapper with a small gap; spacing never uses negative margins. *holds; lint rule.*
- **D-062** Every Record editor field has a placeholder, and placeholder colours match across fields. *broken, to restore; browser test.*
- **D-063** The editor has no separate Analytics button, no red partial-allocation bar, and no animated Allocated or fully allocated line. *holds in code review, to be confirmed by its guard; browser test.*
- **D-064** Changing allocated Statement amounts never rewrites a Record's amount automatically. *holds in code review, to be confirmed by its guard; domain test.*
- **D-065** Pressing Enter in the Record editor never removes an allocated Statement. *holds in code review, to be confirmed by its guard; browser test.*
- **D-066** Amount fields step by 0.01. *holds; browser test.*
- **D-067** Deleting a Record needs a second click. *holds; browser test.*

## Locations

- **D-068** A labelled two-option toggle (One place | From → to) left of the Location input splits it into From and To; the Statement rule editor uses the same compact toggle, level with its label. *broken, to restore; browser test.*
- **D-069** Locations are a typed tree (Place, Area, City, Country) with parents; the same name can sit under several parents; parts are classified with the bundled city list; there is no Region input and never four Location boxes. *holds; domain test.*
- **D-070** Locations display shortened: default country and city are hidden, list rows show the first two or the last two parts (never the middle two), and the preview shows the full Location. *holds in code review, to be confirmed by its guard; domain test.*
- **D-071** Location suggestions only recommend one Location or a from-to pair. *holds in code review, to be confirmed by its guard; domain test.*
- **D-072** The Location filter is one consistent tree; searching keeps the hierarchy and shows the sub-locations of a match. *holds in code review, to be confirmed by its guard; browser test.*
- **D-073** Focusing a Location box puts the caret at the end, opens a long popover with one thin row per level plus the suggestions, and lists the box's own known Location first. *holds in code review, to be confirmed by its guard; browser test.*
- **D-074** The Location input has no description text; its placeholder is enough. *holds in code review, to be confirmed by its guard; browser test.*
- **D-075** When an old Location's structure cannot be determined, the upgrade stores it whole as the Place. *holds in code review, to be confirmed by its guard; domain test.*
- **D-076** Settings holds only a default country, then a default city, for Locations; there is no Locations list or editor. *holds; browser test.*

## Suggestions and People

- **D-077** Title, People and Location suggestions list only what the typed text matches, and nothing while the field is empty. *holds; browser test.*
- **D-078** Title and Location suggestion lists look like the People one (flat, no groups); a new value reads Use "…" for Title and Location and Add "…" for People. *holds; browser test.*
- **D-079** A Record names several People as chips, suggested from past People ordered by how often they appear; an old single People string migrates unchanged into the first item. *holds in code review, to be confirmed by its guard; browser test.*

## Workflows, Duplicates and Pending Statements

- **D-080** Workflows rows always show a checkbox with a 44px target; there is no Select mode; clicking a row opens the Statement preview. *broken, to restore; browser test.*
- **D-081** The Workflows selection card has no Replace pending button, on phones or desktop. *holds; browser test.*
- **D-082** Fix Duplicates and Replace Pending rank candidates with the Statement similarity model, extending its earlier checks. *holds; domain test.*
- **D-083** An unconfirmed (Pending) Statement can be deleted, and its Allocations go with it. *holds; domain test.*
- **D-084** The Replace pending empty state uses the same bordered, centred box at a similar height as Fix Duplicates; the Duplicates hint stays on one line. *holds in code review, to be confirmed by its guard; review.*
- **D-085** Picking a Replace pending item animates its card in once, never twice. *holds in code review, to be confirmed by its guard; browser test.*

## Budgets and Monthly Budgets

- **D-086** Attaching Records to a Budget lists the Budget's period first, with an All dates toggle beside the search that looks like an active filter, not a filled button. *holds; browser test.*
- **D-087** A Budget's Records attach and detach with leading checkboxes and the shared floating Selection Bar; rows have no detach button. *holds; browser test.*
- **D-088** Opening a Budget from the Budgets list, and the Records sheet from a Budget, is immediate. *holds in code review, to be confirmed by its guard; browser test.*
- **D-089** Budgets are ordered by start date, newest first. *holds; domain test.*
- **D-090** A Budget's total always sums its attached Records, using the Dashboard treatment rule. *holds in code review, to be confirmed by its guard; domain test.*
- **D-091** Monthly Budgets have no groups. *holds; domain test.*

## Categories and Statement rules

- **D-092** Automatic (by direction) is the default Category treatment and is named Automatic. *holds; domain test.*
- **D-093** Categories show as grouped lists with full-width subcategory rows; each row shows its default Monthly Budget and a plain + to add a subcategory, with no Records button or count. *holds in code review, to be confirmed by its guard; browser test.*
- **D-094** Statement rules match on the description only and only autofill; Record suggestions are learned from past Records. *holds; domain test.*
- **D-095** The Statement rule condition box keeps the operator-edited placeholders. *holds in code review, to be confirmed by its guard; browser test.*

## Importer

- **D-096** The Revolut importer skips REVERTED transactions and imports PENDING ones as Pending Statements. *holds; domain test.*

## Drive sync and Settings

- **D-097** The Drive card shows Last synced and Last Drive change (no technical Last checked time), has a Pause button, and hides Pause while sign-in has expired. *holds; browser test.*
- **D-098** Saving to Drive shows no toast; background sync only announces a restore or a conflict. *holds; domain test.*
- **D-099** The default data start date is 1 Jan 2026. *retired; review.*

## Copy

- **D-100** UI copy uses a plain hyphen, never a long em dash; an empty value shows -. *broken, to restore; lint rule.*
- **D-101** Search fields share one placeholder pattern: Search <things>... *broken, to restore; lint rule.*
