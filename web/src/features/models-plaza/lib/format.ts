/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { formatBillingCurrencyFromUSD } from '@/lib/currency'

/** Matches the standalone model plaza's money formatting: $0, four digits below 0.01, otherwise two. */
export function formatPlazaMoney(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  if (value === 0) {
    return formatBillingCurrencyFromUSD(0, {
      digitsLarge: 0,
      digitsSmall: 0,
      abbreviate: false,
    })
  }
  if (Math.abs(value) < 0.01) {
    return formatBillingCurrencyFromUSD(value, {
      digitsLarge: 4,
      digitsSmall: 4,
      abbreviate: false,
    })
  }
  return formatBillingCurrencyFromUSD(value, {
    digitsLarge: 2,
    digitsSmall: 2,
    abbreviate: false,
  })
}

/** Success-rate text: two decimals, or an em dash when the metric is unavailable. */
export function formatPlazaRate(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  return `${Number(value).toFixed(2)}%`
}

/** Tailwind text tone for a success rate, mirroring the standalone plaza thresholds. */
export function plazaRateClassName(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(Number(value))) {
    return 'text-muted-foreground'
  }
  const rate = Number(value)
  if (rate >= 99) return 'text-emerald-600 dark:text-emerald-400'
  if (rate >= 95) return ''
  return 'text-amber-600 dark:text-amber-400'
}

/** Latency text: seconds above 1s, milliseconds below, or an em dash when unknown. */
export function formatPlazaMs(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return '—'
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  return `${Math.round(ms)}ms`
}

/** Tokens-per-second text, optionally without the unit suffix for compact table rows. */
export function formatPlazaTps(
  tps: number | null | undefined,
  compact = false
): string {
  if (!tps || tps <= 0) return '—'
  return `${Number(tps).toFixed(1)}${compact ? '' : ' tok/s'}`
}

/** Group multiplier rendered like ×1.25 (three decimals at most). */
export function formatPlazaRatio(ratio: number): string {
  return `×${Math.round(ratio * 1000) / 1000}`
}
