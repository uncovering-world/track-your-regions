/**
 * A ref for a heading that replaces what a person has just used, with
 * `tabIndex={-1}`: it takes the focus the pressed button leaves with it, so a
 * screen reader reads the heading out. It runs as the element mounts, so a
 * heading whose words alone change needs a `key` of them.
 */
export const takeFocus = (element: HTMLElement | null): void => { element?.focus(); };
