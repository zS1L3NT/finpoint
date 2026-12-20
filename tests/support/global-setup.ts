import { relative } from "node:path"
import { CHECKOUT, CHECKOUT_HEADER, PRODUCTION, portAdvice, SERVERS } from "./servers"

// Playwright reuses any dev server that answers on a test port, so confirm each one
// was started from this checkout before a test runs. Production runs start their own
// servers and fail on a taken port, so they have nothing to confirm.
export default async function globalSetup() {
	if (PRODUCTION) return
	for (const { port, url } of SERVERS) {
		const owner = (await fetch(url)).headers.get(CHECKOUT_HEADER)
		// relative() ignores case on Windows, where cwd and module URLs may spell the drive differently.
		if (!owner || relative(CHECKOUT, decodeURIComponent(owner)))
			throw new Error(portAdvice(port))
	}
}
