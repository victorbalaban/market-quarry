"use client"

import * as React from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import type { VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Toggle, toggleVariants } from "@/components/ui/toggle"

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & { isSingle?: boolean }
>({
  size: "default",
  variant: "default",
  isSingle: false,
})

function ToggleGroup<Value extends string>({
  className,
  variant = "default",
  size = "default",
  children,
  ...props
}: ToggleGroupPrimitive.Props<Value> & VariantProps<typeof toggleVariants>) {
  const isSingle = !props.multiple
  const groupRef = React.useRef<HTMLDivElement | null>(null)
  const [indicator, setIndicator] = React.useState<{
    left: number
    top: number
    width: number
    height: number
    visible: boolean
  }>({ left: 0, top: 0, width: 0, height: 0, visible: false })

  const updateIndicator = React.useCallback(() => {
    const root = groupRef.current
    if (!root || !isSingle) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }
    const active = root.querySelector<HTMLElement>(
      '[data-slot="toggle-group-item"][data-pressed], [data-slot="toggle-group-item"][aria-pressed="true"]'
    )
    if (!active) {
      setIndicator((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }
    setIndicator({
      left: active.offsetLeft,
      top: active.offsetTop,
      width: active.offsetWidth,
      height: active.offsetHeight,
      visible: true,
    })
  }, [isSingle])

  React.useLayoutEffect(() => {
    updateIndicator()
  }, [updateIndicator, props.value, children])

  React.useEffect(() => {
    const root = groupRef.current
    if (!root || !isSingle || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => updateIndicator())
    observer.observe(root)
    return () => observer.disconnect()
  }, [isSingle, updateIndicator])

  return (
    <ToggleGroupPrimitive
      ref={groupRef}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      className={cn(
        "group/toggle-group relative inline-flex w-fit items-center gap-0.5 rounded-lg border border-border bg-muted/60 p-[3px]",
        className
      )}
      {...props}
    >
      {isSingle && indicator.visible ? (
        <span
          aria-hidden="true"
          data-slot="toggle-group-indicator"
          className="pointer-events-none absolute top-0 left-0 z-0 rounded-md bg-primary shadow-xs transition-[transform,width,height] duration-200 ease-out"
          style={{
            width: indicator.width,
            height: indicator.height,
            transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
          }}
        />
      ) : null}
      <ToggleGroupContext.Provider value={{ variant, size, isSingle }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof Toggle>) {
  const context = React.useContext(ToggleGroupContext)

  return (
    <Toggle
      data-slot="toggle-group-item"
      variant={variant ?? context.variant}
      size={size ?? context.size}
      className={cn(
        "relative z-10 rounded-md",
        className,
        context.isSingle &&
          "aria-pressed:bg-transparent data-pressed:bg-transparent data-pressed:shadow-none"
      )}
      {...props}
    >
      {children}
    </Toggle>
  )
}

export { ToggleGroup, ToggleGroupItem }
