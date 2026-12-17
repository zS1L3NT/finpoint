// Route strings past mistake: the sidebar compared the pathname with typed paths. Lines 251-268
// of `git show ed9f9a52^:src/components/layout/app-sidebar.tsx` (the commit before "route the
// sidebar through routes.ts"), verbatim. Only the wrapper is added.
export const items = [
				{
					to: pathImporter(),
					icon: "lucide:import",
					label: "Importer",
					active: pathname === "/importer",
				},
				{
					to: pathDataSettings(),
					icon: "lucide:database",
					label: "Data",
					active: pathname.startsWith("/sync"),
				},
				{
					to: pathSettings(),
					icon: "lucide:settings-2",
					label: "Settings",
					active: pathname.startsWith("/settings"),
				},
]
