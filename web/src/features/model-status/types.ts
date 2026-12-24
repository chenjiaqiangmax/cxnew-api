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

/** One model inside a group, as the server aggregates it over the window. */
export type ModelStatusModel = {
  model: string
  request_count: number
  success_count: number
  /** Percentage (0-100), rounded to two decimals. 0 when there is no traffic. */
  success_rate: number
  avg_latency_ms: number
  avg_ttft_ms: number
  /** Output speed from perf_metrics (output_tokens / generation_ms), 0 when unavailable. */
  avg_tps: number
  /**
   * Start of the newest hourly bucket with traffic, 0 when the window has no
   * record. Bucket granularity is why the UI shows "MM-DD HH:00" rather than a
   * precise moment.
   */
  last_bucket_ts: number
}

export type ModelStatusGroup = {
  group: string
  /** 分组倍率，与模型广场同一口径；当前用户分组有专属覆盖时取覆盖值。 */
  group_ratio: number
  /** Group-level output speed derived from the same perf_metrics rows. */
  avg_tps: number
  /** Empty means the group exists but has no enabled model. */
  models: ModelStatusModel[]
}

/**
 * 最外层：供应商 → 分组 → 模型，与模型广场同一层级口径。
 * 没有配置元数据或元数据没绑定供应商的模型，落在服务端的「未标注供应商」下。
 */
export type ModelStatusVendor = {
  vendor: string
  groups: ModelStatusGroup[]
}

export type ModelStatusData = {
  window_start: number
  window_end: number
  generated_at: number
  /** False when perf_metrics sampling is switched off server-side. */
  metrics_enabled: boolean
  vendors: ModelStatusVendor[]
}

export type ModelStatusResponse = {
  success: boolean
  message?: string
  data?: ModelStatusData
}
