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

import { DatePicker } from '@/components/date-picker'
import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import { issueInvoice } from '../api'
import { INVOICE_MAX_FILE_BYTES } from '../constants'
import type { InvoiceRequest } from '../types'

type InvoiceIssueDialogProps = {
  invoice: InvoiceRequest | null
  onOpenChange: (open: boolean) => void
}

const ACCEPTED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
])

export function InvoiceIssueDialog(props: InvoiceIssueDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [invoiceNo, setInvoiceNo] = useState('')
  const [issuedDate, setIssuedDate] = useState<Date | undefined>(
    () => new Date()
  )
  const [adminRemark, setAdminRemark] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const close = () => {
    if (submitting) return
    setInvoiceNo('')
    setIssuedDate(new Date())
    setAdminRemark('')
    setFile(null)
    props.onOpenChange(false)
  }

  const onFileChange = (nextFile: File | null) => {
    if (!nextFile) {
      setFile(null)
      return
    }
    if (!ACCEPTED_MIME_TYPES.has(nextFile.type)) {
      toast.error(t('Invoice file must be a PDF or image up to 10 MB'))
      return
    }
    if (nextFile.size > INVOICE_MAX_FILE_BYTES) {
      toast.error(t('Invoice file must be a PDF or image up to 10 MB'))
      return
    }
    setFile(nextFile)
  }

  const submit = async () => {
    if (!props.invoice) return
    const trimmedNo = invoiceNo.trim()
    if (!trimmedNo) {
      toast.error(t('Invoice number is required'))
      return
    }
    if (!file) {
      toast.error(t('Invoice file is required'))
      return
    }
    setSubmitting(true)
    try {
      const issuedAt = issuedDate
        ? Math.floor(
            new Date(
              issuedDate.getFullYear(),
              issuedDate.getMonth(),
              issuedDate.getDate()
            ).getTime() / 1000
          )
        : undefined
      const response = await issueInvoice(props.invoice.id, {
        invoice_no: trimmedNo,
        issued_at: issuedAt,
        admin_remark: adminRemark.trim() || undefined,
        file,
      })
      requireServerSuccess(response)
      if (response.data?.email_sent) {
        toast.success(t('Invoice issued and notification email sent'))
      } else {
        toast.warning(t('Invoice issued but notification email failed'))
      }
      await queryClient.invalidateQueries({ queryKey: ['admin-invoices'] })
      await queryClient.invalidateQueries({ queryKey: ['admin-invoice-detail'] })
      setInvoiceNo('')
      setIssuedDate(new Date())
      setAdminRemark('')
      setFile(null)
      props.onOpenChange(false)
    } catch (error) {
      handleServerError(error, t('Failed to issue invoice'))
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
      title={t('Issue invoice')}
      description={
        props.invoice
          ? t('Fill in the invoice details for {{requestNo}}', {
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
          <Button type='button' disabled={submitting} onClick={submit}>
            {submitting ? t('Submitting...') : t('Issue invoice')}
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <div className='space-y-2'>
          <Label htmlFor='invoice-no'>{t('Invoice number')}</Label>
          <Input
            id='invoice-no'
            value={invoiceNo}
            onChange={(event) => setInvoiceNo(event.target.value)}
            maxLength={64}
            autoComplete='off'
          />
        </div>
        <div className='space-y-2'>
          <Label>{t('Issue date')}</Label>
          <DatePicker selected={issuedDate} onSelect={setIssuedDate} />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='invoice-admin-remark'>{t('Admin remark')}</Label>
          <Textarea
            id='invoice-admin-remark'
            value={adminRemark}
            onChange={(event) => setAdminRemark(event.target.value)}
            rows={2}
            maxLength={500}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='invoice-file'>{t('Invoice file')}</Label>
          <Input
            id='invoice-file'
            type='file'
            accept='.pdf,image/png,image/jpeg,image/webp'
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
          />
          <p className='text-muted-foreground text-xs'>
            {t('PDF, PNG, JPEG, or WebP, up to 10 MB.')}
          </p>
        </div>
      </div>
    </Dialog>
  )
}
