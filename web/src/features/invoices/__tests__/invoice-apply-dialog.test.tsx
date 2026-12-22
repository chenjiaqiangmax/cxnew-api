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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InvoiceApplyDialog } from '../components/invoice-apply-dialog'
import type { EligibleTopUp, InvoiceTitle } from '../types'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

const titles: InvoiceTitle[] = [
  {
    id: 7,
    user_id: 1,
    title_type: 'company',
    title: '测试公司',
    tax_no: '91110000MA01ABCD12',
    registered_address: '',
    registered_phone: '',
    bank_name: '',
    bank_account: '',
    email: 'finance@example.com',
    created_at: 1,
    updated_at: 2,
  },
]

const topUps: EligibleTopUp[] = [
  {
    id: 11,
    user_id: 1,
    amount: 100,
    money: 12.5,
    trade_no: 'T20260001',
    payment_method: 'alipay',
    payment_provider: 'alipay',
    create_time: 1700000000,
    complete_time: 1700000100,
    status: 'success',
  },
  {
    id: 12,
    user_id: 1,
    amount: 200,
    money: 30.25,
    trade_no: 'T20260002',
    payment_method: 'alipay',
    payment_provider: 'alipay',
    create_time: 1700000200,
    complete_time: 1700000300,
    status: 'success',
  },
]

function mockApi(options: { titleList?: InvoiceTitle[]; topUpList?: EligibleTopUp[] }) {
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (String(url).includes('invoice_titles')) {
      return { data: { success: true, data: options.titleList ?? [] } }
    }
    if (String(url).includes('eligible_topups')) {
      return {
        data: {
          success: true,
          data: {
            page: 1,
            page_size: 10,
            total: (options.topUpList ?? []).length,
            items: options.topUpList ?? [],
          },
        },
      }
    }
    throw new Error(`Unexpected GET ${String(url)}`)
  })
}

function renderDialog(props: Partial<Parameters<typeof InvoiceApplyDialog>[0]> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const merged = {
    open: true,
    onOpenChange: vi.fn(),
    onManageTitles: vi.fn(),
    ...props,
  }
  const view = render(
    <QueryClientProvider client={client}>
      <InvoiceApplyDialog {...merged} />
    </QueryClientProvider>
  )
  return { ...view, props: merged }
}

beforeEach(() => {
  useAuthStore.getState().auth.setUser({
    id: 1,
    username: 'tester',
    role: 1,
    email: 'user@example.com',
  })
})

afterEach(() => {
  useAuthStore.getState().auth.setUser(null)
})

describe('InvoiceApplyDialog', () => {
  it('keeps submit disabled until an eligible top-up order is selected', async () => {
    mockApi({ topUpList: topUps })
    const user = userEvent.setup()
    renderDialog()

    const submit = await screen.findByRole('button', { name: 'Submit request' })
    expect(submit).toBeDisabled()

    await user.click(await screen.findByRole('checkbox', { name: /T20260001/ }))

    expect(submit).toBeEnabled()
    expect(
      screen.getByText(/Selected 1 orders, total/)
    ).toBeVisible()
    expect(screen.queryByText(/Selected 2 orders/)).not.toBeInTheDocument()
  })

  it('submits the selected top-up ids and never sends a client amount field', async () => {
    mockApi({ topUpList: topUps })
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      data: { success: true, data: { id: 1, request_no: 'INV-1' } },
    })
    const user = userEvent.setup()
    const { props } = renderDialog()

    await user.click(await screen.findByRole('checkbox', { name: /T20260001/ }))
    await user.click(screen.getByRole('checkbox', { name: /T20260002/ }))

    const titleInput = screen.getByLabelText('Invoice title')
    await user.type(titleInput, '测试公司')
    const taxInput = screen.getByLabelText('Tax number')
    await user.type(taxInput, '91110000MA01ABCD12')
    const emailInput = screen.getByLabelText('Invoice email')
    await user.clear(emailInput)
    await user.type(emailInput, 'finance@example.com')

    await user.click(screen.getByRole('button', { name: 'Submit request' }))

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/user/invoices',
        expect.objectContaining({
          title: '测试公司',
          tax_no: '91110000MA01ABCD12',
          email: 'finance@example.com',
          top_up_ids: [11, 12],
        })
      )
    )
    const payload = post.mock.calls[0]?.[1] as Record<string, unknown>
    expect(payload).not.toHaveProperty('amount')
    await waitFor(() => expect(props.onOpenChange).toHaveBeenCalledWith(false))
  })

  it('prefills the invoice fields from a saved title', async () => {
    mockApi({ titleList: titles, topUpList: topUps })
    const user = userEvent.setup()
    renderDialog()

    await user.click(
      await screen.findByRole('combobox', { name: 'Saved invoice title' })
    )
    await user.click(await screen.findByRole('option', { name: /测试公司/ }))

    expect(screen.getByLabelText('Invoice title')).toHaveValue('测试公司')
    expect(screen.getByLabelText('Tax number')).toHaveValue('91110000MA01ABCD12')
    expect(screen.getByLabelText('Invoice email')).toHaveValue(
      'finance@example.com'
    )
  })

  it('shows the empty state when there are no eligible top-up orders', async () => {
    mockApi({ topUpList: [] })
    renderDialog()

    expect(await screen.findByText('No eligible top-up orders')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Submit request' })).toBeDisabled()
  })

  it('reveals special invoice fields only after choosing a special invoice', async () => {
    mockApi({ topUpList: topUps })
    const user = userEvent.setup()
    renderDialog()

    await screen.findByRole('checkbox', { name: /T20260001/ })
    expect(screen.queryByLabelText('Bank name')).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Invoice type' }))
    await user.click(
      await screen.findByRole('option', { name: 'Special VAT invoice' })
    )

    expect(screen.getByLabelText('Registered address')).toBeVisible()
    expect(screen.getByLabelText('Registered phone')).toBeVisible()
    expect(screen.getByLabelText('Bank name')).toBeVisible()
    expect(screen.getByLabelText('Bank account')).toBeVisible()

    await user.click(screen.getByRole('combobox', { name: 'Title type' }))
    await user.click(await screen.findByRole('option', { name: 'Personal' }))

    await waitFor(() =>
      expect(screen.queryByLabelText('Bank name')).not.toBeInTheDocument()
    )
    const invoiceType = screen.getByRole('combobox', { name: 'Invoice type' })
    expect(within(invoiceType).getByText('Normal invoice')).toBeVisible()
  })

  it('blocks submission and shows field errors when required invoice fields are empty', async () => {
    mockApi({ topUpList: topUps })
    const post = vi.spyOn(api, 'post')
    const user = userEvent.setup()
    const { props } = renderDialog()

    await user.click(await screen.findByRole('checkbox', { name: /T20260001/ }))
    const emailInput = screen.getByLabelText('Invoice email')
    await user.clear(emailInput)
    await user.click(screen.getByRole('button', { name: 'Submit request' }))

    expect(await screen.findByText('Invoice title is required')).toBeVisible()
    expect(post).not.toHaveBeenCalled()
    expect(props.onOpenChange).not.toHaveBeenCalled()
  })
})
