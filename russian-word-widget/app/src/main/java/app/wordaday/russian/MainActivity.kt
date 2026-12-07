package app.wordaday.russian

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.Typeface
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.Button
import android.widget.Chronometer
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Opens from the widget: today's word in full, the buttons, and the last 7 words. */
class MainActivity : Activity() {

    private lateinit var scroll: ScrollView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        scroll = findViewById(R.id.scroll)

        findViewById<Button>(R.id.btn_learned).setOnClickListener {
            Store.update(this) { e, s, now -> e.markLearned(s, now) }
            WordWidgetProvider.refreshAll(this)
            render()
        }
        findViewById<Button>(R.id.btn_skip).setOnClickListener {
            Store.update(this) { e, s, now -> e.skip(s, now) }
            WordWidgetProvider.refreshAll(this)
            render()
        }
        findViewById<Button>(R.id.btn_add_widget).setOnClickListener {
            val manager = getSystemService(AppWidgetManager::class.java)
            manager.requestPinAppWidget(ComponentName(this, WordWidgetProvider::class.java), null, null)
        }
        findViewById<Chronometer>(R.id.countdown).setOnChronometerTickListener { c ->
            if (c.base <= SystemClock.elapsedRealtime()) render()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        WordWidgetProvider.refreshAll(this)
        render()
        if (intent.getBooleanExtra(EXTRA_SHOW_HISTORY, false)) {
            val target = findViewById<View>(R.id.history_title)
            scroll.post { scroll.smoothScrollTo(0, target.top) }
            intent.removeExtra(EXTRA_SHOW_HISTORY)
        }
    }

    private fun render() {
        val engine = Store.engine(this)
        val state = Store.current(this)
        val word = engine.word(state.currentId)

        findViewById<TextView>(R.id.level).text =
            getString(R.string.level_line, engine.level(state), state.learned.size)

        val actions = findViewById<View>(R.id.actions)
        val waiting = findViewById<View>(R.id.waiting)
        val countdown = findViewById<Chronometer>(R.id.countdown)

        if (word == null) {
            findViewById<TextView>(R.id.word).text = getString(R.string.all_done_word)
            findViewById<TextView>(R.id.phonetic).text = ""
            findViewById<TextView>(R.id.definition).text = getString(R.string.all_done_text, engine.words.size)
            findViewById<TextView>(R.id.sentence).text = ""
            findViewById<TextView>(R.id.translation).text = ""
            actions.visibility = View.GONE
            waiting.visibility = View.GONE
            countdown.stop()
        } else {
            findViewById<TextView>(R.id.word).text = word.word
            findViewById<TextView>(R.id.phonetic).text = "[${word.phonetic}]"
            findViewById<TextView>(R.id.definition).text = "${word.pos} · ${word.definition}"
            findViewById<TextView>(R.id.sentence).text = word.sentence
            findViewById<TextView>(R.id.translation).text = word.translation
            if (state.learnedToday) {
                actions.visibility = View.GONE
                waiting.visibility = View.VISIBLE
                countdown.isCountDown = true
                countdown.base = SystemClock.elapsedRealtime() + (state.nextWordAt - System.currentTimeMillis())
                countdown.start()
            } else {
                actions.visibility = View.VISIBLE
                waiting.visibility = View.GONE
                countdown.stop()
            }
        }

        renderHistory(engine, state)
    }

    private fun renderHistory(engine: WordEngine, state: State) {
        val list = findViewById<LinearLayout>(R.id.history)
        list.removeAllViews()
        if (state.history.isEmpty()) {
            list.addView(text(getString(R.string.history_empty), 15f, secondary = true))
            return
        }
        val fmt = DateTimeFormatter.ofPattern("EEE d MMM")
        for (h in state.history) {
            val w = engine.word(h.wordId) ?: continue
            val date = Instant.ofEpochMilli(h.atMillis).atZone(ZoneId.systemDefault()).format(fmt)
            val label = when (h.outcome) {
                Outcome.LEARNED -> getString(R.string.outcome_learned)
                Outcome.SKIPPED -> getString(R.string.outcome_skipped)
                Outcome.NOT_CONFIRMED -> getString(R.string.outcome_missed)
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setBackgroundResource(R.drawable.history_row_bg)
                val pad = dp(14)
                setPadding(pad, dp(12), pad, dp(12))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(10) }
            }
            row.addView(text("$label · $date · Level ${w.level}", 12f, secondary = true))
            row.addView(text(w.word, 22f, bold = true))
            row.addView(text("[${w.phonetic}]", 14f, secondary = true, italic = true))
            row.addView(text("${w.pos} · ${w.definition}", 15f))
            row.addView(text(w.sentence, 15f).apply { setPadding(0, dp(6), 0, 0) })
            row.addView(text(w.translation, 13f, secondary = true, italic = true))
            list.addView(row)
        }
    }

    private fun text(
        s: String, sp: Float, bold: Boolean = false, italic: Boolean = false, secondary: Boolean = false,
    ) = TextView(this).apply {
        text = s
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
        val style = when {
            bold && italic -> Typeface.BOLD_ITALIC
            bold -> Typeface.BOLD
            italic -> Typeface.ITALIC
            else -> Typeface.NORMAL
        }
        setTypeface(typeface, style)
        setTextColor(getColor(if (secondary) R.color.text_secondary else R.color.text_primary))
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val EXTRA_SHOW_HISTORY = "show_history"
    }
}
