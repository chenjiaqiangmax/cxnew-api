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
import type { CapWidget as CapWidgetElement } from 'cap-widget'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { loadCapWidget } from '@/lib/cap-widget-loader'

interface CapWidgetProps {
  apiEndpoint: string
  assetBase?: string
  onVerify: (token: string) => void
  onReset?: () => void
  onError?: () => void
  className?: string
}

/**
 * Visible Cap challenge (the <cap-widget> web component). The solve event
 * carries the single-use token through onVerify; reset fires on expiry.
 */
export function CapWidget(props: CapWidgetProps) {
  const { t } = useTranslation()
  const elementRef = useRef<CapWidgetElement | null>(null)
  const { onVerify, onReset, onError } = props

  useEffect(() => {
    void loadCapWidget(props.assetBase)
  }, [props.assetBase])

  useEffect(() => {
    const element = elementRef.current
    if (!element) return
    const handleSolve = (event: Event) => {
      const detail = (event as CustomEvent<{ token?: string }>).detail
      if (detail?.token) onVerify(detail.token)
    }
    const handleReset = () => onReset?.()
    const handleError = () => onError?.()
    element.addEventListener('solve', handleSolve)
    element.addEventListener('reset', handleReset)
    element.addEventListener('error', handleError)
    return () => {
      element.removeEventListener('solve', handleSolve)
      element.removeEventListener('reset', handleReset)
      element.removeEventListener('error', handleError)
    }
  }, [onVerify, onReset, onError])

  if (!props.apiEndpoint) {
    return (
      <Alert variant='destructive'>
        <AlertDescription>
          {t('Cap is enabled but the endpoint is empty.')}
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <cap-widget
      ref={elementRef}
      data-cap-api-endpoint={props.apiEndpoint}
      className={props.className}
    />
  )
}
