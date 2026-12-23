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
import { describe, expect, it } from 'vitest'

import {
  classifyModelStatus,
  isJudged,
  MIN_SAMPLES,
  modelStatusLabelKey,
} from '../lib/status'
import type { ModelStatusModel } from '../types'

function model(overrides: Partial<ModelStatusModel>): ModelStatusModel {
  return {
    model: 'test-model',
    request_count: 0,
    success_count: 0,
    success_rate: 0,
    avg_latency_ms: 0,
    avg_ttft_ms: 0,
    avg_tps: 0,
    last_bucket_ts: 0,
    ...overrides,
  }
}

describe('classifyModelStatus', () => {
  it('无任何调用记录时判为 unknown，而不是 0% 成功率的不可用', () => {
    expect(classifyModelStatus(model({ request_count: 0 }))).toBe('unknown')
  })

  it('请求数低于最小样本量时判为 insufficient，哪怕成功率是 0%', () => {
    expect(
      classifyModelStatus(
        model({ request_count: MIN_SAMPLES - 1, success_count: 0, success_rate: 0 })
      )
    ).toBe('insufficient')
  })

  it('样本充足且成功率不低于 90% 时判为 healthy', () => {
    expect(
      classifyModelStatus(
        model({ request_count: 10, success_count: 9, success_rate: 90 })
      )
    ).toBe('healthy')
  })

  it('成功率在 50% 与 90% 之间时判为 degraded', () => {
    expect(
      classifyModelStatus(
        model({ request_count: 10, success_count: 7, success_rate: 70 })
      )
    ).toBe('degraded')
    expect(
      classifyModelStatus(
        model({ request_count: 10, success_count: 5, success_rate: 50 })
      )
    ).toBe('degraded')
  })

  it('成功率低于 50% 时判为 unavailable', () => {
    expect(
      classifyModelStatus(
        model({ request_count: 10, success_count: 4, success_rate: 40 })
      )
    ).toBe('unavailable')
  })
})

describe('isJudged', () => {
  it('unknown 与 insufficient 不算已判定', () => {
    expect(isJudged('unknown')).toBe(false)
    expect(isJudged('insufficient')).toBe(false)
  })

  it('healthy / degraded / unavailable 算已判定', () => {
    expect(isJudged('healthy')).toBe(true)
    expect(isJudged('degraded')).toBe(true)
    expect(isJudged('unavailable')).toBe(true)
  })
})

describe('modelStatusLabelKey', () => {
  it('每种状态都有自己的 i18n 键，不共用', () => {
    const keys = [
      modelStatusLabelKey('healthy'),
      modelStatusLabelKey('degraded'),
      modelStatusLabelKey('unavailable'),
      modelStatusLabelKey('insufficient'),
      modelStatusLabelKey('unknown'),
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })
})
