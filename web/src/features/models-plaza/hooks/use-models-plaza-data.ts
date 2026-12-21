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
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { getPerfMetricsSummary } from '@/features/performance-metrics/api'
import type { PerfSummaryAllData } from '@/features/performance-metrics/types'
import { getPricing } from '@/features/pricing/api'
import type { PricingData } from '@/features/pricing/types'
import { useStatus } from '@/hooks/use-status'
import { requireServerSuccess } from '@/lib/server-error-message'

import type { PlazaPerfModel } from '../types'

/**
 * Loads pricing and the 24-hour performance summary for the model plaza.
 * Both queries disable the global error toast so the page presents its own
 * failure state with a retry action.
 */
export function useModelsPlazaData() {
  const { status } = useStatus()

  const pricingQuery = useQuery({
    queryKey: ['pricing'],
    queryFn: async () => requireServerSuccess(await getPricing()),
    staleTime: 5 * 60 * 1000,
    meta: { errorToast: false },
  })

  const perfQuery = useQuery({
    queryKey: ['models-plaza', 'perf-summary', 24],
    queryFn: async () =>
      requireServerSuccess(await getPerfMetricsSummary(24)),
    staleTime: 60 * 1000,
    meta: { errorToast: false },
  })

  const priceRate = useMemo(
    () => Math.max((status?.price as number | undefined) ?? 1, 0.001),
    [status?.price]
  )
  const usdExchangeRate = useMemo(
    () =>
      Math.max(
        (status?.usd_exchange_rate as number | undefined) ?? priceRate,
        0.001
      ),
    [status?.usd_exchange_rate, priceRate]
  )

  const perfModels = useMemo<PlazaPerfModel[]>(() => {
    const summary = perfQuery.data as PerfSummaryAllData | undefined
    const models = summary?.data?.models ?? []
    return models as unknown as PlazaPerfModel[]
  }, [perfQuery.data])

  return {
    pricing: pricingQuery.data as PricingData | undefined,
    isLoading: pricingQuery.isLoading,
    isFetching: pricingQuery.isFetching,
    error: pricingQuery.error,
    refetch: pricingQuery.refetch,
    perfModels,
    perfError: perfQuery.error,
    perfRefetch: perfQuery.refetch,
    priceRate,
    usdExchangeRate,
  }
}
