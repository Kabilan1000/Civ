/** World sizes a new world can have (V2: big worlds, with rival tribes). New games start Large. */
export const WORLD_SIZES = {
  small: { label: 'Small island', width: 36, height: 24, rivals: 0 },
  large: { label: 'Large world', width: 72, height: 48, rivals: 2 },
  huge: { label: 'Huge world', width: 96, height: 64, rivals: 3 },
} as const
export type WorldSize = keyof typeof WORLD_SIZES
export const DEFAULT_WORLD_SIZE: WorldSize = 'large'
