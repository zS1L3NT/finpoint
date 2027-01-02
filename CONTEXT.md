# Finpoint

Finpoint tracks imported and manually entered account activity and the user-managed financial entries that explain it.

## Language

**Statement**:
Activity on one Account, imported from a bank export or created by hand. The Account decides the status of one created by hand: Confirmed on a Manual Account, Pending on an Imported Account until its import replaces it. A statement may be allocated to one or more records.
Date-only statements may preserve a same-day timing order inferred from the bank export.
_Avoid_: Transaction, bank row, feed row

**Record**:
A user-managed financial entry that represents the meaningful expense, income, transfer, or adjustment behind account activity. A record may be linked to one or more statements.
_Avoid_: Transaction, entry, ledger item

**Location**:
Where a Record happened: a Place (a shop), inside an Area (a branch or mall), inside a City, inside a Country. A Record names its innermost Location, or a from and a to Location for a trip. Each Location belongs to one parent, so the same shop at two branches is two Locations. A Location is typed as one comma field, inner to outer ("McDonald's, East Coast Park"), and the default country and city from Settings are left out everywhere they would appear.
_Avoid_: Place (for the whole value), address, venue

**Allocation**:
The assignment of part or all of a Statement amount to a Record. Use allocate/allocation for this connection; attach/detach describes Budget membership. “Match” describes an amount comparison, not an allocation.
_Avoid_: Link, match, reconciliation

**Netted Allocation**:
An Allocation that runs against its Statement: money taken off one transfer to settle something the other way. A friend repays three shares less what the user owes them, so the money received holds three amounts in and one amount out. It works the same when the user pays less for what a friend owes. The Record it belongs to is an ordinary one. The interface says Netted.
_Avoid_: Offset, reversal, deduction, friend balance

**Account**:
A source of financial activity. The Importer creates Imported Accounts. The user creates Manual Accounts, such as a cash wallet. Each Account keeps its original type. Any Account can hold several currencies. Accounts are sources of statements, not application users.
_Avoid_: User account, login account

**Account currency**:
One of the currencies an Account holds: the base currency and any others, each with its own balance. Each Statement is in one of them. Money in another currency has a native amount and a base value. An Account's balance is the base value of everything it holds, and Budgets and every total use the base value.
_Avoid_: Foreign Account

**Record currency**:
The one currency a Record and its Allocations are in: the base currency, or the one the expense was paid in. In another currency each has a native amount, as typed, beside its base value; the base value decides a Mismatch and every total. A Statement in the same currency works out its own base value; one in another currency, such as a card charge in SGD for something priced in won, needs its amount from the user. Changing a Record's currency never changes a Statement.
_Avoid_: Display currency, conversion

**Base currency**:
The currency every total is in, SGD until the user names another in Settings. It is only a label: changing it converts no amount and no exchange rate. It is never a currency an Account already holds as foreign money.
_Avoid_: Home currency, default currency, primary currency

**Base value**:
What foreign money cost in the base currency, at the rate the user actually paid. It never comes from an online or market rate. A Record without Expected Payments may be saved before it is known: its base value is 0, totals count it as 0, and it is a Mismatch until the user enters the base value or allocates a Statement, whose rate then fills it in. A base value the user entered is never replaced. Statements always have one.
The interface names it after the currency, such as SGD value.
_Avoid_: Converted amount, market value, estimate

**Opening balance**:
What an Account held before its first Statement, worked back from the current balance the user enters; zero until then. An Account's balance is its opening balance plus every one of its Statement amounts, Pending Statements included.
_Avoid_: Initial balance, starting amount

**Closed Account**:
An Account the user has switched to closed, such as a cancelled card. Closing keeps its Statements, Allocations and balance, and moves it out of the open Accounts and the Account filters; the Statements list leaves its Statements out, while the Account's own page keeps them. It can be opened again. Unlike a Budget, which ends on its date, an Account closes only by hand.
_Avoid_: Archived account, deleted account, ended account

**Expected Payment**:
An outstanding amount on a Record that a named person owes you (positive) or you owe them (negative). It helps explain the Record amount and gives it a green Expected badge. It has no Account and affects no Account balance. Settling all or part of it replaces that amount with an Allocation from a Statement. The Dashboard groups outstanding amounts by person across all months. A Budget includes only its attached Records.

**Incomplete Record**:
A record whose Allocations and Expected Payments together do not tally with the record amount (`Mismatch`), or that is allocated to any Pending Statement (`Pending`). These badges stack with each other and with Expected. Expected alone does not make a Record incomplete. They are separate statuses that need different things: a Mismatch needs its amount or Allocations fixed, while Pending only waits for the bank. The Records status filter offers each on its own; Incomplete names the two together, as in the Dashboard's count and the Allocate to Incomplete Record sheet. Incomplete Records are useful when the real-world activity is known before the bank statements are fully confirmed.
_Avoid_: Pending Record, draft record, unconfirmed record

