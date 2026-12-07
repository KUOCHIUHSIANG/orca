import { useState } from 'react'
import { Bell } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { MondayNotification } from '../../../../shared/monday-notification-types'
import { MondayNotificationList, useMondayNotificationRefresh } from './MondayNotificationList'
import { useMondayNotifications } from './use-monday-notifications'

export function MondayNotificationsButton(props: {
  /** Finds the task on the calendar, or opens it in the Orca browser when it isn't there. */
  onRevealNotification: (notification: MondayNotification) => void
  onOpenInOrcaBrowser: (notification: MondayNotification) => void
  onOpenSettings: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const state = useMondayNotifications()
  const { refreshing, refresh, refreshIfStale } = useMondayNotificationRefresh(state)
  const [open, setOpen] = useState(false)
  // Relative times only need to be right when the list is shown, so no ticking clock.
  const [now, setNow] = useState(() => Date.now())
  if (!state) {
    return null
  }
  const unread = state.unreadCount
  const label = t('auto.components.mondayCalendar.notifications.title', 'Notifications')

  const changeOpen = (next: boolean): void => {
    setOpen(next)
    if (next) {
      const openedAt = Date.now()
      setNow(openedAt)
      refreshIfStale(openedAt)
    }
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="relative"
              aria-label={
                unread > 0
                  ? t(
                      'auto.components.mondayCalendar.notifications.titleWithUnread',
                      'Notifications, {{value0}} unread',
                      { value0: unread }
                    )
                  : label
              }
            >
              <Bell />
              {unread > 0 ? (
                <Badge className="pointer-events-none absolute -top-1 -right-1 h-4 min-w-4 px-1 py-0 text-3xs tabular-nums">
                  {unread > 99 ? '99+' : unread}
                </Badge>
              ) : null}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-96 p-0">
        <MondayNotificationList
          variant="popover"
          title={label}
          state={state}
          now={now}
          refreshing={refreshing}
          onRefresh={refresh}
          onReveal={props.onRevealNotification}
          onOpenInOrcaBrowser={props.onOpenInOrcaBrowser}
          onOpenSettings={props.onOpenSettings}
          onLeave={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  )
}
