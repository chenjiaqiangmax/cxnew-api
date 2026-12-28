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
import i18next from 'i18next'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { useStatus } from '@/hooks/use-status'

/**
 * Hook for managing Cap verification.
 *
 * Cap tokens are single-use, so a submission consumes the token and remounts
 * the widget (bump `capWidgetKey`) to obtain a fresh challenge for the next
 * attempt.
 */
export function useCap() {
  const { status } = useStatus()
  const [capToken, setCapToken] = useState('')
  const [capWidgetKey, setCapWidgetKey] = useState(0)
  const clearToken = useCallback(() => setCapToken(''), [])

  const isCapEnabled = status?.cap_check ?? status?.data?.cap_check ?? false
  const apiEndpoint =
    status?.cap_api_endpoint ?? status?.data?.cap_api_endpoint ?? ''
  const assetBase = status?.cap_asset_base ?? status?.data?.cap_asset_base ?? ''
  const capReady = !isCapEnabled || Boolean(apiEndpoint && capToken)

  // Siteverify can consume the token even when the operation that follows fails.
  const consumeCapToken = (): string | null => {
    if (!isCapEnabled) return ''
    if (!capReady) {
      toast.info(
        i18next.t('Please wait a moment, human check is initializing...')
      )
      return null
    }
    clearToken()
    setCapWidgetKey((current) => current + 1)
    return capToken
  }

  return {
    isCapEnabled,
    capReady,
    capWidgetKey,
    capProps: {
      apiEndpoint,
      assetBase,
      onVerify: setCapToken,
      onReset: clearToken,
    },
    consumeCapToken,
  }
}
