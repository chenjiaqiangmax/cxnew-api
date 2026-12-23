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
import type { ModelStatusModel } from '../types'

/**
 * 状态判定规则（与后端只读数据同源，不做探测）。
 *
 * 数据来自 perf_metrics 表：每次转发结束时由 pkg/perf_metrics 采样一次，
 * 按「模型 × 分组 × 时间桶」累计真实请求数与成功数。因此这里的判断都是
 * 「窗口内观察到的结果」，不是「此刻探了一下」。
 *
 *   requestCount === 0                  → unknown      （无检测记录，不能断言好坏）
 *   1 <= requestCount < MIN_SAMPLES     → insufficient （样本不足，成功率无意义）
 *   successRate >= HEALTHY_MIN_RATE     → healthy      （可用）
 *   successRate >= DEGRADED_MIN_RATE    → degraded     （波动）
 *   其它                                → unavailable  （不可用）
 */

/**
 * 能下判断所需的最少请求数。低于这个数时，单次失败就会把成功率拉到
 * 0% 或 50%，显示成「不可用」会误导人，所以单列「样本不足」。
 */
export const MIN_SAMPLES = 3

/** 可用下限。90% 是「基本没遇到坏请求」的常用经验线。 */
export const HEALTHY_MIN_RATE = 90

/** 波动下限。50% 以下意味着失败比成功多，直接算不可用。 */
export const DEGRADED_MIN_RATE = 50

export type ModelStatusKind =
  | 'unknown'
  | 'insufficient'
  | 'healthy'
  | 'degraded'
  | 'unavailable'

export function classifyModelStatus(model: ModelStatusModel): ModelStatusKind {
  if (model.request_count === 0) {
    return 'unknown'
  }
  if (model.request_count < MIN_SAMPLES) {
    return 'insufficient'
  }
  if (model.success_rate >= HEALTHY_MIN_RATE) {
    return 'healthy'
  }
  if (model.success_rate >= DEGRADED_MIN_RATE) {
    return 'degraded'
  }
  return 'unavailable'
}

/** 状态徽章的展示文案键，键即英文原文，由调用方 t() 渲染。 */
const STATUS_LABEL_KEYS: Record<ModelStatusKind, string> = {
  unknown: 'Model Status: no record',
  insufficient: 'Model Status: low sample',
  healthy: 'Model Status: healthy',
  degraded: 'Model Status: degraded',
  unavailable: 'Model Status: unavailable',
}

export function modelStatusLabelKey(kind: ModelStatusKind): string {
  return STATUS_LABEL_KEYS[kind]
}

/** 只把 healthy、degraded、unavailable 记为「可判定」的状态。 */
export function isJudged(kind: ModelStatusKind): boolean {
  return kind === 'healthy' || kind === 'degraded' || kind === 'unavailable'
}
