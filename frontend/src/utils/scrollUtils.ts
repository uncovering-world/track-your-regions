/**
 * Scroll so that `element` is vertically centered in `container`.
 */
export function scrollToCenter(container: HTMLElement, element: HTMLElement): void {
  const elementRect = element.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const elementRelativeTop = elementRect.top - containerRect.top + container.scrollTop;
  const scrollTarget = elementRelativeTop - container.clientHeight / 2 + element.offsetHeight / 2;

  container.scrollTo({ top: Math.max(0, scrollTarget), behavior: 'smooth' });
}
