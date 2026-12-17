#!/usr/bin/env bash
# Read-only check: is this checkout ready to be verified? Prints the checkout, its derived test
# ports, who listens on them and on the four reserved ports, whether the production bundle is
# current, and whether dependencies and Chromium are installed. Changes nothing, starts nothing.
#   .claude/skills/verify-finpoint/doctor.sh
set -u
cd "$(git rev-parse --show-toplevel)" || exit 2

echo "branch:   $(git branch --show-current) @ $(git rev-parse --short HEAD)"
echo "dirty:    $(git status --short | wc -l | tr -d ' ') changed file(s)"
[ -d node_modules ] && echo "deps:     node_modules present" || echo "deps:     MISSING, run: bun install"

bun -e '
import { CHECKOUT, PORT_BASE, RESERVED_PORTS, productionPort, staleBuildInput } from "./tests/support/servers"
console.log("checkout:", CHECKOUT)
console.log("ports:    dev " + PORT_BASE + ", production " + productionPort(PORT_BASE) + " (block " + PORT_BASE + "-" + (PORT_BASE + 3) + ")")
console.log("reserved: " + RESERVED_PORTS.join(", ") + " (never bind these)")
const stale = staleBuildInput()
const built = (await Bun.file(CHECKOUT + "/.next/BUILD_ID").exists())
console.log("bundle:   " + (!built ? "not built, run: bun run build (production runs need it)" : stale ? "STALE (" + stale + "), run: bun run build" : "current"))
for (const port of [PORT_BASE, productionPort(PORT_BASE), ...RESERVED_PORTS]) {
	const out = Bun.spawnSync(["lsof", "-nP", "-iTCP:" + port, "-sTCP:LISTEN", "-Fpc"], { stdout: "pipe", stderr: "ignore" }).stdout.toString().trim().replaceAll("\n", " ")
	console.log("port " + port + ": " + (out ? "LISTENING " + out + " (not ours unless you started it)" : "free"))
}
'

if ls "$HOME/Library/Caches/ms-playwright" "$HOME/.cache/ms-playwright" 2>/dev/null | grep -q chromium; then
	echo "browser:  Chromium installed"
else
	echo "browser:  Chromium not found, run: bunx playwright install chromium"
fi
echo "load:     $(uptime | sed 's/.*load averages*: //')"
