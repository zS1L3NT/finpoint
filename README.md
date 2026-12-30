![Finpoint Cover Image](https://res.cloudinary.com/zs1l3nt/image/upload/v1793559402/repositories/finpoint.png)

# Finpoint

![License](https://img.shields.io/github/license/zS1L3NT/finpoint?style=for-the-badge) ![Languages](https://img.shields.io/github/languages/count/zS1L3NT/finpoint?style=for-the-badge) ![Top Language](https://img.shields.io/github/languages/top/zS1L3NT/finpoint?style=for-the-badge) ![Commit Activity](https://img.shields.io/github/commit-activity/y/zS1L3NT/finpoint?style=for-the-badge) ![Last commit](https://img.shields.io/github/last-commit/zS1L3NT/finpoint?style=for-the-badge)

Finpoint is a local-first personal finance tracker that lets you import account activity, organise it into meaningful financial records and understand where your money goes. Your data stays in your browser unless you choose to back it up to a file or sync it with your own Google Drive. On a site that offers AI assistants, it also passes through the server, without being kept, for users who turn them on.

## Motivation

I am someone who loves to track where my expenses go, and track how I'm spending. I have been trying to find an effective way to track my finances for many years. I went through various apps: Wallet by Budget Bakers (3 years), Toshl (6 months), Notion (3 months), and I could never find a solution that meets my exact use case.

The problem with all these finance trackers is that they rely on YOU to cross refer to your bank statements manually to determine whether you missed any records or not. There was no way for me to have the system / application itself solve the issue of bank statement to app record reconciliation. This means that whenever I forget to do finance tracking for a few days, or when I make online transactions, I will need to eye-ball my bank statements and compare directly to what my finance tracker currently shows; and this was VERY time consuming.

I then decided to take things into my own hands, and that's how Finpoint was born.

I ideated for a few hours with AI on how the core structure of the solution could work, then I self-wrote (not vibe coded) all the core ideas behind this project using Laravel and React, and planned how this issue of bank statement and app record reconciliation could be resolved.

### Core Idea

The core model behind Finpoint that no other finance tracker out there has is this:

`Bank Statements` (CSV from Bank) -< `Allocations` (Many to Many) >- `App Records` (Your labels)

The rest of Finpoint builds on this core idea.

### Future plans

After the core idea was solved, I just added my own graphs, statistics, useful metrics and features that I want in my personal finance tracker. I've been using it successfully since March 2026 and plan to constantly maintain this project.

I've also hosted Finpoint on my personal subdomain at https://finpoint.zectan.com if you ever want to try it out or use it! (You can try out the demo data)

## Features

- Dashboard
  - Monthly income, spending and surplus or shortfall
  - Spending forecast for all budgets or a single Monthly Budget, with a projected month-end and recommended pace
  - Usage pace against each Monthly Budget's amount and previous-month comparisons
  - Spending by day and weekday, plus a spending calendar that previews each day before opening its Records
  - Category and Monthly Budget breakdowns, with category trends that open each month's Records
  - Biggest category changes against your usual spending
  - Clicking a chart, category or review link opens its Records in a side sheet, without leaving the Dashboard
  - Page-wide Monthly Budget scope that stays across chart links and month changes
  - Reusable Monthly Budgets with monthly amount overrides
  - Review links for incomplete Records, Pending Statements, unallocated Statements and unbudgeted spending
  - Demo data offered on an empty overview
- Records
  - Create, update and delete Records
  - Assign Categories, Monthly Budgets and accounting treatments
  - Attach one or more Statements through Allocations
  - Suggested details learned from your past Records
  - Autofilled details from Statement Rules
  - Search, filter and paginate Records
- Statements
  - Import Statements from
    - DBS
    - OCBC
    - UOB
    - Revolut
  - CSV, XLS and XLSX support
  - Automatically create missing Accounts during import
  - Skip duplicate Statements and preserve same-day ordering
  - Flag possible Duplicate Statements with a badge
  - Create handwritten Pending Statements
  - Search and filter by Account, status and date
- Statement Rules
  - Recognise recurring Statements by description (contains, is exactly or regex match)
  - Autofill Record title, people, location, Category, treatment and Monthly Budget
  - Live preview of the Statements a rule matches
  - Suggested rules drafted from Records you keep labelling the same way
- Workflows
  - Allocate Statements to existing or new Records
  - Split amounts across multiple Records
  - Review incomplete Allocations
  - Replace a Pending Statement with imported activity while preserving its Allocations
  - Fix Duplicate Statements by keeping one and moving its Allocations to it
  - Mark same-day pairs as separate so they are no longer suggested
- Planning
  - Categories
    - Nested subcategories
    - Default accounting treatments
    - Default Monthly Budgets
  - Monthly Budgets
    - Default, one-month and from-this-month-onward amount rules
    - A spending forecast for each Monthly Budget
  - Budgets
    - Custom date periods and amounts
    - Automatic or manual Record membership
    - Attach Records from the budget period first, or widen the search to all dates
    - Progress tracking
- Data management
  - Local IndexedDB storage with no account required
  - Optional automatic sync through your own Google Drive
  - Optional AI assistants, on a site that offers them: agree in Settings, then connect an app such as Claude or ChatGPT to read and change your synced data
  - Manual JSON backup and restore
  - Conflict handling when both the browser and Drive copy change, without flagging untouched starter workspaces
  - Generated demo data
  - Default filter date ranges
  - Suggestion accuracy measured on your own Records
  - Light, dark and system themes, with picked colours toned to match each theme
  - Progressive Web Application support

## Usage

Install the dependencies and start the development server.

```sh
$ bun install
$ npm run dev
```

Finpoint will be available at [http://localhost:5173](http://localhost:5173). The application works without any environment variables and stores its data in the browser.

Google Drive sync is optional. To enable it, copy the `.env.example` file to `.env`, create a Web OAuth client in Google Cloud Console and fill in the credentials.

On the OAuth client, add each site (for example `http://localhost:5173`) as an authorised JavaScript origin, and its `/sync` page (for example `http://localhost:5173/sync`) as an authorised redirect URI. Regular browser tabs sign in through a Google popup. Apps installed to the Home Screen, and tabs that block the popup, sign in by redirecting to Google and back to `/sync` instead.

```sh
$ cp .env.example .env
```

AI assistants are also optional, and need Google Drive sync. They stay hidden until `MCP_TOKEN_KEY` is set when the site is built and while it runs. The OAuth client then also needs the site's `/api/mcp/callback` as an authorised redirect URI. The addresses are fixed to the hosted site in `src/mcp/key.ts`.

## Credits

The interface is built with [shadcn/ui](https://ui.shadcn.com/) and [Base UI](https://base-ui.com/), with icons from [Lucide](https://lucide.dev/).

## Tests

Domain tests run on Bun with an in-memory IndexedDB. Browser tests run on Playwright against dev servers, or against production bundles with `PLAYWRIGHT_SERVER=production` after `bun run build`, as CI does. See [tests/README.md](tests/README.md) for the layout and how to pick cases.

```sh
$ bun test
$ bun run test:e2e
```

The codebase can also be checked with the following commands.

```sh
$ bun lint:check
$ bun types:check
$ bun run types:e2e
$ bun run check:tests
$ bun run build
```

## Built with

- TypeScript
  - [![Next.js](https://img.shields.io/badge/next.js-%5E16.3.5-red?style=flat-square)](https://www.npmjs.com/package/next/v/16.3.5)
  - [![React](https://img.shields.io/badge/react-%5E19.2.0-red?style=flat-square)](https://www.npmjs.com/package/react/v/19.2.0)
  - Interface
    - [![Base UI](https://img.shields.io/badge/%40base--ui%2Freact-%5E1.4.0-red?style=flat-square)](https://www.npmjs.com/package/@base-ui/react/v/1.4.0)
    - [![shadcn](https://img.shields.io/badge/shadcn-%5E4.3.0-red?style=flat-square)](https://www.npmjs.com/package/shadcn/v/4.3.0)
    - [![Tailwind CSS](https://img.shields.io/badge/tailwindcss-%5E4.0.0-red?style=flat-square)](https://www.npmjs.com/package/tailwindcss/v/4.0.0)
    - [![Framer Motion](https://img.shields.io/badge/framer--motion-%5E12.38.0-red?style=flat-square)](https://www.npmjs.com/package/framer-motion/v/12.38.0)
    - [![Lucide React](https://img.shields.io/badge/lucide--react-%5E1.55.0-red?style=flat-square)](https://www.npmjs.com/package/lucide-react/v/1.55.0)
  - Data
    - [![Dexie](https://img.shields.io/badge/dexie-%5E4.4.6-red?style=flat-square)](https://www.npmjs.com/package/dexie/v/4.4.6)
    - [![TanStack Table](https://img.shields.io/badge/%40tanstack%2Freact--table-%5E8.21.3-red?style=flat-square)](https://www.npmjs.com/package/@tanstack/react-table/v/8.21.3)
    - [![Papa Parse](https://img.shields.io/badge/papaparse-%5E5.7.0-red?style=flat-square)](https://www.npmjs.com/package/papaparse/v/5.7.0)
    - [![SheetJS](https://img.shields.io/badge/xlsx-%5E0.18.5-red?style=flat-square)](https://www.npmjs.com/package/xlsx/v/0.18.5)
    - [![Luxon](https://img.shields.io/badge/luxon-%5E3.7.2-red?style=flat-square)](https://www.npmjs.com/package/luxon/v/3.7.2)
  - Miscellaneous
    - [![TanStack Form](https://img.shields.io/badge/%40tanstack%2Freact--form-%5E1.29.0-red?style=flat-square)](https://www.npmjs.com/package/@tanstack/react-form/v/1.29.0)
    - [![jose](https://img.shields.io/badge/jose-%5E6.2.12-red?style=flat-square)](https://www.npmjs.com/package/jose/v/6.2.12)
    - [![Biome](https://img.shields.io/badge/%40biomejs%2Fbiome-%5E2.4.12-red?style=flat-square)](https://www.npmjs.com/package/@biomejs/biome/v/2.4.12)
