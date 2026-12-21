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
import type { PricingModel } from '@/features/pricing/types'

export type PlazaViewMode = 'price' | 'perf'

export type PlazaModel = PricingModel & {
  vendor: string
  groups: string[]
}

/** Per-channel performance entry, when the backend includes channel details. */
export type PlazaPerfChannel = {
  channel_id?: number
  id?: number
  channel_name?: string
  name?: string
  avg_ttft_ms?: number | null
  ttft_ms?: number | null
  avg_latency_ms?: number | null
  success_rate?: number | null
  avg_tps?: number | null
}

export type PlazaPerfGroup = {
  group?: string
  group_name?: string
  avg_ttft_ms?: number | null
  ttft_ms?: number | null
  avg_latency_ms?: number | null
  success_rate?: number | null
  avg_tps?: number | null
  request_count?: number | null
  channels?: PlazaPerfChannel[]
}

export type PlazaPerfModel = {
  model_name: string
  success_rate?: number | null
  avg_ttft_ms?: number | null
  ttft_ms?: number | null
  avg_latency_ms?: number | null
  avg_tps?: number | null
  request_count?: number | null
  groups?: PlazaPerfGroup[] | Record<string, PlazaPerfGroup>
  channels?: PlazaPerfChannel[] | null
}

export type PlazaPerfMap = Record<string, PlazaPerfModel>

export type PlazaPerfValue = {
  success_rate: number | null
  avg_ttft_ms: number | null
  avg_latency_ms: number | null
  avg_tps: number | null
  request_count: number | null
  channels: PlazaPerfChannel[] | null
  scoped: 'group' | 'site'
}
