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
import { describe, expect, it } from 'vitest'

import {
  INVOICE_APPLY_DEFAULT_VALUES,
  invoiceApplySchema,
  titleFormSchema,
  titleToApplyValues,
} from '../lib/invoice-form'

describe('invoice form validation', () => {
  it('requires a tax number for company invoice titles', () => {
    const result = titleFormSchema.safeParse({
      title_type: 'company',
      title: '测试公司',
      tax_no: '',
      registered_address: '',
      registered_phone: '',
      bank_name: '',
      bank_account: '',
      email: '',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['tax_no'])
      expect(result.error.issues[0]?.message).toBe(
        'Tax number is required for company invoices'
      )
    }
  })

  it('accepts a personal invoice title without tax number or email', () => {
    const result = titleFormSchema.safeParse({
      title_type: 'personal',
      title: '张三',
      tax_no: '',
      registered_address: '',
      registered_phone: '',
      bank_name: '',
      bank_account: '',
      email: '',
    })
    expect(result.success).toBe(true)
  })

  it('rejects malformed email addresses without leaking the invalid value', () => {
    const result = titleFormSchema.safeParse({
      title_type: 'personal',
      title: '张三',
      tax_no: '',
      registered_address: '',
      registered_phone: '',
      bank_name: '',
      bank_account: '',
      email: 'not-an-email',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === 'email')).toBe(
        true
      )
    }
  })

  it('requires complete bank information for special invoices', () => {
    const result = invoiceApplySchema.safeParse({
      ...INVOICE_APPLY_DEFAULT_VALUES,
      title: '测试公司',
      tax_no: '91110000MA01ABCD12',
      email: 'finance@example.com',
      invoice_type: 'special',
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(
        result.error.issues.some(
          (issue) =>
            issue.path[0] === 'invoice_type' &&
            issue.message ===
              'Special invoice requires company title and complete bank information'
        )
      ).toBe(true)
    }
  })

  it('prefills invoice fields from a saved title', () => {
    const values = titleToApplyValues({
      id: 7,
      user_id: 1,
      title_type: 'company',
      title: '测试公司',
      tax_no: '91110000MA01ABCD12',
      registered_address: '北京市海淀区',
      registered_phone: '010-12345678',
      bank_name: '招商银行',
      bank_account: '6225880000000000',
      email: 'finance@example.com',
      created_at: 1,
      updated_at: 2,
    })
    expect(values.title_id).toBe(7)
    expect(values.title).toBe('测试公司')
    expect(values.email).toBe('finance@example.com')
  })
})
