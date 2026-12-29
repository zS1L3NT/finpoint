import interLatin from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"
import type { Metadata, Viewport } from "next"
import Script from "next/script"
import { Suspense } from "react"
import { preload } from "react-dom"
import "@/app.css"
import Providers from "./providers"

// No `title` here on purpose: ShellHeader owns the tab title (it depends on the route and the
// selected month), and a metadata title would be re-applied over it on every client navigation.
export const metadata: Metadata = {
	applicationName: "Finpoint",
	description: "Local-first personal finance tracker. Your data stays in your browser.",
	manifest: "/manifest.json",
	icons: {
		icon: [
			{ url: "/favicon.svg", type: "image/svg+xml" },
			{ url: "/favicon.png", sizes: "512x512", type: "image/png" },
		],
		apple: "/apple-touch-icon.png",
	},
	appleWebApp: { capable: true, title: "Finpoint" },
}

export const viewport: Viewport = {
	themeColor: "#18181B",
	width: "device-width",
	initialScale: 1,
}

// Blocking theme init: same logic as use-appearance, applied before first
// paint so there is no flash — and no cookies() call, keeping this layout
// (and every route under it) statically prerenderable.
const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)appearance=([^;]*)/);var a=m?decodeURIComponent(m[1]):"system";var d=a==="dark"||(a!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";}catch(_){}})();`

// iOS Safari zooms into any focused field under 16px. Setting maximum-scale=1 stops that
// auto-zoom while still allowing manual pinch-to-zoom (iOS 10+ ignores maximum-scale for
// pinch gestures), and applying it only on iOS leaves Android pinch-to-zoom untouched.
const iosViewportScript = `(function(){try{var ua=navigator.userAgent||"";var ios=/iPad|iPhone|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);if(!ios)return;var m=document.querySelector('meta[name="viewport"]');if(!m)return;var c=m.getAttribute("content")||"";if(!/(?:^|,)\\s*maximum-scale\\s*=/.test(c))m.setAttribute("content",c?c+", maximum-scale=1":"width=device-width, initial-scale=1, maximum-scale=1");}catch(_){}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
	// Named only in the stylesheet, the font would arrive after the first list and move its text.
	preload(interLatin, { as: "font", type: "font/woff2", crossOrigin: "anonymous" })
	return (
		<html lang="en" suppressHydrationWarning>
			<body>
				<Script
					id="theme-init"
					strategy="beforeInteractive"
					dangerouslySetInnerHTML={{ __html: themeScript }}
				/>
				<Script
					id="ios-viewport"
					strategy="beforeInteractive"
					dangerouslySetInnerHTML={{ __html: iosViewportScript }}
				/>
				<Suspense fallback={null}>
					<Providers>{children}</Providers>
				</Suspense>
			</body>
		</html>
	)
}
