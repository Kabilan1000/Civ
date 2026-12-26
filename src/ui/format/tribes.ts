/** Rival tribe colours for the UI; the same values as the renderer's (render/palette.ts TRIBE_COLORS). */
const TRIBE_CSS = ['#b07ae8', '#3fc1b0', '#ff7eb6']
export const tribeColorCss = (tribe: number): string => TRIBE_CSS[(tribe - 1) % TRIBE_CSS.length]!
