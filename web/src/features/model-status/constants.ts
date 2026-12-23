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

/** 时间窗选项，值是传给接口的 hours。 */
export const WINDOW_OPTIONS = [
  { hours: 1, labelKey: 'Model Status: last 1 hour' },
  { hours: 6, labelKey: 'Model Status: last 6 hours' },
  { hours: 24, labelKey: 'Model Status: last 24 hours' },
] as const

export const DEFAULT_WINDOW_HOURS = 24

/**
 * 自动刷新间隔（毫秒）。0 表示关闭。
 *
 * 只影响前端读取数据库的频率：perf_metrics 本身按小时桶聚合、每 5 分钟
 * 才落库一次，所以短于 1 分钟的重读不会带来更多信息。
 */
export const AUTO_REFRESH_OPTIONS = [
  { ms: 0, labelKey: 'Model Status: off' },
  { ms: 30_000, labelKey: 'Model Status: every 30s' },
  { ms: 60_000, labelKey: 'Model Status: every 60s' },
  { ms: 300_000, labelKey: 'Model Status: every 5 min' },
] as const

/**
 * 默认自动刷新间隔：60 秒。
 *
 * 取值依据是上游数据的产出节奏，不是随手拍的：perf_metrics 按小时桶累计，
 * 内存计数由 flush_interval（默认 5 分钟）刷进库。60 秒已经比数据真正变化的
 * 频率快，再短只是空转；同时它足够短，让用户点开页面后不用等就知道自己看到的是
 * 近一分钟内的读数。要更实时只能缩短服务端 flush_interval，改这里没用。
 */
export const DEFAULT_AUTO_REFRESH_MS = 60_000

// 服务端给没有元数据的模型归到这个供应商名下，界面按当前语言显示。
export const UNASSIGNED_VENDOR = 'Unassigned vendor'

/** 筛选下拉里「全部」那一项的哨兵值。 */
export const ALL_GROUPS_VALUE = '__all__'

/** 时间窗当前值对应的文案键；未知值回落到「近 24 小时」，与后端默认窗口一致。 */
export function windowLabelKey(hours: number): string {
  const match = WINDOW_OPTIONS.find((option) => option.hours === hours)
  if (match) {
    return match.labelKey
  }
  return 'Model Status: last 24 hours'
}

/** 自动刷新当前值对应的文案键；未知值回落到「关闭」。 */
export function autoRefreshLabelKey(ms: number): string {
  const match = AUTO_REFRESH_OPTIONS.find((option) => option.ms === ms)
  if (match) {
    return match.labelKey
  }
  return 'Model Status: off'
}
