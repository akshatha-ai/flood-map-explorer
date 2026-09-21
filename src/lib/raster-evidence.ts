import type { ProductKey } from '../types'
import colors from '../../scripts/data/viirs-colors.json'

export function classLabel(
  product: ProductKey,
  value: number | null,
  encoding?: string,
): string {
  if (value === null || value === 255 || !Number.isFinite(value))
    return 'No observation'
  if (product === 'sar' && encoding === 'siena-rgb-flood-2' && value === 2)
    return 'Observed flood'
  if (product === 'sar')
    return (
      (
        {
          0: 'Background / unclassified',
          1: 'Reference water',
          2: 'Other water class',
          3: 'Observed flood',
          4: 'Other provider class',
        } as Record<number, string>
      )[value] ?? `Unclassified (${value})`
    )
  if (value > 100 && value <= 200)
    return `Flood water · ${value - 100}% fraction`
  return (
    (
      {
        0: 'No observation',
        1: 'No observation',
        15: 'Open water · fraction unavailable',
        16: 'Dry land',
        17: 'Dry land',
        20: 'Snow cover',
        27: 'River/lake ice',
        30: 'Cloud cover',
        38: 'Mixed or melting ice',
        50: 'Cloud or terrain shadow',
        99: 'Normal open water',
        100: 'Dry land / zero flood fraction',
      } as Record<number, string>
    )[value] ?? `Unclassified (${value})`
  )
}
export function classColor(
  product: ProductKey,
  value: number,
  encoding?: string,
): number[] {
  if (product === 'sar')
    return value === 1
      ? [37, 93, 245, 125]
      : value === (encoding === 'siena-rgb-flood-2' ? 2 : 3)
        ? [255, 58, 78, 255]
        : [0, 0, 0, 0]
  return [15, 20, 27, 30, 38, 50, 99].includes(value) ||
    (value > 100 && value <= 200)
    ? (colors as Record<number, number[]>)[value]
    : [0, 0, 0, 0]
}
export function evidenceStatus(
  product: ProductKey,
  value: number | null,
  encoding?: string,
) {
  if (
    value === null ||
    value === 255 ||
    value === 0 ||
    (product === 'viirs' && value === 1)
  )
    return 'missing'
  if (product === 'viirs' && [20, 27, 30, 38, 50].includes(value))
    return 'obscured'
  if (
    product === 'sar' &&
    ![1, encoding === 'siena-rgb-flood-2' ? 2 : 3].includes(value)
  )
    return 'unclassified'
  if (
    product === 'viirs' &&
    ![15, 16, 17, 99, 100].includes(value) &&
    !(value > 100 && value <= 200)
  )
    return 'unclassified'
  return 'observed'
}
