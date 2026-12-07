package app.wordaday.russian

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Alarms are cleared on reboot, and 06:00 moves when the clock or time zone changes,
 * so work out the next new-word time again and redraw the widget.
 */
class SystemEventsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED ->
                Store.update(context) { e, s, now -> s.copy(nextWordAt = e.nextBoundary(now)) }
        }
        WordWidgetProvider.refreshAll(context)
    }
}
