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
import type { StatusVariant } from '@/components/status-badge'

import type { InvoiceStatus, InvoiceTitleType, InvoiceType } from './types'

export const INVOICE_TITLE_TYPE_OPTIONS = [
  { value: 'company' as InvoiceTitleType, labelKey: 'Company' },
  { value: 'personal' as InvoiceTitleType, labelKey: 'Personal' },
]

export const INVOICE_TYPE_OPTIONS = [
  { value: 'normal' as InvoiceType, labelKey: 'Normal invoice' },
  { value: 'special' as InvoiceType, labelKey: 'Special VAT invoice' },
]

export const INVOICE_STATUS_CONFIG: Record<
  InvoiceStatus,
  { labelKey: string; variant: StatusVariant }
> = {
  pending: { labelKey: 'Pending', variant: 'warning' },
  issued: { labelKey: 'Issued', variant: 'success' },
  rejected: { labelKey: 'Rejected', variant: 'danger' },
  cancelled: { labelKey: 'Cancelled', variant: 'neutral' },
}

export const INVOICE_STATUS_OPTIONS = [
  { value: 'pending', labelKey: 'Pending' },
  { value: 'issued', labelKey: 'Issued' },
  { value: 'rejected', labelKey: 'Rejected' },
  { value: 'cancelled', labelKey: 'Cancelled' },
]

export const INVOICE_MAX_FILE_BYTES = 10 * 1024 * 1024
export const INVOICE_MAX_TITLES = 20

export function getInvoiceStatusConfig(status: InvoiceStatus) {
  return INVOICE_STATUS_CONFIG[status] ?? INVOICE_STATUS_CONFIG.pending
}

export function getInvoiceTitleTypeLabelKey(type: InvoiceTitleType) {
  return (
    INVOICE_TITLE_TYPE_OPTIONS.find((option) => option.value === type)
      ?.labelKey ?? type
  )
}

export function getInvoiceTypeLabelKey(type: InvoiceType) {
  return (
    INVOICE_TYPE_OPTIONS.find((option) => option.value === type)?.labelKey ??
    type
  )
}
