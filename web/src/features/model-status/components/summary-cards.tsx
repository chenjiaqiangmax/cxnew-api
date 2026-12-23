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
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Layers3,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent } from '@/components/ui/card'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

type SummaryCardsProps = {
  groupCount: number
  healthyCount: number
  problemCount: number
  noRecordCount: number
}

/** 数值和标签保持同一行，颜色和图标只辅助区分状态。 */
function SummaryCard(props: {
  label: string
  value: number
  icon: LucideIcon
  tone: string
  alert?: boolean
}) {
  const Icon = props.icon
  return (
    <Card
      className={cn(
        'min-w-0 rounded-none py-1.5 ring-0',
        props.alert && 'bg-linear-to-l from-destructive/8 to-card'
      )}
    >
      <CardContent className='flex min-h-9 flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 sm:px-3'>
        <Icon
          aria-hidden='true'
          className={cn('size-4 shrink-0', props.tone)}
        />
        <span className='text-muted-foreground min-w-0 flex-1 text-xs font-medium wrap-anywhere'>
          {props.label}
        </span>
        <strong
          className={cn(
            'ml-auto text-xl leading-6 font-semibold tabular-nums wrap-anywhere',
            props.alert && 'text-destructive'
          )}
        >
          {formatNumber(props.value)}
        </strong>
      </CardContent>
    </Card>
  )
}

/** 细分隔线把四个指标连为一个整体，手机上只占两行。 */
export function SummaryCards(props: SummaryCardsProps) {
  const { t } = useTranslation()
  const hasProblems = props.problemCount > 0
  return (
    <div className='bg-border ring-foreground/10 grid grid-cols-2 gap-px overflow-hidden rounded-lg shadow-xs ring-1 lg:grid-cols-4'>
      <SummaryCard
        label={t('Model Status: groups')}
        value={props.groupCount}
        icon={Layers3}
        tone='text-primary'
      />
      <SummaryCard
        label={t('Model Status: healthy models')}
        value={props.healthyCount}
        icon={CircleCheck}
        tone='text-success'
      />
      <SummaryCard
        label={t('Model Status: problem models')}
        value={props.problemCount}
        icon={CircleAlert}
        tone={hasProblems ? 'text-destructive' : 'text-muted-foreground'}
        alert={hasProblems}
      />
      <SummaryCard
        label={t('Model Status: no record models')}
        value={props.noRecordCount}
        icon={CircleDashed}
        tone='text-muted-foreground'
      />
    </div>
  )
}
