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
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { rejectInvoice } from '../api'
import type { InvoiceRequest } from '../types'

type InvoiceRejectDialogProps = {
  invoice: InvoiceRequest | null
  onOpenChange: (open: boolean) => void
}

export function InvoiceRejectDialog(props: InvoiceRejectDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const close = () => {
    if (submitting) return
    setReason('')
    props.onOpenChange(false)
  }

  const submit = async () => {
    if (!props.invoice) return
    const trimmed = reason.trim()
    if (!trimmed) {
      toast.error(t('Reject reason is required'))
      return
    }
    setSubmitting(true)
    try {
      const response = await rejectInvoice(props.invoice.id, trimmed)
      requireServerSuccess(response)
      toast.success(t('Invoice request rejected'))
      await queryClient.invalidateQueries({ queryKey: ['admin-invoices'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-invoice-detail'] })
      setReason('')
      props.onOpenChange(false)
    } catch (error) {
      handleServerError(error, t('Failed to reject invoice request'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={props.invoice !== null}
      onOpenChange={(open) => {
        if (!open) close()
      }}
      title={t('Reject invoice request')}
      description={
        props.invoice
          ? t('Reject request {{requestNo}}? The selected orders will be released.', {
              requestNo: props.invoice.request_no,
            })
          : undefined
      }
      contentHeight='auto'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            disabled={submitting}
            onClick={close}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='button'
            variant='destructive'
            disabled={submitting}
            onClick={submit}
          >
            {submitting ? t('Submitting...') : t('Reject')}
          </Button>
        </>
      }
    >
      <div className='space-y-2'>
        <Label htmlFor='invoice-reject-reason'>{t('Reject reason')}</Label>
        <Textarea
          id='invoice-reject-reason'
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          rows={3}
          maxLength={500}
          placeholder={t('Explain why this invoice request is rejected')}
        />
      </div>
    </Dialog>
  )
}
