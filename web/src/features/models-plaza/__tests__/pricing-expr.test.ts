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
import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'

import type { PricingModel } from '@/features/pricing/types'

import { callText, condCell, modelConds } from '../lib/pricing-expr'

const t = ((key: string, opts?: Record<string, unknown>) => {
  if (!opts) return key
  return key.replaceAll(/\{\{(\w+)\}\}/g, (_, name) =>
    String(opts[name] ?? `{{${name}}}`)
  )
}) as TFunction

function pricing(overrides: Partial<PricingModel> = {}): PricingModel {
  return {
    id: 1,
    model_name: 'demo-model',
    quota_type: 0,
    model_ratio: 2,
    completion_ratio: 3,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
    ...overrides,
  }
}

describe('modelConds', () => {
  it('builds the standard token condition from model_ratio and completion_ratio', () => {
    const conds = modelConds(pricing(), t)
    expect(conds).toHaveLength(1)
    expect(conds[0]).toMatchObject({
      label: 'Standard price',
      cls: 'base',
      kind: 'token',
      in: 4,
      out: 12,
    })
    const cell = condCell(conds[0], 2, t)
    expect(cell).toMatchObject({ in: 8, out: 24, hasCache: false })
  })

  it('builds a per-request condition for quota_type 1', () => {
    const conds = modelConds(
      pricing({ quota_type: 1, model_price: 0.02 }),
      t
    )
    expect(conds).toHaveLength(1)
    expect(conds[0]).toMatchObject({
      label: 'Per request',
      cls: 'call',
      kind: 'call',
      fixed: 0.02,
    })
  })

  it('orders tiered branches as base, time slot, then input threshold', () => {
    const conds = modelConds(
      pricing({
        billing_mode: 'tiered_expr',
        billing_expr:
          'weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 18 ? tier("base", p * 1 + c * 2) : p >= 1000 ? tier("long", p * 0.5 + c * 1) : tier("base", p * 2 + c * 4)',
      }),
      t
    )
    expect(conds.map((c) => c.label)).toEqual([
      'Other cases',
      'Time slot Workday 09:00–18:00',
      'Input ≥ 1K',
    ])
    expect(conds.map((c) => c.cls)).toEqual(['base', 'time', 'threshold'])
  })

  it('applies time multipliers as a separate condition after the standard price', () => {
    const conds = modelConds(
      pricing({
        billing_mode: 'tiered_expr',
        billing_expr:
          '(weekday("Asia/Shanghai") >= 1 && weekday("Asia/Shanghai") <= 5 && hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 18 ? 0.5 : 1) * tier("base", p * 2 + c * 8)',
      }),
      t
    )
    expect(conds.map((c) => c.label)).toEqual([
      'Standard price',
      'Time slot Workday 09:00–18:00',
    ])
    expect(conds[1].mult).toBe(0.5)
    expect(conds[1].in).toBe(1)
    const cell = condCell(conds[1], 2, t)
    expect(cell.in).toBe(2)
    expect(cell.out).toBe(8)
  })

  it('formats per-unit call prices with group multiplier and unit labels', () => {
    const conds = modelConds(
      pricing({
        billing_mode: 'tiered_expr',
        billing_expr:
          'tier("base", fixed(0.1) + u("image_count") * 0.05)',
      }),
      t
    )
    expect(conds[0].kind).toBe('call')
    expect(callText(conds[0], 2, t)).toBe('$0.2 + $0.1 / image')
    const cell = condCell(conds[0], 2, t)
    expect(cell.unit).toBe('image')
    expect(cell.unitPrice).toBe(0.1)
  })

  it('turns tier names into specification tabs and keeps cache prices', () => {
    const conds = modelConds(
      pricing({
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("base", p * 1 + c * 2 + cr * 0.1) * tier("4K", p * 2 + c * 4)',
      }),
      t
    )
    expect(conds.map((c) => c.label)).toEqual(['Standard price', '4K'])
    const cell = condCell(conds[0], 1, t)
    expect(cell.hasCache).toBe(true)
    expect(cell.cR).toBeCloseTo(0.1)
  })
})
