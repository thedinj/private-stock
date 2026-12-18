/**
 * Whether a menu, a list of suggestions or a dialog is on screen, so that Escape is closing it
 * rather than leaving the viewer. Shown ones only: Mantine keeps every tag box's list of
 * suggestions in the page, hidden, so merely finding one says nothing.
 */
export const popupShowing = (): boolean =>
    Array.from(document.querySelectorAll('[role="dialog"], [role="menu"], [role="listbox"]')).some(
        (element) => element.getClientRects().length > 0
    );
