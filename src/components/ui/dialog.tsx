"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { XIcon } from "lucide-react"
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { ScrollBar } from "@/components/ui/scroll-area"

function Dialog({ onOpenChange, ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} onOpenChange={(open, details) => {
    // Radix sheets are portalled outside the Base UI dialog tree. Let the
    // focused sheet handle Escape before closing its underlying editor. A dialog
    // mounted inside a sheet sits above that sheet and closes itself, even before
    // its initial focus (moved on the next frame) has left the sheet.
    const layer = details.event.target instanceof Element ? details.event.target.closest('[data-slot="sheet-content"], [data-slot="dialog-content"]') : null
    if (!open && details.reason === "escape-key" && layer?.getAttribute("data-slot") === "sheet-content" && !layer.querySelector('[data-slot="dialog-content"]')) {
      details.cancel()
      details.allowPropagation()
      return
    }
    onOpenChange?.(open, details)
  }} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/50 transition-opacity duration-200 ease-out data-ending-style:duration-150 starting:opacity-0 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  container,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  /** Portal target. A dialog opened from a Radix sheet mounts inside it, so the sheet's focus trap and pointer lock include the dialog. */
  container?: DialogPrimitive.Portal.Props["container"]
}) {
  return (
    <DialogPortal container={container}>
      {/* Every level brings its own backdrop, so each dialog behind the top one dims a step further, and a click on it closes only the top one. */}
      <DialogOverlay forceRender />
      {/* Nested dialogs stack like cards: each level behind the top one sinks back and lifts a step; three back fades out. A nested one rises in from lower and drops back out. */}
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-[50vw] z-50 grid max-h-[calc(100svh-1.5rem)] min-w-0 w-[calc(100vw-1.5rem)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-x-hidden overflow-y-auto rounded-xl has-[>[data-slot=dialog-body]]:grid-rows-[auto_minmax(0,1fr)] has-[>[data-slot=dialog-footer]]:grid-rows-[auto_minmax(0,1fr)_auto] has-[>[data-slot=dialog-body]]:overflow-y-hidden bg-popover p-4 text-sm text-popover-foreground shadow-2xl ring-1 ring-foreground/10 outline-none transition-[opacity,transform,filter,scale] duration-200 [--stack:min(var(--nested-dialogs),3)] data-nested-dialog-open:scale-[calc(1_-_0.04_*_var(--stack))] data-nested-dialog-open:transform-[translateY(calc(-0.75rem_*_var(--stack)))] data-nested-dialog-open:opacity-[clamp(0,calc(3_-_var(--nested-dialogs)),1)] motion-reduce:data-nested-dialog-open:scale-100 motion-reduce:data-nested-dialog-open:transform-none data-nested:data-starting-style:transform-[translateY(1.5rem)] data-nested:starting:transform-[translateY(1.5rem)] data-nested:data-ending-style:transform-[translateY(1.5rem)] ease-out data-ending-style:duration-150 starting:opacity-0 data-starting-style:opacity-0 data-ending-style:opacity-0 starting:transform-[translateY(6px)] data-starting-style:transform-[translateY(6px)] data-ending-style:transform-[translateY(6px)] motion-reduce:transition-none motion-reduce:transform-none motion-reduce:starting:transform-none motion-reduce:data-starting-style:transform-none motion-reduce:starting:opacity-100 motion-reduce:data-starting-style:opacity-100 [&>*]:min-w-0 md:max-h-[calc(100svh-2rem)] md:w-[calc(100vw-2rem)] md:max-w-sm",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" render={<Button variant="ghost" className="absolute top-2 right-2 max-sm:top-1 max-sm:right-1 max-sm:size-10" size="icon-sm"><XIcon /><span className="sr-only">Close</span></Button>} />
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex min-w-0 flex-col gap-2", className)}
      {...props}
    />
  )
}

/** Scrolls between a pinned header and footer with an always-drawn scrollbar, so tall forms show they continue. */
function DialogBody({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <ScrollAreaPrimitive.Root
      data-slot="dialog-body"
      type="always"
      className="relative -mx-4 -my-1 min-h-0"
    >
      <ScrollAreaPrimitive.Viewport
        className={cn("size-full overscroll-contain px-4 pt-1 pb-2 [&>div]:block!", className)}
        {...props}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar className="data-vertical:w-2 [&>[data-slot=scroll-area-thumb]]:bg-muted-foreground/40" />
    </ScrollAreaPrimitive.Root>
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // Sticky so the actions stay reachable when a tall dialog scrolls (offset by the
        // dialog's padding to sit flush); the tint is mixed opaque so fields scrolling
        // underneath do not show through.
        "sticky -bottom-4 z-10 -mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-[color-mix(in_oklab,var(--muted)_50%,var(--popover))] p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline">Close</Button>} />
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "cn-font-heading text-base leading-none font-medium break-words",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground break-words *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
