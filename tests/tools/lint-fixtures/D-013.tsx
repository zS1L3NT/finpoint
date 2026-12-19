// D-013 past mistake. Lines 10-22 and 347 of `git show 5cc2978c^:src/components/layout/app-sidebar.tsx`
// (the commit before "remove the sidebar rail"), verbatim. Only the wrapper is added.
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarRail,
	useSidebar,
} from "@/components/ui/sidebar"

export function AppSidebar() {
	return (
		<Sidebar>
			<SidebarRail />
		</Sidebar>
	)
}
