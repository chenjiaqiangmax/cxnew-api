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
import i18next from 'i18next'
import { useState } from 'react'

import {
  createServerError,
  getServerErrorMessage,
  requireServerSuccess,
} from '@/lib/server-error-message'

import { getAffiliateTransfers, isApiSuccess } from '../api'

// ============================================================================
// Affiliate Transfer History Hook
// ============================================================================

/** Prefix shared by every page query so a transfer can invalidate the ledger. */
export const AFFILIATE_TRANSFERS_QUERY_KEY = [
  'wallet',
  'affiliate-transfers',
] as const

interface UseAffiliateTransfersOptions {
  /** Only fetch while the ledger dialog is open; stale data refetches on reopen. */
  open?: boolean
  /** Initial page number */
  initialPage?: number
  /** Initial page size */
  initialPageSize?: number
}

export function useAffiliateTransfers(
  options: UseAffiliateTransfersOptions = {}
) {
  const { open = true, initialPage = 1, initialPageSize = 10 } = options
  const [page, setPage] = useState(initialPage)
  const pageSize = initialPageSize

  const query = useQuery({
    queryKey: [...AFFILIATE_TRANSFERS_QUERY_KEY, page, pageSize],
    queryFn: async () => {
      const response = requireServerSuccess(
        await getAffiliateTransfers(page, pageSize)
      )
      if (!isApiSuccess(response) || !response.data) {
        throw createServerError(
          response,
          i18next.t('Failed to load transfer records')
        )
      }
      return {
        items: response.data.items ?? [],
        total: response.data.total ?? 0,
      }
    },
    enabled: open,
    staleTime: 0,
    retry: false,
  })

  const error = query.isError
    ? getServerErrorMessage(
        query.error,
        i18next.t('Failed to load transfer records')
      )
    : null

  return {
    records: query.data?.items ?? [],
    total: query.data?.total ?? 0,
    page,
    pageSize,
    loading: open && (query.isPending || query.isFetching),
    error,
    handlePageChange: setPage,
    refresh: () => {
      void query.refetch()
    },
  }
}
