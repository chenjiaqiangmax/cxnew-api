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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'

import {
  createInvoiceTitle,
  deleteInvoiceTitle,
  getInvoiceTitles,
  updateInvoiceTitle,
} from '../api'
import {
  getInvoiceTitleTypeLabelKey,
  INVOICE_MAX_TITLES,
  INVOICE_TITLE_TYPE_OPTIONS,
} from '../constants'
import {
  titleFormSchema,
  titleToFormValues,
  TITLE_FORM_DEFAULT_VALUES,
  type TitleFormValues,
} from '../lib/invoice-form'
import type { InvoiceTitle, InvoiceTitleType } from '../types'

type InvoiceTitlesDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function InvoiceTitlesDialog(props: InvoiceTitlesDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<InvoiceTitle | 'new' | null>(null)
  const [deleting, setDeleting] = useState<InvoiceTitle | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [deletingBusy, setDeletingBusy] = useState(false)

  const form = useForm<TitleFormValues>({
    resolver: zodResolver(titleFormSchema),
    defaultValues: TITLE_FORM_DEFAULT_VALUES,
  })

  const { data: titles = [], isLoading } = useQuery({
    queryKey: ['invoice-titles'],
    queryFn: async () => {
      const res = requireServerSuccess(await getInvoiceTitles())
      return res.data ?? []
    },
    enabled: props.open,
  })

  const closeDialog = () => {
    if (submitting) return
    setEditing(null)
    props.onOpenChange(false)
  }

  const startCreate = () => {
    form.reset(TITLE_FORM_DEFAULT_VALUES)
    setEditing('new')
  }

  const startEdit = (title: InvoiceTitle) => {
    form.reset(titleToFormValues(title))
    setEditing(title)
  }

  const cancelEdit = () => {
    setEditing(null)
  }

  const onSubmit = async (values: TitleFormValues) => {
    setSubmitting(true)
    try {
      const response =
        editing && editing !== 'new'
          ? await updateInvoiceTitle(editing.id, values)
          : await createInvoiceTitle(values)
      requireServerSuccess(response)
      toast.success(t('Saved'))
      await queryClient.invalidateQueries({ queryKey: ['invoice-titles'] })
      setEditing(null)
    } catch (error) {
      handleServerError(error, t('Failed to save'))
    } finally {
      setSubmitting(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setDeletingBusy(true)
    try {
      const response = await deleteInvoiceTitle(deleting.id)
      requireServerSuccess(response)
      toast.success(t('Deleted'))
      await queryClient.invalidateQueries({ queryKey: ['invoice-titles'] })
      setDeleting(null)
    } catch (error) {
      handleServerError(error, t('Failed to delete'))
    } finally {
      setDeletingBusy(false)
    }
  }

  const titleTypeItems = INVOICE_TITLE_TYPE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))

  return (
    <>
      <Dialog
        open={props.open}
        onOpenChange={(open) => {
          if (!open) closeDialog()
          else props.onOpenChange(true)
        }}
        title={t('Invoice titles')}
        description={t(
          'Save commonly used invoice titles and pick one when applying.'
        )}
        contentClassName='flex max-h-(--dialog-available-height) flex-col max-sm:w-screen max-sm:max-w-none max-sm:rounded-none sm:max-w-3xl'
        contentHeight='auto'
        footer={
          <Button
            type='button'
            variant='outline'
            disabled={submitting}
            onClick={closeDialog}
          >
            {t('Close')}
          </Button>
        }
      >
        <div className='min-h-0 space-y-4'>
          {editing ? (
            <Form {...form}>
              <form
                className='space-y-4 rounded-lg border p-3 sm:p-4'
                onSubmit={form.handleSubmit(onSubmit)}
              >
                <div className='flex items-center justify-between'>
                  <h4 className='text-sm font-medium'>
                    {editing === 'new'
                      ? t('Add invoice title')
                      : t('Edit invoice title')}
                  </h4>
                </div>
                <FormField
                  control={form.control}
                  name='title_type'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Title type')}</FormLabel>
                      <Select
                        items={titleTypeItems}
                        value={field.value}
                        onValueChange={(value) => {
                          if (value) field.onChange(value as InvoiceTitleType)
                        }}
                      >
                        <FormControl>
                          <SelectTrigger className='w-full'>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectGroup>
                            {INVOICE_TITLE_TYPE_OPTIONS.map((option) => (
                              <SelectItem
                                key={option.value}
                                value={option.value}
                              >
                                {t(option.labelKey)}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='title'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Invoice title')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          autoComplete='off'
                          placeholder={t('Company or personal name')}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name='tax_no'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Tax number')}</FormLabel>
                      <FormControl>
                        <Input {...field} autoComplete='off' />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className='grid gap-4 sm:grid-cols-2'>
                  <FormField
                    control={form.control}
                    name='registered_address'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Registered address')}</FormLabel>
                        <FormControl>
                          <Input {...field} autoComplete='off' />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='registered_phone'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Registered phone')}</FormLabel>
                        <FormControl>
                          <Input {...field} autoComplete='off' />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='bank_name'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Bank name')}</FormLabel>
                        <FormControl>
                          <Input {...field} autoComplete='off' />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='bank_account'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Bank account')}</FormLabel>
                        <FormControl>
                          <Input {...field} autoComplete='off' />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name='email'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Default invoice email')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type='email'
                          autoComplete='off'
                          placeholder={t('Optional')}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className='flex justify-end gap-2'>
                  <Button
                    type='button'
                    variant='outline'
                    disabled={submitting}
                    onClick={cancelEdit}
                  >
                    {t('Cancel')}
                  </Button>
                  <Button type='submit' disabled={submitting}>
                    {submitting ? t('Saving...') : t('Save')}
                  </Button>
                </div>
              </form>
            </Form>
          ) : (
            <div className='flex items-center justify-between'>
              <p className='text-muted-foreground text-xs'>
                {t('{{count}} / {{max}} saved', {
                  count: titles.length,
                  max: INVOICE_MAX_TITLES,
                })}
              </p>
              <Button
                type='button'
                size='sm'
                onClick={startCreate}
                disabled={titles.length >= INVOICE_MAX_TITLES}
              >
                <Plus data-icon='inline-start' />
                {t('Add invoice title')}
              </Button>
            </div>
          )}

          {isLoading && (
            <div className='space-y-2'>
              {[1, 2, 3].map((item) => (
                <Skeleton key={item} className='h-16 w-full' />
              ))}
            </div>
          )}

          {!isLoading && titles.length === 0 && (
            <EmptyState
              title={t('No saved invoice titles')}
              description={t(
                'Add a title to fill invoice details quickly next time.'
              )}
              bordered
            />
          )}

          {!isLoading && titles.length > 0 && (
            <div className='max-h-[min(50vh,420px)] space-y-2 overflow-y-auto pr-1'>
              {titles.map((title) => (
                <div
                  key={title.id}
                  className='flex items-start justify-between gap-3 rounded-lg border p-3'
                >
                  <div className='min-w-0 flex-1 space-y-1'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='truncate font-medium'>
                        {title.title}
                      </span>
                      <StatusBadge
                        label={t(getInvoiceTitleTypeLabelKey(title.title_type))}
                        variant='neutral'
                        copyable={false}
                      />
                    </div>
                    {title.tax_no && (
                      <div className='text-muted-foreground text-xs'>
                        {t('Tax number')}: {title.tax_no}
                      </div>
                    )}
                    {title.email && (
                      <div className='text-muted-foreground text-xs'>
                        {title.email}
                      </div>
                    )}
                  </div>
                  <div className='flex shrink-0 items-center gap-1'>
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon-sm'
                      aria-label={t('Edit')}
                      onClick={() => startEdit(title)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon-sm'
                      aria-label={t('Delete')}
                      onClick={() => setDeleting(title)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open && !deletingBusy) setDeleting(null)
        }}
        title={t('Delete invoice title')}
        desc={
          t('Delete "{{title}}"? Existing invoice requests are not affected.', {
            title: deleting?.title ?? '',
          }) as string
        }
        destructive
        isLoading={deletingBusy}
        confirmText={t('Delete')}
        handleConfirm={confirmDelete}
      />
    </>
  )
}
