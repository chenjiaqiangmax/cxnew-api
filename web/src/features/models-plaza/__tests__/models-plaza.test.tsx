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

import { api } from '@/lib/api'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { ModelsPlaza } from '../index'

vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))

function pricingPayload(models: Record<string, unknown>[]) {
  return {
    data: {
      success: true,
      data: models,
      vendors: [
        { id: 1, name: 'OpenAI' },
        { id: 2, name: 'Anthropic' },
      ],
      group_ratio: { default: 1, vip: 2 },
      usable_group: { default: 'Default group', vip: 'VIP group' },
      supported_endpoint: {},
      auto_groups: [],
    },
  }
}

const demoModels = [
  {
    id: 1,
    model_name: 'gpt-4o',
    vendor_id: 1,
    quota_type: 0,
    model_ratio: 2,
    completion_ratio: 3,
    enable_groups: ['default', 'vip'],
    group_ratio: { default: 1, vip: 2 },
    supported_endpoint_types: ['openai'],
  },
  {
    id: 2,
    model_name: 'gpt-4o-mini',
    vendor_id: 1,
    quota_type: 0,
    model_ratio: 0.5,
    completion_ratio: 2,
    enable_groups: ['default'],
    group_ratio: { default: 1, vip: 2 },
    supported_endpoint_types: ['openai'],
  },
  {
    id: 3,
    model_name: 'claude-3-5-sonnet',
    vendor_id: 2,
    quota_type: 0,
    model_ratio: 3,
    completion_ratio: 5,
    enable_groups: ['default', 'vip'],
    group_ratio: { default: 1, vip: 2 },
    supported_endpoint_types: ['anthropic'],
  },
]

function renderPlaza() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  client.setQueryData(['status'], { price: 1, usd_exchange_rate: 1 })
  return render(
    <QueryClientProvider client={client}>
      <ModelsPlaza />
    </QueryClientProvider>
  )
}

function mockApi(handlers: {
  pricing: () => Promise<unknown>
  perf?: () => Promise<unknown>
}) {
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === '/api/pricing') return (await handlers.pricing()) as never
    if (url === '/api/perf-metrics/summary') {
      const perf = handlers.perf
        ? await handlers.perf()
        : { data: { success: true, data: { models: [] } } }
      return perf as never
    }
    if (url === '/api/status') {
      return {
        data: { success: true, data: { price: 1, usd_exchange_rate: 1 } },
      } as never
    }
    return { data: { success: true, data: {} } } as never
  })
}

beforeEach(() => {
  useSystemConfigStore.getState().setConfig({
    currency: { ...DEFAULT_CURRENCY_CONFIG, quotaDisplayType: 'USD' },
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ModelsPlaza states', () => {
  it('shows a loading state while pricing is pending', () => {
    mockApi({ pricing: () => new Promise(() => undefined) })
    renderPlaza()
    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('shows an error state with a working retry button when pricing fails', async () => {
    const get = vi.spyOn(api, 'get')
    let fail = true
    get.mockImplementation(async (url: string) => {
      if (url === '/api/pricing') {
        if (fail) throw new Error('boom')
        return pricingPayload(demoModels) as never
      }
      if (url === '/api/perf-metrics/summary') {
        return { data: { success: true, data: { models: [] } } } as never
      }
      return { data: { success: true, data: {} } } as never
    })
    renderPlaza()
    expect(await screen.findByText('Failed to load')).toBeInTheDocument()
    expect(screen.getByText('boom')).toBeInTheDocument()
    fail = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('gpt-4o')).toBeInTheDocument()
  })

  it('shows an empty state when the pricing response has no models', async () => {
    mockApi({ pricing: async () => pricingPayload([]) })
    renderPlaza()
    expect(await screen.findByText('No models found')).toBeInTheDocument()
  })
})

describe('ModelsPlaza interactions', () => {
  beforeEach(() => {
    mockApi({
      pricing: async () => pricingPayload(demoModels),
      perf: async () => ({
        data: {
          success: true,
          data: {
            models: [
              {
                model_name: 'gpt-4o',
                success_rate: 99.5,
                avg_latency_ms: 800,
                avg_tps: 40,
              },
            ],
          },
        },
      }),
    })
  })

  it('renders vendors, groups, search and condition switching', async () => {
    const user = userEvent.setup()
    renderPlaza()
    expect(await screen.findByText('gpt-4o')).toBeInTheDocument()
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /VIP group/ }))
    expect(screen.queryByText('gpt-4o-mini')).not.toBeInTheDocument()
    expect(screen.getByText('gpt-4o')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Default group/ }))
    const search = screen.getByRole('textbox', { name: 'Search models' })
    await user.type(search, 'mini')
    expect(screen.queryByText('gpt-4o')).not.toBeInTheDocument()
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument()

    await user.clear(search)
    await user.click(screen.getByRole('button', { name: /Anthropic/ }))
    expect(screen.getByText('claude-3-5-sonnet')).toBeInTheDocument()
  })

  it('switches to the performance view and opens the channel details drawer', async () => {
    const user = userEvent.setup()
    renderPlaza()
    await screen.findByText('gpt-4o')
    await user.click(screen.getByRole('button', { name: 'Performance view' }))
    expect(
      screen.getAllByText('Click a group row to view channel details').length
    ).toBeGreaterThan(0)

    const channelButtons = screen.getAllByRole('button', {
      name: 'Channel',
    })
    await user.click(channelButtons[0])
    const dialog = await screen.findByRole('dialog')
    expect(
      within(dialog).getByText('Model summary metrics (last 24h)')
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText('Channel details pending')
    ).toBeInTheDocument()
  })

  it('filters by vendor and shows an empty-search state with clear action', async () => {
    const user = userEvent.setup()
    renderPlaza()
    await screen.findByText('gpt-4o')
    const search = screen.getByRole('textbox', { name: 'Search models' })
    await user.type(search, 'no-such-model')
    expect(screen.getByText('No models match your search')).toBeInTheDocument()
    const clearButtons = screen.getAllByRole('button', {
      name: 'Clear search',
    })
    const clearButton =
      clearButtons.find((button) =>
        button.textContent?.includes('Clear search')
      ) ?? clearButtons.at(-1)
    if (!clearButton) throw new Error('Clear search button not found')
    await user.click(clearButton)
    await waitFor(() =>
      expect(screen.getByText('gpt-4o')).toBeInTheDocument()
    )
  })
})
