package app.wordaday.russian

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId

data class Word(
    val id: Int,
    val word: String,
    val phonetic: String,
    val pos: String,
    val definition: String,
    val sentence: String,
    val translation: String,
    val level: Int,
)

enum class Outcome { LEARNED, SKIPPED, NOT_CONFIRMED }

data class HistoryEntry(val wordId: Int, val outcome: Outcome, val atMillis: Long)

/**
 * Everything the app remembers.
 *
 * @param currentId the word on screen, or null once every word has been learned
 * @param learnedToday true after "Learned" was tapped: the widget then shows the countdown
 * @param nextWordAt when the next word arrives (the next 06:00)
 * @param history the last [WordEngine.HISTORY_SIZE] words shown, newest first
 */
data class State(
    val currentId: Int?,
    val learnedToday: Boolean,
    val nextWordAt: Long,
    val learned: Set<Int>,
    val history: List<HistoryEntry>,
)

/**
 * Picks words and moves the day along. Words are ordered by difficulty (level, then list
 * order); the next word is always the easiest one not yet learned and not shown recently,
 * so difficulty rises as words are confirmed as learned. Skipped or unconfirmed words come
 * back later, once they have dropped out of the recent history.
 */
class WordEngine(
    val words: List<Word>,
    private val zone: () -> ZoneId = { ZoneId.systemDefault() },
    private val newWordTime: LocalTime = LocalTime.of(6, 0),
) {
    private val byId = words.associateBy { it.id }

    fun word(id: Int?): Word? = id?.let { byId[it] }

    /** The first moment strictly after [now] at which the clock reads [newWordTime]. */
    fun nextBoundary(now: Long): Long {
        val z = zone()
        val nowZ = Instant.ofEpochMilli(now).atZone(z)
        var candidate = nowZ.toLocalDate().atTime(newWordTime).atZone(z)
        if (!candidate.isAfter(nowZ)) {
            candidate = nowZ.toLocalDate().plusDays(1).atTime(newWordTime).atZone(z)
        }
        return candidate.toInstant().toEpochMilli()
    }

    /** Starts the app, or brings in the new word when 06:00 has passed. */
    fun refresh(state: State?, now: Long): State {
        if (state == null) {
            val first = pick(emptySet(), emptySet())
            return State(first?.id, false, nextBoundary(now), emptySet(), emptyList())
        }
        if (now < state.nextWordAt) return state

        var history = state.history
        if (state.currentId != null && !state.learnedToday) {
            history = push(history, HistoryEntry(state.currentId, Outcome.NOT_CONFIRMED, now))
        }
        val next = pick(state.learned, recent(history, state.currentId))
        return state.copy(
            currentId = next?.id,
            learnedToday = false,
            nextWordAt = nextBoundary(now),
            history = history,
        )
    }

    /** "Learned": records it, raises the difficulty, and starts the countdown to 06:00. */
    fun markLearned(state: State, now: Long): State {
        val id = state.currentId ?: return state
        if (state.learnedToday) return state
        return state.copy(
            learnedToday = true,
            learned = state.learned + id,
            history = push(state.history, HistoryEntry(id, Outcome.LEARNED, now)),
        )
    }

    /** "Skip": swaps in another word of similar difficulty right away; 06:00 stays the same. */
    fun skip(state: State, now: Long): State {
        val id = state.currentId ?: return state
        if (state.learnedToday) return state
        val history = push(state.history, HistoryEntry(id, Outcome.SKIPPED, now))
        val next = pick(state.learned, recent(history, id)) ?: word(id)
        return state.copy(currentId = next?.id, history = history)
    }

    fun level(state: State): Int = word(state.currentId)?.level ?: words.maxOfOrNull { it.level } ?: 1

    private fun recent(history: List<HistoryEntry>, current: Int?): Set<Int> =
        history.map { it.wordId }.toSet() + listOfNotNull(current)

    private fun pick(learned: Set<Int>, exclude: Set<Int>): Word? {
        val unlearned = words.filter { it.id !in learned }
        val order = compareBy<Word>({ it.level }, { it.id })
        return unlearned.filter { it.id !in exclude }.minWithOrNull(order)
            ?: unlearned.minWithOrNull(order)
    }

    private fun push(history: List<HistoryEntry>, entry: HistoryEntry) =
        (listOf(entry) + history).take(HISTORY_SIZE)

    companion object {
        const val HISTORY_SIZE = 7
    }
}