**Pending Statement**:
A Statement whose account activity is not confirmed yet, whether entered manually or imported with a pending bank status. Pending describes confirmation state, not provenance. A Pending Statement may be allocated like any Statement; replacing it with a confirmed Statement preserves its allocations.
_Avoid_: Draft statement, estimated record

**Bank copy**:
The Confirmed Statement that arrived for a Pending Statement: same Account and amount, similar description, dated the same day or up to five days later. Until the Pending Statement is replaced the activity counts twice, so both show “Replace?”, which opens Replace Pending. The pair is never a Duplicate Statement.
_Avoid_: Duplicate, match

**Duplicate Statement**:
A confirmed imported statement that repeats another confirmed imported statement on the same account, day, and amount, usually because the bank changed its description between exports. Fixing duplicates keeps one statement and deletes the others; Allocations follow the kept statement.
_Avoid_: Survivor, double import, match

**Separate pair**:
Two same-day statements the user marked as not duplicates, so they are no longer suggested together. Marking is per pair and can be restored.
_Avoid_: Ignored match, false positive

**Unallocated Statement**:
A Statement whose Allocations do not add up to it, whether none, only part, or more than its amount is allocated. One with more is **over**: a Netted Allocation is missing, or an amount is wrong. Pending Statements count. Every count and list of unallocated Statements uses this one rule.
_Avoid_: Untouched statement

**Backup import**:
Replacing the workspace from a backup file or a Drive restore. A backup whose rows point at missing rows is rejected before anything is replaced; it is never repaired silently. Clearing all data keeps Settings.

**Budget**:
A spending plan with a custom date period and amount. Budget membership can be manual, or automatic when records fall within the budget period; records may still be attached or detached outside the period. Its spent figure follows the Dashboard rule for every attached Record: the Record's effective treatment decides whether it counts, a refund subtracts, and the figure can go below zero.
_Avoid_: Spending bucket, monthly target

**Monthly Budget**:
A reusable spending plan for calendar months, such as Daily, Recurring, Irregular, or Travel. Each month takes its amount from one of three amount rules (see Monthly Budget amount). An explicit null means no comparison amount; zero is a valid amount. Only Records whose effective treatment is Spending contribute to its totals. Archived Monthly Budgets retain historical assignments. A Monthly Budget cannot be archived while a Category default or a Statement Rule uses it, and an archived one cannot be newly assigned.
_Avoid_: Bucket, spending bucket, monthly target, custom-period budget

**Monthly Budget amount**:
The comparison amount for a Monthly Budget in a selected calendar month. Each month has exactly one of three amount rules. **Default**: the month has no amount of its own and looks back to the latest Override default in an earlier month; unavailable when no earlier Override default exists. **Override one month**: an amount for that month only; months looking back skip it. **Override default**: a default amount that applies from its month onward; months looking back stop at the latest one they reach. Changing a month's rule replaces its previous rule for that month only; changing a month away from Override default makes later months look further back. It does not reserve cash, carry a balance, or change a Record's accounting treatment.
_Avoid_: Target, limit, allowance

**Treatment**:
The accounting role of a Record: Income, Spending, Saving / investment, Transfer / excluded (counted in no total), or Automatic (income or spending by amount sign). A Category always supplies a treatment, defaulting to Automatic, and a Record may override it for an exception.
_Avoid_: Bucket, category type

**Category**:
A category gives a Record user-facing meaning and supplies its usual treatment and optional default Monthly Budget. The defaults reduce repeated input; the Category, treatment, and Monthly Budget remain separate concepts.
_Avoid_: Budget category, bucket, treatment

**Subcategory**:
A category presented under another category for one layer of grouping. Use subcategory only when the parent-child presentation matters; otherwise it is still just a category.
_Avoid_: Child category

## Example Dialogue

Developer: "Should this imported row become a transaction?"
Domain expert: "Call it a statement. A statement is the imported account activity we later allocate to records."

Developer: "Why is this Record still incomplete?"
Domain expert: "Its allocated Statements do not tally with the Record amount yet."

Developer: "Should dining go under a Budget or Monthly Budget?"
Domain expert: "Use a Monthly Budget for reusable calendar-month planning. Use a budget when the plan has its own custom period."

Developer: "Why do Category, treatment, and Monthly Budget all exist?"
Domain expert: "The Category describes the Record, its treatment controls totals, and its optional Monthly Budget groups personal spending. Category defaults normally fill the other two."
