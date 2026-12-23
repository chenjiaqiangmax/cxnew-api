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
import { api } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'

import type { ModelStatusData, ModelStatusResponse } from './types'

/**
 * 读取「分组 × 模型」状态（只读，不触发探测）。
 *
 * @param hours 统计窗口，后端限制在 1–168，越界回落 24。
 * @param signal 用于请求被新一次刷新取代时取消。
 */
export async function getModelStatus(
  hours: number,
  signal?: AbortSignal
): Promise<ModelStatusData> {
  const response = await api.get<ModelStatusResponse>('/api/user/model-status', {
    params: { hours },
    signal,
    disableDuplicate: true,
  })
  const data = requireServerSuccess(response.data).data
  if (!data) {
    throw new Error('model-status response has no data')
  }
  return data
}
