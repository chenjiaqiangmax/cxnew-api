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
import { Download } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatTimestamp, formatTimestampToDate } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  downloadAdminInvoiceFile,
  downloadUserInvoiceFile,
  getAdminInvoice,
  getUserInvoice,
} from '../api'
import {
  getInvoiceStatusConfig,
  getInvoiceTitleTypeLabelKey,
  getInvoiceTypeLabelKey,
} from '../constants'
import type { InvoiceRequest } from '../types'

type InvoiceDetailDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  invoiceId: number | null
  mode: 'user' | 'admin'
}

function DetailRow(props: { label: string; children: React.ReactNode }) {
  return (
    <div className='min-w-0 space-y-1'>
      <div className='text-muted-foreground text-xs'>{props.label}</div>
      <div className='break-words text-sm'>{props.children}</div>
    </div>
  )
}

export function InvoiceDetailDialog(props: InvoiceDetailDialogProps) {
  const { t } = useTranslation()
  const [downloading, setDownloading] = useState(false)

  const { data: invoice, isLoading } = useQuery({
    queryKey: ['invoice-detail', props.mode, props.invoiceId],
    queryFn: async () => {
      if (props.invoiceId == null) return null
      const res = requireServerSuccess(
        await (props.mode === 'admin'
          ? getAdminInvoice(props.invoiceId)
          : getUserInvoice(props.invoiceId))
      )
      return res.data ?? null
    },
    enabled: props.open && props.invoiceId != null,
  })

  const handleDownload = async () => {
    if (!invoice) return
    setDownloading(true)
    try {
      if (props.mode === 'admin') await downloadAdminInvoiceFile(invoice.id)
      else await downloadUserInvoiceFile(invoice.id)
    } catch (error) {
      handleServerError(error, t('Failed to download invoice file'))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Invoice request details')}
      contentClassName='flex max-h-(--dialog-available-height) flex-col max-sm:w-screen max-sm:max-w-none max-sm:rounded-none sm:max-w-2xl'
      contentHeight='auto'
      footer={
        <div className='flex w-full justify-end gap-2'>
          {invoice?.has_file && (
            <Button
              type='button'
              disabled={downloading}
              onClick={handleDownload}
            >
              <Download data-icon='inline-start' />
              {t('Download invoice')}
            </Button>
          )}
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Close')}
          </Button>
        </div>
      }
    >
      {isLoading && (
        <div className='space-y-3'>
          <Skeleton className='h-6 w-48' />
          <Skeleton className='h-24 w-full' />
          <Skeleton className='h-24 w-full' />
        </div>
      )}
      {!isLoading && invoice && (
        <InvoiceDetailBody invoice={invoice} mode={props.mode} />
      )}
    </Dialog>
  )
}

function InvoiceDetailBody(props: {
  invoice: InvoiceRequest
  mode: 'user' | 'admin'
}) {
  const { t } = useTranslation()
  const invoice = props.invoice
  const statusConfig = getInvoiceStatusConfig(invoice.status)
  const items = invoice.items ?? []

  return (
    <div className='space-y-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='min-w-0'>
          <div className='font-mono text-sm font-medium'>
            {invoice.request_no}
          </div>
          <div className='text-muted-foreground text-xs'>
            {formatTimestamp(invoice.created_at)}
          </div>
        </div>
        <StatusBadge
          label={t(statusConfig.labelKey)}
          variant={statusConfig.variant}
          copyable={false}
        />
      </div>

      {invoice.status === 'rejected' && invoice.reject_reason && (
        <div className='border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-3 text-sm'>
          {t('Reject reason')}: {invoice.reject_reason}
        </div>
      )}

      <div className='grid gap-4 rounded-lg border p-3 sm:grid-cols-2'>
        <DetailRow label={t('Amount')}>
          <span className='font-semibold'>
            {formatLocalCurrencyAmount(invoice.amount, {
              digitsLarge: 2,
              digitsSmall: 2,
              abbreviate: false,
            })}
          </span>
        </DetailRow>
        <DetailRow label={t('Invoice email')}>{invoice.email}</DetailRow>
        <DetailRow label={t('Invoice title')}>{invoice.title}</DetailRow>
        <DetailRow label={t('Invoice type')}>
          {t(getInvoiceTypeLabelKey(invoice.invoice_type))}
        </DetailRow>
        <DetailRow label={t('Title type')}>
          {t(getInvoiceTitleTypeLabelKey(invoice.title_type))}
        </DetailRow>
        <DetailRow label={t('Tax number')}>{invoice.tax_no || '-'}</DetailRow>
        {invoice.registered_address && (
          <DetailRow label={t('Registered address')}>
            {invoice.registered_address}
          </DetailRow>
        )}
        {invoice.registered_phone && (
          <DetailRow label={t('Registered phone')}>
            {invoice.registered_phone}
          </DetailRow>
        )}
        {invoice.bank_name && (
          <DetailRow label={t('Bank name')}>{invoice.bank_name}</DetailRow>
        )}
        {invoice.bank_account && (
          <DetailRow label={t('Bank account')}>
            {invoice.bank_account}
          </DetailRow>
        )}
        {props.mode === 'admin' && invoice.username && (
          <DetailRow label={t('User')}>{invoice.username}</DetailRow>
        )}
        {invoice.remark && (
          <DetailRow label={t('Remark')}>{invoice.remark}</DetailRow>
        )}
      </div>

      {invoice.status === 'issued' && (
        <div className='grid gap-4 rounded-lg border p-3 sm:grid-cols-2'>
          <DetailRow label={t('Invoice number')}>
            <span className='font-mono'>{invoice.invoice_no}</span>
          </DetailRow>
          <DetailRow label={t('Issue date')}>
            {formatTimestampToDate(invoice.issued_at)}
          </DetailRow>
          {invoice.admin_remark && (
            <DetailRow label={t('Admin remark')}>
              {invoice.admin_remark}
            </DetailRow>
          )}
          <DetailRow label={t('Notification email')}>
            {invoice.notified_at
              ? t('Sent at {{time}}', {
                  time: formatTimestamp(invoice.notified_at),
                })
              : t('Not sent')}
          </DetailRow>
        </div>
      )}

      <div className='space-y-2'>
        <h4 className='text-sm font-medium'>{t('Invoiced orders')}</h4>
        <div className='divide-y rounded-lg border'>
          {items.map((item) => (
            <div
              key={item.id}
              className='flex items-center justify-between gap-3 px-3 py-2 text-sm'
            >
              <span className='truncate font-mono text-xs'>
                {item.trade_no}
              </span>
              <span className='shrink-0 font-medium'>
                {formatLocalCurrencyAmount(item.amount, {
                  digitsLarge: 2,
                  digitsSmall: 2,
                  abbreviate: false,
                })}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
