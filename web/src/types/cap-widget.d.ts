import type * as React from 'react'
import type { CapWidget as CapWidgetElement } from 'cap-widget'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'cap-widget': React.DetailedHTMLProps<
        React.HTMLAttributes<CapWidgetElement>,
        CapWidgetElement
      > & {
        'data-cap-api-endpoint'?: string
      }
    }
  }
}
