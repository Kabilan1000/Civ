// Keyboard shortcuts (UI only).
//   Space  play / pause        1 / 2 / 3 / 4  speed 1x / 3x / 10x / 100x
//   Escape close the topmost dialog (handled by Modal), otherwise stop following, then deselect
//   F      follow the selected citizen (or stop following)
// Shortcuts never fire while typing in a text field, with a modifier key held
// (browser/OS shortcuts keep working), or — for Space — while a button, link
// or other control has keyboard focus (Space activates that control instead;
// a control only clicked with the mouse doesn't keep Space from pausing).

export type ShortcutAction = 'togglePause' | 'speed1' | 'speed3' | 'speed10' | 'speed100' | 'deselect' | 'follow'

export interface KeyInfo {
  key: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  /** Tag name of the focused element (event.target), upper case. */
  targetTag?: string
  targetEditable?: boolean
  /** ARIA role of the focused element, if any. */
  targetRole?: string | null
  /** A modal dialog is open (Escape belongs to it). */
  dialogOpen?: boolean
  /** The focused control shows keyboard focus (:focus-visible). A button merely clicked with the mouse does not. */
  targetFocusVisible?: boolean
}

const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const CONTROL_TAGS = new Set(['BUTTON', 'A', 'SUMMARY'])
const CONTROL_ROLES = new Set(['button', 'tab', 'link', 'checkbox', 'switch', 'menuitem', 'option'])

export function shortcutFor(k: KeyInfo): ShortcutAction | null {
  if (k.ctrlKey || k.metaKey || k.altKey) return null
  if (k.targetEditable || (k.targetTag && TYPING_TAGS.has(k.targetTag))) return null
  if (k.key === 'Escape') return k.dialogOpen ? null : 'deselect'
  if (k.dialogOpen) return null
  if (k.key === ' ' || k.key === 'Spacebar') {
    const onControl = (k.targetTag && CONTROL_TAGS.has(k.targetTag)) || (k.targetRole && CONTROL_ROLES.has(k.targetRole))
    // Space presses a control reached by keyboard; after a mouse click it still pauses (a playtest: "Space didn't pause").
    return onControl && k.targetFocusVisible !== false ? null : 'togglePause'
  }
  if (k.key === '1') return 'speed1'
  if (k.key === '2') return 'speed3'
  if (k.key === '3') return 'speed10'
  if (k.key === '4') return 'speed100'
  if (k.key === 'f' || k.key === 'F') return 'follow'
  return null
}
