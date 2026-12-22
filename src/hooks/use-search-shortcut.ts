import { useEffect } from "react"

const MODAL_SELECTOR =
	'[data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="alert-dialog-content"]'
const SEARCH_SELECTOR = "input[data-search-input]"

function isVisibleAndInteractive(element: HTMLElement) {
	if (element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true") {
		return false
	}
	if (element.closest("[inert], [aria-hidden='true']")) return false
	return element.getClientRects().length > 0
}

function isOpenModal(element: HTMLElement) {
	if (element.getAttribute("data-state") === "closed") return false
	if (element.hasAttribute("data-ending-style")) return false
	if (element.closest("[inert], [aria-hidden='true']")) return false
	return element.getClientRects().length > 0
}

function findSearchIn(root: ParentNode): HTMLInputElement | null {
	const candidates = [...root.querySelectorAll<HTMLInputElement>(SEARCH_SELECTOR)].filter(
		isVisibleAndInteractive,
	)
	if (!candidates.length) return null
	const active = document.activeElement
	if (active instanceof Element) {
		const section = active.closest("section")
		if (section) {
			const local = candidates.find(input => section.contains(input))
			if (local) return local
		}
	}
	return candidates[0] ?? null
}

function findActiveSearchInput(): HTMLInputElement | null {
	const modals = [...document.querySelectorAll<HTMLElement>(MODAL_SELECTOR)].filter(isOpenModal)
	if (modals.length) {
		const topModal = modals.at(-1)
		return topModal ? findSearchIn(topModal) : null
	}
	const main = document.querySelector("main")
	return findSearchIn(main ?? document)
}

export function useSearchShortcut() {
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented) return
			if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
			if (event.key.toLowerCase() !== "f") return
			const target = findActiveSearchInput()
			if (!target) return
			event.preventDefault()
			target.focus()
			target.select()
		}
		window.addEventListener("keydown", onKeyDown)
		return () => window.removeEventListener("keydown", onKeyDown)
	}, [])
}
