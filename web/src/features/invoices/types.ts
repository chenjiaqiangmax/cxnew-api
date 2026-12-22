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
export type InvoiceTitleType = 'personal' | 'company'
export type InvoiceType = 'normal' | 'special'
export type InvoiceStatus = 'pending' | 'issued' | 'rejected' | 'cancelled'

export type InvoiceTitle = {
  id: number
  user_id: number
  title_type: InvoiceTitleType
  title: string
  tax_no: string
  registered_address: string
  registered_phone: string
  bank_name: string
  bank_account: string
  email: string
  created_at: number
  updated_at: number
}

export type InvoiceItem = {
  id: number
  invoice_id: number
  user_id: number
  top_up_id: number
  trade_no: string
  amount: number
  created_at: number
}

export type InvoiceRequest = {
  id: number
  request_no: string
  user_id: number
  title_id?: number
  title_type: InvoiceTitleType
  invoice_type: InvoiceType
  title: string
  tax_no: string
  registered_address?: string
  registered_phone?: string
  bank_name?: string
  bank_account?: string
  email: string
  remark?: string
  amount: number
  status: InvoiceStatus
  invoice_no?: string
  issued_at?: number
  admin_remark?: string
  reject_reason?: string
  handled_by?: number
  handled_at?: number
  notified_at?: number
  created_at: number
  updated_at: number
  has_file: boolean
  username?: string
  items?: InvoiceItem[]
}

export type EligibleTopUp = {
  id: number
  user_id: number
  amount: number
  money: number
  trade_no: string
  payment_method: string
  payment_provider: string
  create_time: number
  complete_time: number
  status: string
}

export type InvoiceTitleInput = {
  title_type: InvoiceTitleType
  title: string
  tax_no: string
  registered_address: string
  registered_phone: string
  bank_name: string
  bank_account: string
  email: string
}

export type InvoiceCreateInput = InvoiceTitleInput & {
  title_id: number
  invoice_type: InvoiceType
  email: string
  remark: string
  top_up_ids: number[]
}

export type InvoicePaginated<T> = {
  success: boolean
  message?: string
  message_key?: string
  message_params?: Record<string, unknown>
  data?: {
    page: number
    page_size: number
    total: number
    items: T[]
  }
}

export type InvoiceApiResponse<T = unknown> = {
  success: boolean
  message?: string
  message_key?: string
  message_params?: Record<string, unknown>
  data?: T
}

export type IssueInvoiceResponse = {
  request: InvoiceRequest
  email_sent: boolean
}
