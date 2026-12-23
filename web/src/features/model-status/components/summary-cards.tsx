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
import { useTranslation } from 'react-i18next'

import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'

type SummaryCardsProps = {
  groupCount: number
  healthyCount: number
  problemCount: number
  noRecordCount: number
}

function SummaryCard(props: {
  label: string
  value: number
  valueClassName?: string
  barClassName: string
}) {
  return (
    <Card className='relative overflow-hidden py-1.5'>
      {/* 左侧色条：按可用/异常等语义区分，比堆字更容易一眼扫到。 */}
      <span
        aria-hidden='true'
        className={cn(
          'absolute inset-y-0 left-0 w-0.5',
          props.barClassName
        )}
      />
      <CardContent className='px-3'>
        <p className='text-muted-foreground text-[11px] font-medium'>
          {props.label}
        </p>
        <p
          className={cn(
            'mt-0.5 text-xl leading-none font-semibold tabular-nums',
            props.valueClassName
          )}
        >
          {props.value}
        </p>
      </CardContent>
    </Card>
  )
}

/** 页面顶部的四个聚合数字：分组数、可用模型、异常模型、无记录模型。 */
export function SummaryCards(props: SummaryCardsProps) {
  const { t } = useTranslation()

  return (
    <div className='grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4'>
      <SummaryCard
        label={t('Model Status: groups')}
        value={props.groupCount}
        barClassName='bg-primary'
      />
      <SummaryCard
        label={t('Model Status: healthy models')}
        value={props.healthyCount}
        valueClassName='text-emerald-600 dark:text-emerald-400'
        barClassName='bg-emerald-500'
      />
      <SummaryCard
        label={t('Model Status: problem models')}
        value={props.problemCount}
        valueClassName={
          props.problemCount > 0 ? 'text-destructive' : undefined
        }
        barClassName={
          props.problemCount > 0 ? 'bg-destructive' : 'bg-muted-foreground/30'
        }
      />
      <SummaryCard
        label={t('Model Status: no record models')}
        value={props.noRecordCount}
        valueClassName='text-muted-foreground'
        barClassName='bg-muted-foreground/30'
      />
    </div>
  )
}
