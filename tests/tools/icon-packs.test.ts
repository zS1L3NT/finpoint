// The packs in src/components/icon-packs hold every icon lucide can load by name, under the same
// name and in the same order, so a Category keeps its icon and the picker its list. When lucide is
// upgraded, `bun scripts/icon-packs.ts` followed by `bun lint` brings them back in step.
import { expect, test } from "bun:test"
import dynamicIconImports from "lucide-react/dynamicIconImports"
import { ICON_PACKS } from "../../src/components/icon-packs"

const lucide = Object.entries(dynamicIconImports)

test("icon packs: list lucide's names in lucide's order", () => {
	expect(ICON_PACKS.flatMap(pack => pack.names.split(" "))).toEqual(lucide.map(([name]) => name))
})

test("icon packs: each name loads the icon lucide gives it, from the pack that lists it", async () => {
	const packed = new Map<string, string | undefined>()
	for (const pack of ICON_PACKS) {
		const module = await pack.load()
		expect(Object.keys(module).sort()).toEqual(pack.names.split(" ").sort())
		for (const [name, icon] of Object.entries(module)) packed.set(name, icon.displayName)
	}
	// Lucide names each component after the file its loader imports, so an alias shows its icon's name.
	const component = (load: () => unknown) =>
		/icons\/(.+)\.mjs/
			.exec(load.toString())?.[1]
			?.replace(/(?:^|-)([a-z0-9])/g, (_, first: string) => first.toUpperCase())
	expect(Object.fromEntries(packed)).toEqual(
		Object.fromEntries(lucide.map(([name, load]) => [name, component(load)])),
	)
})
