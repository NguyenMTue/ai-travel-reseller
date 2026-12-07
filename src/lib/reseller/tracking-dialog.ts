/**
 * Returns true when a click on a modal <dialog> occurred directly on its backdrop
 * rather than inside its inner body container or after dragging out from inside.
 */
export function shouldCloseOnBackdropClick(params: {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
  startedInsideBody: boolean;
}): boolean {
  return (
    !params.startedInsideBody &&
    params.target !== null &&
    params.target === params.currentTarget
  );
}
