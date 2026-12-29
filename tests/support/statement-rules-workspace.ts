// A large workspace for the Statement Rules baseline: thousands of bank descriptions that differ,
// habits strong and weak enough to pass or miss each mining threshold, text whose letter case or
// length changes when lower-cased, and rules of every operator, some of them broken.
import { type Fixture, fixture, type Row } from "../fixtures"

function mulberry32(seed: number) {
	let state = seed
	return () => {
		state = (state + 0x6d2b79f5) | 0
		let t = Math.imul(state ^ (state >>> 15), 1 | state)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

const two = (n: number) => String(n).padStart(2, "0")

const SYLLABLES =
	"ba ko ri ten shu mar lo pan gra vel sin tor qua fi des nor el pho cha wok zen ur ya mi".split(
		" ",
	)
const BOILERPLATE = [
	"NETS QR PAYMENT",
	"Visa Contactless",
	"PAYNOW TRANSFER TO",
	"CARD TXN SGD",
	"Debit Purchase SINGAPORE SGP",
	"",
]
/** Lower-casing changes the length of İ and picks a form of Σ by its neighbours; without the
 * Unicode flag a pattern keeps ſ apart from s and the Kelvin sign apart from k. */
const ODD = [
	"İSTANBUL KEBAP",
	"ΟΔΟΣ ΣΟΦΟΣ",
	"STRAßE Café",
	"Cafe\u0301 Noir",
	"ſhop \u212Aiosk",
	"麦当劳 中关村",
	"スターバックス 渋谷",
	"𝒜lpha 𐐀𐐁 deseret",
	"🍜 Ramen🍜House",
	"A.B*C+ (Mart) [1]",
	"C:\\TOLL\\GATE $5^2",
	"Line\nBreak\tShop",
	"Card 4111-2222-3333-4444 Kiosk",
	"grabfood GRAB*FOOD  double  space",
	"\uD800lone surrogate",
	"99bikes bikes99",
]
const PLACES = ["Home", "Office", "Orchard", "Changi Airport"]
const PEOPLE = ["Alex", "Bo", "Cy"]
const CATEGORIES = Array.from({ length: 14 }, (_, i) => `cat-${two(i)}`)

const pattern = (operator: string, value: string) => ({ operator, value })
const ODD_CONDITIONS = [
	pattern("contains", "istanbul"),
	pattern("contains", "i̇stanbul"),
	pattern("contains", "οδοσ"),
	pattern("contains", "οδος"),
	pattern("contains", "STRASSE"),
	pattern("contains", "strasse|straße"),
	pattern("contains", "straße"),
	pattern("contains", "CAFÉ"),
	pattern("contains", "shop"),
	pattern("contains", "kiosk"),
	pattern("contains", "(mart) [1]"),
	pattern("contains", "c:\\toll\\gate $5^2"),
	pattern("contains", "4111-2222"),
	pattern("contains", "XXXX-XXXX"),
	pattern("contains", "  Ramen  "),
	pattern("contains", "   "),
	pattern("contains", "\uD83C"),
	pattern("equals", "line\nbreak\tshop"),
	pattern("equals", "GRABFOOD grab*food  DOUBLE  space"),
	pattern("equals", "grab"),
	pattern("regex", "^line$"),
	pattern("regex", "break.shop"),
	pattern("regex", "[unclosed"),
	pattern("regex", "\\bbikes\\b"),
	pattern("regex", "^$"),
	pattern("regex", "(?!)"),
	pattern("regex", "sgp|sgd"),
	pattern("regex", "(\\d)\\1{2}"),
	pattern("regex", "^(?=.*visa)(?=.*\\d{4}).*$"),
	pattern("regex", "\\u{1F35C}"),
]

/** Every condition the baseline previews: the odd ones, and prefixes from no match to thousands. */
export const PREVIEWS = [
	{ mode: "all", items: [] },
	...ODD_CONDITIONS.map(item => ({ mode: "all", items: [item] })),
	...["zzzz", "s", "sg", "sgp", "visa contactless", "ko", "kori", "1"].map(value => ({
		mode: "all",
		items: [pattern("contains", value)],
	})),
	{ mode: "all", items: [pattern("contains", "visa"), pattern("regex", "[0-4]$")] },
	{ mode: "any", items: [pattern("contains", "nets"), pattern("regex", "[")] },
	{ mode: "all", items: [pattern("contains", "nets"), pattern("regex", "[")] },
	{ mode: "any", items: [pattern("equals", " "), pattern("contains", "paynow")] },
]

export function rulesWorkspace({
	seed,
	merchants: merchantCount,
	statements: statementCount,
	rules: ruleCount,
}: {
	seed: number
	merchants: number
	statements: number
	rules: number
}): Fixture {
	const random = mulberry32(seed)
	const int = (n: number) => Math.floor(random() * n)
	const choose = <T>(list: readonly T[]) => list[int(list.length)] as T
	const word = () => Array.from({ length: 1 + int(3) }, () => choose(SYLLABLES)).join("")
	const cased = (text: string) =>
		random() < 0.5 ? text.toUpperCase() : random() < 0.5 ? text : text.toLowerCase()

	const merchants = Array.from({ length: merchantCount }, (_, i) => ({
		name: ODD[i] ?? [word(), word(), random() < 0.4 ? word() : ""].filter(Boolean).join(" "),
		boilerplate: choose(BOILERPLATE),
		category: choose(CATEGORIES),
		other: choose(CATEGORIES),
		purity: choose([1, 1, 0.95, 0.9, 0.85, 0.6]),
		title: `${word()} ${word()}`,
		people: random() < 0.4 ? [choose(PEOPLE), choose(PEOPLE)] : [],
		from: random() < 0.5 ? choose(PLACES) : null,
		to: random() < 0.2 ? choose(PLACES) : null,
		budget: choose([null, null, "daily", "old", "unbudgeted"]),
		amount: -(1 + int(90)),
	}))

	const statements: Row[] = []
	const records: Row[] = []
	const allocations: Row[] = []
	for (let i = 0; i < statementCount; i++) {
		const merchant = merchants[Math.floor(random() ** 2 * merchantCount)] ?? choose(merchants)
		const description = [
			merchant.boilerplate,
			cased(merchant.name),
			random() < 0.7 ? String(1000 + int(9000)) : "",
			random() < 0.1 ? "4111-2222-3333-" + (1000 + int(9000)) : "",
		]
			.filter(Boolean)
			.join(" ")
		const datetime = `2026-${two(1 + int(9))}-${two(1 + int(28))} ${two(int(24))}:${two(int(4) * 15)}`
		const id = `s-${int(1e9).toString(36)}-${i}`
		statements.push({
			id,
			account_id: choose(["a", "b", "gone"]),
			description,
			datetime,
			amount: merchant.amount,
			index: int(3),
			is_pending: random() < 0.03 ? 1 : 0,
		})
		if (random() < 0.12) continue
		for (let part = random() < 0.05 ? 2 : 1; part > 0; part--) {
			const usual = random() < merchant.purity
			const record = `r-${i}-${part}`
			records.push({
				id: record,
				title: usual ? merchant.title : word(),
				people: usual ? merchant.people : [],
				location_id: merchant.from && `loc-${merchant.from}`,
				to_location_id: merchant.from && merchant.to && `loc-${merchant.to}`,
				description: null,
				datetime,
				amount: merchant.amount,
				category_id: usual ? merchant.category : merchant.other,
				treatment_choice: { kind: "category" },
				monthly_budget_choice:
					merchant.budget === "unbudgeted"
						? { kind: "unbudgeted" }
						: merchant.budget
							? { kind: "explicit", id: merchant.budget }
							: { kind: "category" },
				revision: 1,
			})
			allocations.push({ statement_id: id, record_id: record, amount: merchant.amount })
		}
	}

	const ruleItem = (i: number) =>
		ODD_CONDITIONS[i] ??
		(random() < 0.8
			? pattern("contains", cased(choose(merchants).name.slice(0, 2 + int(12))))
			: pattern("regex", `${word()}|${word()}\\s`))
	const rules = Array.from({ length: ruleCount }, (_, i) => ({
		id: `rule-${int(1e6).toString(36)}-${i}`,
		name: `${choose(["Rule", "rule", "RULE"])} ${int(ruleCount)}`,
		enabled: random() < 0.85,
		conditions: {
			mode: choose(["all", "any"]),
			items: Array.from({ length: 1 + int(3) }, (_, k) => ruleItem(k ? Number.NaN : i)),
		},
		actions: {
			...(random() < 0.6 ? { title: { value: `Title ${i}` } } : {}),
			...(random() < 0.3 ? { people: { value: [choose(PEOPLE)] } } : {}),
			...(random() < 0.6
				? { category_id: { value: choose([...CATEGORIES, "missing"]) } }
				: {}),
			...(random() < 0.4
				? { monthly_budget_id: { value: choose(["daily", "old", null]) } }
				: {}),
		},
		created_at: `2026-0${1 + int(3)}-01T00:00:00.000Z`,
		updated_at: "2026-04-01T00:00:00.000Z",
	}))

	return fixture("empty", {
		accounts: [
			{ id: "a", name: "DBS", balance: 0, bank: "DBS" },
			{ id: "b", name: "Coffee Card", balance: 0, bank: "UOB" },
		],
		categories: CATEGORIES.map(id => ({
			id,
			name: id,
			icon: "circle",
			color: "#000000",
			parent_category_id: null,
			analytics_treatment: "spending",
			default_monthly_budget_id: null,
		})),
		monthly_budgets: [
			{ id: "daily", name: "Daily", color: "#111111", display_order: 1, archived: false },
			{ id: "old", name: "Old", color: "#333333", display_order: 2, archived: true },
		],
		locations: PLACES.map(name => ({
			id: `loc-${name}`,
			name,
			type: "place",
			parent_id: null,
		})),
		statements,
		records,
		allocations,
		statement_rules: rules,
	})
}
