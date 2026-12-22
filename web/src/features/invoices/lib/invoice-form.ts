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
import { z } from 'zod'

import type { InvoiceTitle, InvoiceTitleType, InvoiceType } from '../types'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const emailField = (required: boolean) =>
  z
    .string()
    .trim()
    .refine(
      (value) => !value || EMAIL_PATTERN.test(value),
      'Invoice email is invalid'
    )
    .refine((value) => !required || value.length > 0, 'Invoice email is invalid')

export const titleFormSchema = z
  .object({
    title_type: z.enum(['personal', 'company']),
    title: z
      .string()
      .trim()
      .min(1, 'Invoice title is required')
      .refine((value) => [...value].length <= 200, 'Invoice title is too long'),
    tax_no: z.string().trim(),
    registered_address: z.string().trim(),
    registered_phone: z.string().trim(),
    bank_name: z.string().trim(),
    bank_account: z.string().trim(),
    email: emailField(false),
  })
  .superRefine((values, ctx) => {
    if (values.title_type === 'company' && values.tax_no.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['tax_no'],
        message: 'Tax number is required for company invoices',
      })
    }
  })

export type TitleFormValues = z.infer<typeof titleFormSchema>

export const invoiceApplySchema = z
  .object({
    title_id: z.number(),
    title_type: z.enum(['personal', 'company']),
    invoice_type: z.enum(['normal', 'special']),
    title: z
      .string()
      .trim()
      .min(1, 'Invoice title is required')
      .refine((value) => [...value].length <= 200, 'Invoice title is too long'),
    tax_no: z.string().trim(),
    registered_address: z.string().trim(),
    registered_phone: z.string().trim(),
    bank_name: z.string().trim(),
    bank_account: z.string().trim(),
    email: emailField(true),
    remark: z
      .string()
      .trim()
      .refine((value) => [...value].length <= 500, 'Remark is too long'),
  })
  .superRefine((values, ctx) => {
    if (values.title_type === 'company' && values.tax_no.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['tax_no'],
        message: 'Tax number is required for company invoices',
      })
    }
    if (values.invoice_type === 'special') {
      const missing =
        values.title_type !== 'company' ||
        !values.registered_address ||
        !values.registered_phone ||
        !values.bank_name ||
        !values.bank_account
      if (missing) {
        ctx.addIssue({
          code: 'custom',
          path: ['invoice_type'],
          message:
            'Special invoice requires company title and complete bank information',
        })
      }
    }
  })

export type InvoiceApplyFormValues = z.infer<typeof invoiceApplySchema>

export const TITLE_FORM_DEFAULT_VALUES: TitleFormValues = {
  title_type: 'company',
  title: '',
  tax_no: '',
  registered_address: '',
  registered_phone: '',
  bank_name: '',
  bank_account: '',
  email: '',
}

export const INVOICE_APPLY_DEFAULT_VALUES: InvoiceApplyFormValues = {
  title_id: 0,
  title_type: 'company',
  invoice_type: 'normal',
  title: '',
  tax_no: '',
  registered_address: '',
  registered_phone: '',
  bank_name: '',
  bank_account: '',
  email: '',
  remark: '',
}

export function titleToFormValues(title: InvoiceTitle): TitleFormValues {
  return {
    title_type: title.title_type,
    title: title.title,
    tax_no: title.tax_no,
    registered_address: title.registered_address,
    registered_phone: title.registered_phone,
    bank_name: title.bank_name,
    bank_account: title.bank_account,
    email: title.email,
  }
}

export function titleToApplyValues(
  title: InvoiceTitle
): Partial<InvoiceApplyFormValues> {
  return {
    title_id: title.id,
    title_type: title.title_type,
    title: title.title,
    tax_no: title.tax_no,
    registered_address: title.registered_address,
    registered_phone: title.registered_phone,
    bank_name: title.bank_name,
    bank_account: title.bank_account,
    email: title.email,
  }
}

export const EMPTY_INVOICE_TITLES: Record<string, never> = {}

export type InvoiceTitleTypeValue = InvoiceTitleType
export type InvoiceTypeValue = InvoiceType
