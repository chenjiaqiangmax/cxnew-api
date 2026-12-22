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
import { api, getFreshAuthHeaders } from '@/lib/api'
import { createServerError } from '@/lib/server-error-message'

import type {
  EligibleTopUp,
  InvoiceApiResponse,
  InvoiceCreateInput,
  InvoicePaginated,
  InvoiceRequest,
  InvoiceTitle,
  InvoiceTitleInput,
  IssueInvoiceResponse,
} from './types'

export async function getInvoiceTitles() {
  const res = await api.get<InvoiceApiResponse<InvoiceTitle[]>>(
    '/api/user/invoice_titles'
  )
  return res.data
}

export async function createInvoiceTitle(input: InvoiceTitleInput) {
  const res = await api.post<InvoiceApiResponse<InvoiceTitle>>(
    '/api/user/invoice_titles',
    input
  )
  return res.data
}

export async function updateInvoiceTitle(id: number, input: InvoiceTitleInput) {
  const res = await api.put<InvoiceApiResponse<InvoiceTitle>>(
    `/api/user/invoice_titles/${id}`,
    input
  )
  return res.data
}

export async function deleteInvoiceTitle(id: number) {
  const res = await api.delete<InvoiceApiResponse<null>>(
    `/api/user/invoice_titles/${id}`
  )
  return res.data
}

export async function getUserInvoices(params: {
  p: number
  page_size: number
  status?: string
  keyword?: string
}) {
  const res = await api.get<InvoicePaginated<InvoiceRequest>>(
    '/api/user/invoices',
    { params }
  )
  return res.data
}

export async function getEligibleTopUps(params: {
  p: number
  page_size: number
  keyword?: string
}) {
  const res = await api.get<InvoicePaginated<EligibleTopUp>>(
    '/api/user/invoices/eligible_topups',
    { params }
  )
  return res.data
}

export async function createInvoice(input: InvoiceCreateInput) {
  const res = await api.post<InvoiceApiResponse<InvoiceRequest>>(
    '/api/user/invoices',
    input
  )
  return res.data
}

export async function getUserInvoice(id: number) {
  const res = await api.get<InvoiceApiResponse<InvoiceRequest>>(
    `/api/user/invoices/${id}`
  )
  return res.data
}

export async function cancelUserInvoice(id: number) {
  const res = await api.post<InvoiceApiResponse<InvoiceRequest>>(
    `/api/user/invoices/${id}/cancel`
  )
  return res.data
}

export async function getAdminInvoices(params: {
  p: number
  page_size: number
  status?: string
  keyword?: string
}) {
  const res = await api.get<InvoicePaginated<InvoiceRequest>>(
    '/api/invoice/requests',
    { params }
  )
  return res.data
}

export async function getAdminInvoice(id: number) {
  const res = await api.get<InvoiceApiResponse<InvoiceRequest>>(
    `/api/invoice/requests/${id}`
  )
  return res.data
}

export async function rejectInvoice(id: number, reason: string) {
  const res = await api.post<InvoiceApiResponse<InvoiceRequest>>(
    `/api/invoice/requests/${id}/reject`,
    { reason }
  )
  return res.data
}

export async function issueInvoice(
  id: number,
  form: {
    invoice_no: string
    issued_at?: number
    admin_remark?: string
    file: File
  }
) {
  const data = new FormData()
  data.append('invoice_no', form.invoice_no)
  if (form.issued_at) data.append('issued_at', String(form.issued_at))
  if (form.admin_remark) data.append('admin_remark', form.admin_remark)
  data.append('file', form.file)
  const res = await api.post<InvoiceApiResponse<IssueInvoiceResponse>>(
    `/api/invoice/requests/${id}/issue`,
    data
  )
  return res.data
}

export async function testInvoiceWebhook() {
  const res = await api.post<InvoiceApiResponse<{ sent: boolean }>>(
    '/api/invoice/webhook/test'
  )
  return res.data
}

async function downloadInvoiceFile(url: string, fallbackName: string) {
  const response = await fetch(url, {
    credentials: 'include',
    headers: await getFreshAuthHeaders(),
  })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    throw createServerError(body ?? { status: response.status })
  }
  const blob = await response.blob()
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const match = /filename="?([^";]+)"?/i.exec(disposition)
  const filename = match?.[1] || fallbackName
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(objectUrl)
}

export function downloadUserInvoiceFile(id: number) {
  return downloadInvoiceFile(
    `/api/user/invoices/${id}/file`,
    `invoice-${id}`
  )
}

export function downloadAdminInvoiceFile(id: number) {
  return downloadInvoiceFile(
    `/api/invoice/requests/${id}/file`,
    `invoice-${id}`
  )
}
