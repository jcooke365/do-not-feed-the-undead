package app.wordaday.russian

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Loads the word list and saves the learner's progress on the device. */
object Store {
    private const val PREFS = "word_state"
    private const val KEY = "state"

    @Volatile private var engine: WordEngine? = null

    fun engine(context: Context): WordEngine = engine ?: synchronized(this) {
        engine ?: WordEngine(loadWords(context)).also { engine = it }
    }

    fun loadWords(context: Context): List<Word> =
        parseWords(context.assets.open("words.json").bufferedReader(Charsets.UTF_8).use { it.readText() })

    fun parseWords(json: String): List<Word> {
        val arr = JSONArray(json)
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Word(
                id = i,
                word = o.getString("word"),
                phonetic = o.getString("phonetic"),
                pos = o.getString("pos"),
                definition = o.getString("definition"),
                sentence = o.getString("sentence"),
                translation = o.getString("translation"),
                level = o.getInt("level"),
            )
        }
    }

    /** Reads the saved state, moves to a new word if 06:00 has passed, and saves the result. */
    @Synchronized
    fun current(context: Context, now: Long = System.currentTimeMillis()): State {
        val saved = read(context)
        val state = engine(context).refresh(saved, now)
        if (state != saved) write(context, state)
        return state
    }

    @Synchronized
    fun update(context: Context, change: (WordEngine, State, Long) -> State): State {
        val now = System.currentTimeMillis()
        val e = engine(context)
        val state = change(e, e.refresh(read(context), now), now)
        write(context, state)
        return state
    }

    private fun read(context: Context): State? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return null
        return runCatching { decode(JSONObject(raw)) }.getOrNull()
    }

    private fun write(context: Context, state: State) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY, encode(state).toString()).commit()
    }

    fun encode(s: State): JSONObject = JSONObject().apply {
        put("current", s.currentId ?: -1)
        put("learnedToday", s.learnedToday)
        put("nextWordAt", s.nextWordAt)
        put("learned", JSONArray(s.learned.sorted()))
        put("history", JSONArray().apply {
            s.history.forEach { h ->
                put(JSONObject().put("id", h.wordId).put("outcome", h.outcome.name).put("at", h.atMillis))
            }
        })
    }

    fun decode(o: JSONObject): State {
        val learned = o.getJSONArray("learned").let { a -> (0 until a.length()).map { a.getInt(it) }.toSet() }
        val history = o.getJSONArray("history").let { a ->
            (0 until a.length()).map {
                val h = a.getJSONObject(it)
                HistoryEntry(h.getInt("id"), Outcome.valueOf(h.getString("outcome")), h.getLong("at"))
            }
        }
        return State(
            currentId = o.getInt("current").takeIf { it >= 0 },
            learnedToday = o.getBoolean("learnedToday"),
            nextWordAt = o.getLong("nextWordAt"),
            learned = learned,
            history = history,
        )
    }
}
