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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  ColumnDef,
  ColumnFiltersState,
  PaginationState,
} from '@tanstack/react-table'
import { Download, Eye, XCircle } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { DataTablePage, useDataTable } from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatTimestamp } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  cancelUserInvoice,
  downloadUserInvoiceFile,
  getUserInvoices,
} from '../api'
import {
  getInvoiceStatusConfig,
  getInvoiceTitleTypeLabelKey,
  getInvoiceTypeLabelKey,
  INVOICE_STATUS_OPTIONS,
} from '../constants'
import type { InvoiceRequest } from '../types'
import { InvoiceDetailDialog } from './invoice-detail-dialog'

const EMPTY_COLUMN_FILTERS: ColumnFiltersState = []

export function InvoicesTable() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 20,
  })
  const [globalFilter, setGlobalFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [detailId, setDetailId] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState<InvoiceRequest | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'user-invoices',
      pagination.pageIndex + 1,
      pagination.pageSize,
      statusFilter,
      globalFilter,
    ],
    queryFn: async () => {
      const res = requireServerSuccess(
        await getUserInvoices({
          p: pagination.pageIndex + 1,
          page_size: pagination.pageSize,
          status: statusFilter || undefined,
          keyword: globalFilter.trim() || undefined,
        })
      )
      return res.data
    },
    placeholderData: (previous) => previous,
  })

  const invoices = useMemo(() => data?.items ?? [], [data])
  const total = data?.total ?? 0

  const confirmCancel = async () => {
    if (!cancelling) return
    setCancelBusy(true)
    try {
      const response = await cancelUserInvoice(cancelling.id)
      requireServerSuccess(response)
      toast.success(t('Invoice request cancelled'))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-invoices'] }),
        queryClient.invalidateQueries({
          queryKey: ['invoice-eligible-topups'],
        }),
      ])
      setCancelling(null)
    } catch (error) {
      handleServerError(error, t('Failed to cancel invoice request'))
    } finally {
      setCancelBusy(false)
    }
  }

  const handleDownload = useCallback(
    async (invoice: InvoiceRequest) => {
      setDownloadingId(invoice.id)
      try {
        await downloadUserInvoiceFile(invoice.id)
      } catch (error) {
        handleServerError(error, t('Failed to download invoice file'))
      } finally {
        setDownloadingId(null)
      }
    },
    [t]
  )

  const columns = useMemo<ColumnDef<InvoiceRequest, unknown>[]>(
    () => [
      {
        accessorKey: 'request_no',
        header: t('Request number'),
        cell: ({ row }) => (
          <div className='min-w-0'>
            <div className='truncate font-mono text-xs'>
              {row.original.request_no}
            </div>
            <div className='text-muted-foreground text-xs'>
              {formatTimestamp(row.original.created_at)}
            </div>
          </div>
        ),
        size: 180,
      },
      {
        accessorKey: 'title',
        header: t('Invoice title'),
        cell: ({ row }) => (
          <div className='min-w-0'>
            <div className='truncate font-medium'>{row.original.title}</div>
            <div className='text-muted-foreground text-xs'>
              {t(getInvoiceTitleTypeLabelKey(row.original.title_type))} ·{' '}
              {t(getInvoiceTypeLabelKey(row.original.invoice_type))}
            </div>
          </div>
        ),
        size: 220,
      },
      {
        accessorKey: 'amount',
        header: t('Amount'),
        cell: ({ row }) => (
          <span className='font-semibold'>
            {formatLocalCurrencyAmount(row.original.amount, {
              digitsLarge: 2,
              digitsSmall: 2,
              abbreviate: false,
            })}
          </span>
        ),
        size: 100,
      },
      {
        accessorKey: 'status',
        header: t('Status'),
        cell: ({ row }) => {
          const config = getInvoiceStatusConfig(row.original.status)
          return (
            <StatusBadge
              label={t(config.labelKey)}
              variant={config.variant}
              copyable={false}
            />
          )
        },
        size: 90,
      },
      {
        id: 'actions',
        header: t('Actions'),
        cell: ({ row }) => {
          const invoice = row.original
          return (
            <div className='flex flex-wrap items-center gap-1'>
              <Button
                type='button'
                variant='ghost'
                size='sm'
                onClick={() => setDetailId(invoice.id)}
              >
                <Eye data-icon='inline-start' />
                {t('View')}
              </Button>
              {invoice.has_file && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={downloadingId === invoice.id}
                  onClick={() => handleDownload(invoice)}
                >
                  <Download data-icon='inline-start' />
                  {t('Download invoice')}
                </Button>
              )}
              {invoice.status === 'pending' && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  onClick={() => setCancelling(invoice)}
                >
                  <XCircle data-icon='inline-start' />
                  {t('Cancel request')}
                </Button>
              )}
            </div>
          )
        },
        size: 220,
      },
    ],
    [t, downloadingId, handleDownload]
  )

  const { table } = useDataTable({
    data: invoices,
    columns,
    manualPagination: true,
    manualFiltering: true,
    columnFilters: EMPTY_COLUMN_FILTERS,
    globalFilter,
    onGlobalFilterChange: (updater) => {
      const next = typeof updater === 'function' ? updater(globalFilter) : updater
      setGlobalFilter(next.trim())
      setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    },
    pagination,
    onPaginationChange: setPagination,
    totalCount: total,
    ensurePageInRange: (count) => {
      if (count > 0 && pagination.pageIndex >= count) {
        setPagination((prev) => ({
          ...prev,
          pageIndex: Math.max(0, count - 1),
        }))
      }
    },
  })

  const statusItems = [
    { value: 'all', label: t('All statuses') },
    ...INVOICE_STATUS_OPTIONS.map((option) => ({
      value: option.value,
      label: t(option.labelKey),
    })),
  ]

  return (
    <>
      <DataTablePage
        table={table}
        columns={columns}
        isLoading={isLoading}
        isFetching={isFetching}
        emptyTitle={t('No invoice requests yet')}
        emptyDescription={t(
          'Submit an invoice request from your completed top-up orders.'
        )}
        skeletonKeyPrefix='invoices-skeleton'
        applyHeaderSize
        toolbarProps={{
          searchPlaceholder: t('Search by request number or title...'),
          searchDebounceMs: 400,
          additionalSearch: (
            <Select
              items={statusItems}
              value={statusFilter || 'all'}
              onValueChange={(value) => {
                if (!value) return
                setStatusFilter(value === 'all' ? '' : value)
                setPagination((prev) => ({ ...prev, pageIndex: 0 }))
              }}
            >
              <SelectTrigger className='h-8 w-[140px]'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  {statusItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ),
          hasAdditionalFilters: statusFilter !== '',
          onReset: () => {
            setStatusFilter('')
            setGlobalFilter('')
            setPagination((prev) => ({ ...prev, pageIndex: 0 }))
          },
        }}
      />

      <InvoiceDetailDialog
        open={detailId !== null}
        onOpenChange={(open) => {
          if (!open) setDetailId(null)
        }}
        invoiceId={detailId}
        mode='user'
      />

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => {
          if (!open && !cancelBusy) setCancelling(null)
        }}
        title={t('Cancel invoice request')}
        desc={
          t(
            'Cancel request {{requestNo}}? The selected top-up orders will be released.',
            { requestNo: cancelling?.request_no ?? '' }
          ) as string
        }
        destructive
        isLoading={cancelBusy}
        confirmText={t('Cancel request')}
        handleConfirm={confirmCancel}
      />
    </>
  )
}
