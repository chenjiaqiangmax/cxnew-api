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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import { AffiliateRewardsCard } from '../components/affiliate-rewards-card'
import { AffiliateTransfersDialog } from '../components/dialogs/affiliate-transfers-dialog'
import { useAffiliate } from '../hooks/use-affiliate'
import en from '@/i18n/locales/en.json'
import zh from '@/i18n/locales/zh.json'
import { api } from '@/lib/api'
import { formatQuota, formatTimestamp } from '@/lib/format'

const i18n = createInstance()

const baseUser = {
  id: 1,
  username: 'tester',
  quota: 1000,
  used_quota: 0,
  request_count: 0,
  aff_quota: 250000,
  aff_history_quota: 600000,
  aff_count: 3,
  group: 'default',
}

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: false,
    nsSeparator: false,
    resources: { en, zh },
    interpolation: { escapeValue: false },
  })
})

function renderCard(overrides: Partial<Parameters<typeof AffiliateRewardsCard>[0]> = {}) {
  const props = {
    user: baseUser,
    affiliateLink: 'https://example.com/register?aff=abcd',
    onTransferAll: vi.fn(),
    onViewTransfers: vi.fn(),
    complianceConfirmed: true,
    loading: false,
    error: null,
    onRetry: vi.fn(),
    ...overrides,
  }
  render(
    <I18nextProvider i18n={i18n}>
      <AffiliateRewardsCard {...props} />
    </I18nextProvider>
  )
  return props
}

it('enables the one-click transfer-all button when rewards are available', async () => {
  const user = userEvent.setup()
  const props = renderCard()
  const button = screen.getByRole('button', { name: 'Transfer all to balance' })
  expect(button).toBeEnabled()
  await user.click(button)
  expect(props.onTransferAll).toHaveBeenCalledTimes(1)
})

it('disables the transfer-all button and shows the empty hint when there are no rewards', () => {
  renderCard({ user: { ...baseUser, aff_quota: 0 } })
  expect(
    screen.getByRole('button', { name: 'Transfer all to balance' })
  ).toBeDisabled()
  expect(
    screen.getByText('No referral rewards available to transfer')
  ).toBeVisible()
})

it('disables the transfer-all button while a transfer is in flight', () => {
  renderCard({ transferAlling: true })
  expect(
    screen.getByRole('button', { name: 'Transfer all to balance' })
  ).toBeDisabled()
})

it('shows an error state with retry when affiliate data failed to load', async () => {
  const user = userEvent.setup()
  const props = renderCard({ error: 'Network error' })
  expect(screen.getByText('Failed to load')).toBeVisible()
  expect(screen.getByText('Network error')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(props.onRetry).toHaveBeenCalledTimes(1)
})

it('shows the loading skeleton instead of the card content while loading', () => {
  renderCard({ loading: true })
  expect(
    screen.queryByRole('button', { name: 'Transfer all to balance' })
  ).not.toBeInTheDocument()
})

function TransferHarness(props: { onDone?: () => void }) {
  const affiliate = useAffiliate()
  return (
    <button
      type='button'
      onClick={async () => {
        const ok = await affiliate.transferAll()
        if (ok) props.onDone?.()
      }}
    >
      run
    </button>
  )
}

it('calls the transfer-all endpoint and reports the transferred quota', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: 'abcd' },
  })
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: {
      success: true,
      message: 'Transfer successful',
      data: { quota: 250000, aff_quota_after: 0, balance_after: 251000 },
    },
  })
  const onDone = vi.fn()
  const user = userEvent.setup()
  render(
    <I18nextProvider i18n={i18n}>
      <TransferHarness onDone={onDone} />
    </I18nextProvider>
  )
  await screen.findByRole('button', { name: 'run' })
  await user.click(screen.getByRole('button', { name: 'run' }))
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith('/api/user/aff_transfer_all')
  )
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
})

function renderDialog(open: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <AffiliateTransfersDialog open={open} onOpenChange={vi.fn()} />
      </I18nextProvider>
    </QueryClientProvider>
  )
}

it('renders the transfer ledger rows and pagination', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: {
        total: 2,
        items: [
          {
            id: 2,
            user_id: 1,
            quota: 500000,
            aff_quota_after: 0,
            balance_after: 501000,
            created_at: 1700000000,
          },
          {
            id: 1,
            user_id: 1,
            quota: 100000,
            aff_quota_after: 500000,
            balance_after: 1000,
            created_at: 1699000000,
          },
        ],
      },
    },
  })
  renderDialog(true)
  expect(
    await screen.findByText(formatTimestamp(1700000000))
  ).toBeVisible()
  expect(screen.getAllByText(formatQuota(500000)).length).toBeGreaterThan(0)
  expect(screen.getByText(formatQuota(100000))).toBeVisible()
})

it('shows the empty state when there are no transfer records', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { total: 0, items: [] } },
  })
  renderDialog(true)
  expect(await screen.findByText('No transfer records yet')).toBeVisible()
})

it('shows an error state with retry when the ledger request fails', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: false, message: 'Failed to load transfer records' },
  })
  renderDialog(true)
  expect(
    (await screen.findAllByText('Failed to load transfer records')).length
  ).toBeGreaterThan(0)
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
})
