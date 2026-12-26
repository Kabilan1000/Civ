/** A phone or tablet: no hover, so no keyboard to speak of (read once; a device doesn't change mid-game). */
export const TOUCH: boolean = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches
