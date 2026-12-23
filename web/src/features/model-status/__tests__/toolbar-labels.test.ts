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

import { autoRefreshLabelKey, windowLabelKey } from '../constants'

describe('windowLabelKey', () => {
  it('已知的时间窗返回对应文案键，而不是原始数字', () => {
    expect(windowLabelKey(1)).toBe('Model Status: last 1 hour')
    expect(windowLabelKey(6)).toBe('Model Status: last 6 hours')
    expect(windowLabelKey(24)).toBe('Model Status: last 24 hours')
  })

  it('未知的时间窗回落到 24 小时，与后端默认窗口一致', () => {
    expect(windowLabelKey(48)).toBe('Model Status: last 24 hours')
  })
})

describe('autoRefreshLabelKey', () => {
  it('已知的间隔返回对应文案键', () => {
    expect(autoRefreshLabelKey(0)).toBe('Model Status: off')
    expect(autoRefreshLabelKey(30_000)).toBe('Model Status: every 30s')
    expect(autoRefreshLabelKey(60_000)).toBe('Model Status: every 60s')
    expect(autoRefreshLabelKey(300_000)).toBe('Model Status: every 5 min')
  })

  it('未知的间隔回落到「关闭」，不会显示裸数字', () => {
    expect(autoRefreshLabelKey(12_345)).toBe('Model Status: off')
  })
})
