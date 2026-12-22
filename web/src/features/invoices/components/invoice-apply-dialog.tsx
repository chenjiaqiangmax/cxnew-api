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
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { EmptyState } from '@/components/empty-state'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Textarea } from '@/components/ui/textarea'
import { useDebounce } from '@/hooks/use-debounce'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatTimestamp } from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import {
  createInvoice,
  getEligibleTopUps,
  getInvoiceTitles,
} from '../api'
import { INVOICE_TYPE_OPTIONS, INVOICE_TITLE_TYPE_OPTIONS } from '../constants'
import {
  INVOICE_APPLY_DEFAULT_VALUES,
  invoiceApplySchema,
  titleToApplyValues,
  type InvoiceApplyFormValues,
} from '../lib/invoice-form'
import type { EligibleTopUp, InvoiceTitleType } from '../types'

type InvoiceApplyDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onManageTitles: () => void
}

const PAGE_SIZE = 10

function sumSelected(selected: Record<number, EligibleTopUp>) {
  let cents = 0
  for (const item of Object.values(selected)) {
    cents += Math.round(item.money * 100)
  }
  return cents / 100
}

export function InvoiceApplyDialog(props: InvoiceApplyDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const authUser = useAuthStore((state) => state.auth.user)
  const [submitting, setSubmitting] = useState(false)
  const [topUpKeyword, setTopUpKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Record<number, EligibleTopUp>>({})
  const debouncedKeyword = useDebounce(topUpKeyword, 400)

  const form = useForm<InvoiceApplyFormValues>({
    resolver: zodResolver(invoiceApplySchema),
    defaultValues: INVOICE_APPLY_DEFAULT_VALUES,
  })

  const invoiceType = form.watch('invoice_type')
  const titleType = form.watch('title_type')

  const { data: titles = [] } = useQuery({
    queryKey: ['invoice-titles'],
    queryFn: async () => {
      const res = requireServerSuccess(await getInvoiceTitles())
      return res.data ?? []
    },
    enabled: props.open,
  })

  const {
    data: topUpsPage,
    isLoading: topUpsLoading,
    isFetching: topUpsFetching,
  } = useQuery({
    queryKey: ['invoice-eligible-topups', page, debouncedKeyword],
    queryFn: async () => {
      const res = requireServerSuccess(
        await getEligibleTopUps({
          p: page,
          page_size: PAGE_SIZE,
          keyword: debouncedKeyword || undefined,
        })
      )
      return res.data
    },
    enabled: props.open,
    placeholderData: (previous) => previous,
  })

  useEffect(() => {
    if (!props.open) return
    setSelected({})
    setTopUpKeyword('')
    setPage(1)
    form.reset({
      ...INVOICE_APPLY_DEFAULT_VALUES,
      email: authUser?.email ?? '',
    })
    // Reset only when the dialog opens; form/auth objects change on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open])

  useEffect(() => {
    setPage(1)
  }, [debouncedKeyword])

  const topUps = useMemo(() => topUpsPage?.items ?? [], [topUpsPage])
  const total = topUpsPage?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const selectedCount = Object.keys(selected).length
  const selectedAmount = sumSelected(selected)

  const toggleTopUp = (topUp: EligibleTopUp, checked: boolean) => {
    setSelected((prev) => {
      const next = { ...prev }
      if (checked) next[topUp.id] = topUp
      else delete next[topUp.id]
      return next
    })
  }

  const applyTitle = (titleId: string) => {
    if (titleId === 'none') {
      form.setValue('title_id', 0)
      return
    }
    const title = titles.find((item) => String(item.id) === titleId)
    if (!title) return
    const values = titleToApplyValues(title)
    form.setValue('title_id', values.title_id ?? title.id)
    if (values.title_type) form.setValue('title_type', values.title_type)
    form.setValue('title', values.title ?? '')
    form.setValue('tax_no', values.tax_no ?? '')
    form.setValue('registered_address', values.registered_address ?? '')
    form.setValue('registered_phone', values.registered_phone ?? '')
    form.setValue('bank_name', values.bank_name ?? '')
    form.setValue('bank_account', values.bank_account ?? '')
    if (values.email) form.setValue('email', values.email)
  }

  const close = () => {
    if (submitting) return
    props.onOpenChange(false)
  }

  const onSubmit = async (values: InvoiceApplyFormValues) => {
    if (selectedCount === 0) {
      toast.error(t('Please select at least one top-up order'))
      return
    }
    setSubmitting(true)
    try {
      const response = await createInvoice({
        ...values,
        top_up_ids: Object.keys(selected).map((id) => Number(id)),
      })
      requireServerSuccess(response)
      toast.success(t('Invoice request submitted'))
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-invoices'] }),
        queryClient.invalidateQueries({ queryKey: ['invoice-eligible-topups'] }),
      ])
      props.onOpenChange(false)
    } catch (error) {
      handleServerError(error, t('Failed to submit invoice request'))
    } finally {
      setSubmitting(false)
    }
  }

  const titleItems = [
    { value: 'none', label: t('Do not use a saved title') },
    ...titles.map((title) => ({
      value: String(title.id),
      label: title.tax_no
        ? `${title.title} (${title.tax_no.slice(-4)})`
        : title.title,
    })),
  ]

  const titleTypeItems = INVOICE_TITLE_TYPE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  const invoiceTypeItems = INVOICE_TYPE_OPTIONS.map((option) => ({
    value: option.value,
    label: t(option.labelKey),
  }))
  const showSpecialFields = invoiceType === 'special'

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) close()
        else props.onOpenChange(true)
      }}
      title={t('Apply for invoice')}
      description={t(
        'Select completed top-up orders and fill in the invoice details.'
      )}
      contentClassName='flex max-h-(--dialog-available-height) flex-col max-sm:w-screen max-sm:max-w-none max-sm:rounded-none sm:max-w-3xl'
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
            type='submit'
            form='invoice-apply-form'
            disabled={submitting || selectedCount === 0}
          >
            {submitting ? t('Submitting...') : t('Submit request')}
          </Button>
        </>
      }
    >
      <Form {...form}>
        <form
          id='invoice-apply-form'
          className='space-y-5 py-1'
          onSubmit={form.handleSubmit(onSubmit)}
        >
          <section className='space-y-3'>
            <div className='flex items-center justify-between gap-2'>
              <h4 className='text-sm font-medium'>
                {t('Select top-up orders')}
              </h4>
              <span className='text-muted-foreground text-xs'>
                {t('Selected {{count}} orders, total {{amount}}', {
                  count: selectedCount,
                  amount: formatLocalCurrencyAmount(selectedAmount, {
                    digitsLarge: 2,
                    digitsSmall: 2,
                    abbreviate: false,
                  }),
                })}
              </span>
            </div>
            <div className='relative'>
              <Search className='text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
              <Input
                value={topUpKeyword}
                onChange={(event) => setTopUpKeyword(event.target.value)}
                placeholder={t('Search by order number...')}
                className='pl-9'
              />
            </div>
            {topUpsLoading && (
              <div className='space-y-2'>
                {[1, 2, 3].map((item) => (
                  <Skeleton key={item} className='h-12 w-full' />
                ))}
              </div>
            )}
            {!topUpsLoading && topUps.length === 0 && (
              <EmptyState
                title={t('No eligible top-up orders')}
                description={t(
                  'Only completed top-up orders without an active invoice request can be selected.'
                )}
                bordered
                className='min-h-0 py-6'
              />
            )}
            {!topUpsLoading && topUps.length > 0 && (
              <div className='divide-y rounded-lg border'>
                {topUps.map((topUp) => {
                  const checked = topUp.id in selected
                  return (
                    <label
                      key={topUp.id}
                      className='flex cursor-pointer items-center gap-3 px-3 py-2.5'
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(value) =>
                          toggleTopUp(topUp, value === true)
                        }
                        aria-label={topUp.trade_no}
                      />
                      <div className='min-w-0 flex-1'>
                        <div className='truncate font-mono text-xs'>
                          {topUp.trade_no}
                        </div>
                        <div className='text-muted-foreground text-xs'>
                          {formatTimestamp(topUp.complete_time || topUp.create_time)}
                          {topUp.payment_method
                            ? ` · ${topUp.payment_method}`
                            : ''}
                        </div>
                      </div>
                      <div className='shrink-0 text-sm font-semibold'>
                        {formatLocalCurrencyAmount(topUp.money, {
                          digitsLarge: 2,
                          digitsSmall: 2,
                          abbreviate: false,
                        })}
                      </div>
                    </label>
                  )
                })}
              </div>
            )}
            {totalPages > 1 && (
              <div className='flex items-center justify-between text-xs'>
                <span className='text-muted-foreground'>
                  {t('Page {{page}} / {{total}}', {
                    page,
                    total: totalPages,
                  })}
                </span>
                <div className='flex items-center gap-1'>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    disabled={page <= 1 || topUpsFetching}
                    aria-label={t('Previous page')}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    type='button'
                    variant='outline'
                    size='icon-sm'
                    disabled={page >= totalPages || topUpsFetching}
                    aria-label={t('Next page')}
                    onClick={() =>
                      setPage((prev) => Math.min(totalPages, prev + 1))
                    }
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            )}
          </section>

          <section className='space-y-4'>
            <div className='flex items-center justify-between gap-2'>
              <h4 className='text-sm font-medium'>{t('Invoice details')}</h4>
              <Button
                type='button'
                variant='link'
                size='sm'
                className='h-auto p-0'
                onClick={props.onManageTitles}
              >
                {t('Manage titles')}
              </Button>
            </div>
            <FormField
              control={form.control}
              name='title_id'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Saved invoice title')}</FormLabel>
                  <Select
                    items={titleItems}
                    value={field.value > 0 ? String(field.value) : 'none'}
                    onValueChange={(value) => {
                      if (value) applyTitle(value)
                    }}
                  >
                    <FormControl>
                      <SelectTrigger className='w-full'>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        {titleItems.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className='grid gap-4 sm:grid-cols-2'>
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
                        if (!value) return
                        if (value === 'personal' && invoiceType === 'special') {
                          form.setValue('invoice_type', 'normal')
                        }
                        field.onChange(value as InvoiceTitleType)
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
                            <SelectItem key={option.value} value={option.value}>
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
                name='invoice_type'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Invoice type')}</FormLabel>
                    <Select
                      items={invoiceTypeItems}
                      value={field.value}
                      onValueChange={(value) => {
                        if (!value) return
                        if (value === 'special') form.setValue('title_type', 'company')
                        field.onChange(value)
                      }}
                    >
                      <FormControl>
                        <SelectTrigger className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent alignItemWithTrigger={false}>
                        <SelectGroup>
                          {INVOICE_TYPE_OPTIONS.map((option) => (
                            <SelectItem
                              key={option.value}
                              value={option.value}
                              disabled={
                                option.value === 'special' &&
                                titleType === 'personal'
                              }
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
            </div>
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
            {showSpecialFields && (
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
            )}
            <FormField
              control={form.control}
              name='email'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Invoice email')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      type='email'
                      autoComplete='off'
                      placeholder={t('Receives the invoice notification email')}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='remark'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Remark')}</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      rows={2}
                      placeholder={t('Optional')}
                      className='min-h-16'
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </section>
        </form>
      </Form>
    </Dialog>
  )
}
