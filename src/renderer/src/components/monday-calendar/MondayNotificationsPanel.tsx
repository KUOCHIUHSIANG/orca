import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useDetachedPageOpen } from '../detached-pages/detached-pages-store'
import { MondayNotificationList, useMondayNotificationRefresh } from './MondayNotificationList'
import {
  sendMondayPageRequest,
  toMondayNotificationTarget,
  type MondayPageRequest
} from './monday-page-requests'
import { useMondayNotifications } from './use-monday-notifications'

/** The right sidebar's monday notifications, so they show without switching to the Monday page. */
export default function MondayNotificationsPanel({
  isVisible
}: {
  isVisible: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useMondayNotifications()
  const { refreshing, refresh, refreshIfStale } = useMondayNotificationRefresh(state)
  const mondayDetached = useDetachedPageOpen('monday')
  const [now, setNow] = useState(() => Date.now())
  const onShown = useEffectEvent(() => {
    const shownAt = Date.now()
    setNow(shownAt)
    refreshIfStale(shownAt)
  })
  useEffect(() => {
    if (isVisible) {
      onShown()
    }
  }, [isVisible])
  // Why: the panel stays open for hours, so relative times move on with each poll instead of a clock.
  useEffect(() => {
    setNow(Date.now())
  }, [state])

  if (!state) {
    return null
  }
  const send = (request: MondayPageRequest): void => sendMondayPageRequest(request, mondayDetached)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <MondayNotificationList
        variant="sidebar"
        title={t('auto.components.mondayCalendar.notifications.sidebarTab', 'Monday notifications')}
        state={state}
        now={now}
        refreshing={refreshing}
        onRefresh={refresh}
        onReveal={(notification) =>
          send({ type: 'reveal', target: toMondayNotificationTarget(notification) })
        }
        onOpenInOrcaBrowser={(notification) =>
          send({ type: 'open-in-orca-browser', target: toMondayNotificationTarget(notification) })
        }
        onOpenSettings={() => send({ type: 'open-settings' })}
      />
    </div>
  )
}
