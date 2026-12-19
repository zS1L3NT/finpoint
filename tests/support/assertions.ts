import { expect, type Page } from "@playwright/test"

export async function expectVisibleBackdrop(page: Page) {
	const backdrop = page
		.locator(
			'[data-slot="dialog-overlay"]:visible, [data-slot="alert-dialog-overlay"]:visible, [data-slot="sheet-overlay"]:visible',
		)
		.last()
	await expect(backdrop).toBeVisible()
	await expect
		.poll(
			() =>
				backdrop.evaluate(element => {
					const style = getComputedStyle(element)
					const canvas = document.createElement("canvas")
					canvas.width = canvas.height = 1
					const context = canvas.getContext("2d")
					if (!context) throw new Error("Canvas is required to measure backdrop alpha")
					context.fillStyle = "rgba(0,0,0,0)"
					context.fillStyle = style.backgroundColor
					context.fillRect(0, 0, 1, 1)
					const alpha = (context.getImageData(0, 0, 1, 1).data[3] ?? 0) / 255
					const rect = element.getBoundingClientRect()
					let opacity = 1
					for (let node: Element | null = element; node; node = node.parentElement)
						opacity *= Number(getComputedStyle(node).opacity)
					const paintsAbovePage = [
						[5, 5],
						[innerWidth - 5, 5],
						[5, innerHeight - 5],
						[innerWidth - 5, innerHeight - 5],
					].some(([x, y]) => {
						const stack = document.elementsFromPoint(x ?? 0, y ?? 0)
						const index = stack.indexOf(element)
						// Full-screen sheets can cover every corner; their own popup may
						// paint above the backdrop, while ordinary page content may not.
						return (
							index >= 0 &&
							stack
								.slice(0, index)
								.every(node =>
									node.closest('[role="dialog"], [role="alertdialog"]'),
								)
						)
					})
					return (
						alpha * opacity > 0.05 &&
						paintsAbovePage &&
						rect.left <= 1 &&
						rect.right >= innerWidth - 30 &&
						rect.top <= 1 &&
						rect.bottom >= innerHeight - 1 &&
						rect.width >= innerWidth - 30 &&
						rect.height >= innerHeight - 1
					)
				}),
			{ message: "Backdrop must visibly dim the viewport" },
		)
		.toBe(true)
}
