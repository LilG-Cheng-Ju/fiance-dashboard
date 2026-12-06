/** Return true while a keyboard event belongs to an active CJK IME composition session. */
export function isImeComposing(event: KeyboardEvent): boolean {
  // Check legacy keyCode === 229 because Safari/WebKit may fire keydown after compositionend.
  return event.isComposing || event.keyCode === 229;
}
