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
import { ChevronLeft, ChevronRight, Receipt } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota, formatTimestamp } from '@/lib/format'

import { useAffiliateTransfers } from '../../hooks/use-affiliate-transfers'

interface AffiliateTransfersDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Shows the caller's one-click affiliate-quota transfer ledger. The query is
 * enabled only while open, so each opening refreshes the latest pages.
 */
export function AffiliateTransfersDialog(props: AffiliateTransfersDialogProps) {
  const { t } = useTranslation()
  const {
    records,
    total,
    page,
    pageSize,
    loading,
    error,
    handlePageChange,
    refresh,
  } = useAffiliateTransfers({ open: props.open })

  const totalPages = Math.ceil(total / pageSize)

  let body: ReactNode
  if (loading) {
    body = (
      <div className='space-y-3'>
        {['first', 'second', 'third'].map((placeholder) => (
          <div key={placeholder} className='rounded-lg border p-3 sm:p-4'>
            <div className='flex items-start justify-between gap-2'>
              <div className='flex-1 space-y-2'>
                <Skeleton className='h-4 w-40' />
                <Skeleton className='h-3 w-28' />
              </div>
              <Skeleton className='h-4 w-20' />
            </div>
          </div>
        ))}
      </div>
    )
  } else if (error) {
    body = (
      <ErrorState
        className='min-h-40 py-6'
        title={t('Failed to load transfer records')}
        description={error}
        onRetry={refresh}
      />
    )
  } else if (records.length === 0) {
    body = (
      <EmptyState
        icon={Receipt}
        className='min-h-40 py-6'
        title={t('No transfer records yet')}
      />
    )
  } else {
    body = (
      <div className='max-h-[min(54vh,520px)] space-y-3 overflow-y-auto pr-1'>
        {records.map((record) => (
          <div key={record.id} className='rounded-lg border p-3 sm:p-4'>
            <div className='flex items-start justify-between gap-2'>
              <div className='text-muted-foreground text-xs'>
                {formatTimestamp(record.created_at)}
              </div>
              <div className='text-sm font-semibold tabular-nums'>
                {formatQuota(record.quota)}
              </div>
            </div>
            <div className='text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs'>
              <span>
                {t('Available Rewards')}: {formatQuota(record.aff_quota_after)}
              </span>
              <span>
                {t('Balance')}: {formatQuota(record.balance_after)}
              </span>
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Transfer records')}
      description={t(
        'Referral rewards transferred from your available balance to your wallet.'
      )}
      contentClassName='flex max-h-(--dialog-available-height) flex-col max-sm:w-[calc(100vw-1.5rem)] sm:max-w-2xl'
      contentHeight='auto'
      bodyClassName='space-y-3'
    >
      <div className='min-h-0 space-y-3'>
        {body}

        {!loading && !error && records.length > 0 && (
          <div className='flex flex-col items-center gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between'>
            <div className='text-muted-foreground text-xs sm:text-sm'>
              {t('Showing')} {(page - 1) * pageSize + 1}-
              {Math.min(page * pageSize, total)} {t('of')} {total}
            </div>
            <div className='flex items-center gap-2'>
              <Button
                variant='outline'
                size='sm'
                onClick={() => handlePageChange(page - 1)}
                disabled={page <= 1}
                className='h-8 w-8 p-0'
              >
                <ChevronLeft className='h-4 w-4' />
              </Button>
              <div className='text-muted-foreground flex items-center gap-1 text-sm'>
                <span className='font-medium'>{page}</span>
                <span>/</span>
                <span>{totalPages}</span>
              </div>
              <Button
                variant='outline'
                size='sm'
                onClick={() => handlePageChange(page + 1)}
                disabled={page >= totalPages}
                className='h-8 w-8 p-0'
              >
                <ChevronRight className='h-4 w-4' />
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
