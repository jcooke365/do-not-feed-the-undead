package app.wordaday.russian

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews

class WordWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        refreshAll(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            ACTION_LEARNED -> {
                Store.update(context) { e, s, now -> e.markLearned(s, now) }
                refreshAll(context)
            }
            ACTION_SKIP -> {
                Store.update(context) { e, s, now -> e.skip(s, now) }
                refreshAll(context)
            }
            ACTION_NEW_DAY -> refreshAll(context)
            else -> super.onReceive(context, intent)
        }
    }

    companion object {
        const val ACTION_LEARNED = "app.wordaday.russian.LEARNED"
        const val ACTION_SKIP = "app.wordaday.russian.SKIP"
        const val ACTION_NEW_DAY = "app.wordaday.russian.NEW_DAY"

        /** Brings the state up to date, schedules the next 06:00 and redraws every widget. */
        fun refreshAll(context: Context) {
            val state = Store.current(context)
            Scheduler.schedule(context, state.nextWordAt)
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, WordWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val views = render(context, state)
            manager.updateAppWidget(ids, views)
        }

        private fun render(context: Context, state: State): RemoteViews {
            val engine = Store.engine(context)
            val v = RemoteViews(context.packageName, R.layout.widget_word)
            val word = engine.word(state.currentId)

            v.setTextViewText(
                R.id.level,
                context.getString(R.string.level_line, engine.level(state), state.learned.size),
            )

            if (word == null) {
                v.setTextViewText(R.id.word, context.getString(R.string.all_done_word))
                v.setTextViewText(R.id.phonetic, "")
                v.setTextViewText(R.id.definition, context.getString(R.string.all_done_text, engine.words.size))
                v.setTextViewText(R.id.sentence, "")
                v.setTextViewText(R.id.translation, "")
                v.setViewVisibility(R.id.actions, View.GONE)
                v.setViewVisibility(R.id.waiting, View.GONE)
            } else {
                v.setTextViewText(R.id.word, word.word)
                v.setTextViewText(R.id.phonetic, "[${word.phonetic}]")
                v.setTextViewText(R.id.definition, "${word.pos} · ${word.definition}")
                v.setTextViewText(R.id.sentence, word.sentence)
                v.setTextViewText(R.id.translation, word.translation)

                if (state.learnedToday) {
                    v.setViewVisibility(R.id.actions, View.GONE)
                    v.setViewVisibility(R.id.waiting, View.VISIBLE)
                    // The countdown ticks on its own; the 06:00 alarm brings the next word.
                    val base = SystemClock.elapsedRealtime() + (state.nextWordAt - System.currentTimeMillis())
                    v.setChronometer(R.id.countdown, base, null, true)
                    v.setChronometerCountDown(R.id.countdown, true)
                } else {
                    v.setViewVisibility(R.id.actions, View.VISIBLE)
                    v.setViewVisibility(R.id.waiting, View.GONE)
                    v.setChronometer(R.id.countdown, SystemClock.elapsedRealtime(), null, false)
                }
            }

            v.setOnClickPendingIntent(R.id.btn_learned, broadcast(context, ACTION_LEARNED, 1))
            v.setOnClickPendingIntent(R.id.btn_skip, broadcast(context, ACTION_SKIP, 2))
            val history = openApp(context, 3, showHistory = true)
            v.setOnClickPendingIntent(R.id.btn_history, history)
            v.setOnClickPendingIntent(R.id.btn_history_waiting, history)
            v.setOnClickPendingIntent(R.id.card, openApp(context, 4, showHistory = false))
            return v
        }

        private fun broadcast(context: Context, action: String, code: Int): PendingIntent =
            PendingIntent.getBroadcast(
                context, code,
                Intent(context, WordWidgetProvider::class.java).setAction(action),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )

        private fun openApp(context: Context, code: Int, showHistory: Boolean): PendingIntent =
            PendingIntent.getActivity(
                context, code,
                Intent(context, MainActivity::class.java)
                    .putExtra(MainActivity.EXTRA_SHOW_HISTORY, showHistory)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
    }
}
