import type { ReactElement, ReactNode } from "react";
import {
  Dialog as DialogPrimitive,
  Select as SelectPrimitive,
  Switch as SwitchPrimitive,
  Tooltip as TooltipPrimitive,
} from "radix-ui";

/*
 * Controls built on Radix UI (the same library as 4mple Keeb Studio): the
 * behaviour (keyboard, focus, Esc, placement at the screen's edges) comes from
 * Radix, the look from App.css ("Controls" section).
 */

export type Choice = { value: string; label: ReactNode; disabled?: boolean };
export type ChoiceGroup = { group: string; options: Choice[] };

// Radix keeps "" for "nothing chosen", so an empty value travels as this.
const EMPTY = "\u0000";
const encode = (v: string) => (v === "" ? EMPTY : v);
const decode = (v: string) => (v === EMPTY ? "" : v);

/** A select: id is for a <label htmlFor>, items are options or groups of them. */
export function Select({
  id,
  value,
  items,
  disabled,
  label,
  onChange,
}: {
  id?: string;
  value: string;
  items: (Choice | ChoiceGroup)[];
  disabled?: boolean;
  label?: string;
  onChange: (value: string) => void;
}) {
  const item = (c: Choice) => (
    <SelectPrimitive.Item
      key={c.value}
      value={encode(c.value)}
      disabled={c.disabled}
      className="select-item"
    >
      <SelectPrimitive.ItemText>{c.label}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="select-check">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path
            d="M2.5 6.2l2.3 2.3 4.7-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
  return (
    <SelectPrimitive.Root
      value={encode(value)}
      disabled={disabled}
      onValueChange={(v) => onChange(decode(v))}
    >
      <SelectPrimitive.Trigger id={id} aria-label={label} className="select">
        <SelectPrimitive.Value />
        <SelectPrimitive.Icon className="select-arrow">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path
              d="M2 3.5l3 3 3-3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          className="select-content"
          position="popper"
          sideOffset={4}
          collisionPadding={8}
        >
          <SelectPrimitive.Viewport className="select-viewport">
            {items.map((x) =>
              "group" in x
                ? x.options.length > 0 && (
                    <SelectPrimitive.Group key={x.group}>
                      <SelectPrimitive.Label className="select-label">
                        {x.group}
                      </SelectPrimitive.Label>
                      {x.options.map(item)}
                    </SelectPrimitive.Group>
                  )
                : item(x)
            )}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/** On/off switch. */
export function Switch({
  id,
  checked,
  disabled,
  onChange,
}: {
  id?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <SwitchPrimitive.Root
      id={id}
      checked={checked}
      disabled={disabled}
      onCheckedChange={onChange}
      className="switch"
    >
      <SwitchPrimitive.Thumb className="switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

/** A modal dialog: focus kept inside, Esc and a click outside call onClose. */
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className="dialog"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** A tooltip on one element (instead of the browser's title). It brings its own provider, so it works anywhere. */
export function Tip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <TooltipPrimitive.Provider delayDuration={300}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            className="tooltip"
            sideOffset={6}
            collisionPadding={8}
          >
            {label}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
