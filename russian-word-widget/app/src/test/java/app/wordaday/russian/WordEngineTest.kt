package app.wordaday.russian

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.LocalDateTime
import java.time.ZoneId

class WordEngineTest {
    private val zone = ZoneId.of("America/New_York")
    private val words = Store.parseWords(File("src/main/assets/words.json").readText())
    private val engine = WordEngine(words, { zone })

    private fun at(y: Int, mo: Int, d: Int, h: Int, mi: Int = 0) =
        LocalDateTime.of(y, mo, d, h, mi).atZone(zone).toInstant().toEpochMilli()

    @Test fun wordListIsCompleteAndOrderedByDifficulty() {
        assertTrue(words.size >= 120)
        assertEquals(words.size, words.map { it.word }.toSet().size)
        words.forEach {
            listOf(it.word, it.phonetic, it.pos, it.definition, it.sentence, it.translation).forEach { f ->
                assertTrue("empty field in ${it.word}", f.isNotBlank())
            }
            assertTrue("no stressed syllable in ${it.phonetic}", it.phonetic.any(Char::isUpperCase))
        }
        assertEquals(words.map { it.level }.sorted(), words.map { it.level })
    }

    @Test fun nextWordTimeIsTheComing0600() {
        assertEquals(at(2026, 12, 7, 6), engine.nextBoundary(at(2026, 12, 7, 5, 59)))
        assertEquals(at(2026, 12, 8, 6), engine.nextBoundary(at(2026, 12, 7, 6)))
        assertEquals(at(2026, 12, 8, 6), engine.nextBoundary(at(2026, 12, 7, 22)))
        // Across the spring-forward DST change, still 06:00 local time.
        assertEquals(at(2027, 3, 14, 6), engine.nextBoundary(at(2027, 3, 13, 23)))
    }

    @Test fun learningStartsCountdownAndNextWordIsHarderAt0600() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        assertEquals(0, s.currentId)
        assertEquals(at(2026, 12, 8, 6), s.nextWordAt)

        s = engine.markLearned(s, at(2026, 12, 7, 10))
        assertTrue(s.learnedToday)
        assertEquals(0, s.currentId) // the learned word stays on screen beside the countdown
        assertEquals(engine.skip(s, at(2026, 12, 7, 11)), s) // skip does nothing after learning

        assertEquals(s, engine.refresh(s, at(2026, 12, 8, 5, 59)))
        s = engine.refresh(s, at(2026, 12, 8, 6))
        assertEquals(1, s.currentId)
        assertFalse(s.learnedToday)
        assertEquals(at(2026, 12, 9, 6), s.nextWordAt)
    }

    @Test fun learningEveryDayClimbsThroughTheLevels() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        var t = at(2026, 12, 7, 9)
        val levels = mutableListOf<Int>()
        repeat(words.size) {
            levels += engine.word(s.currentId)!!.level
            s = engine.markLearned(s, t)
            t = s.nextWordAt
            s = engine.refresh(s, t)
        }
        assertEquals(levels.sorted(), levels)
        assertNull(s.currentId) // everything learned
        assertEquals(words.size, s.learned.size)
    }

    @Test fun skipSwapsWordNowWithoutMovingTheNext0600() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        val before = s.nextWordAt
        s = engine.skip(s, at(2026, 12, 7, 9, 5))
        assertEquals(1, s.currentId)
        assertEquals(before, s.nextWordAt)
        assertEquals(Outcome.SKIPPED, s.history.first().outcome)
        assertTrue(s.learned.isEmpty())
    }

    @Test fun skippedWordComesBackOnceOutOfRecentHistory() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        repeat(WordEngine.HISTORY_SIZE) { s = engine.skip(s, at(2026, 12, 7, 9, it)) }
        assertNotEquals(0, s.currentId)
        s = engine.skip(s, at(2026, 12, 7, 10))
        assertEquals(0, s.currentId) // word 0 dropped out of the last 7, so it returns
    }

    @Test fun unconfirmedWordIsRecordedAndReplacedAt0600() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        s = engine.refresh(s, at(2026, 12, 8, 6, 1))
        assertEquals(Outcome.NOT_CONFIRMED, s.history.first().outcome)
        assertEquals(0, s.history.first().wordId)
        assertEquals(1, s.currentId)
    }

    @Test fun historyKeepsOnlyTheLastSeven() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        repeat(20) { s = engine.skip(s, at(2026, 12, 7, 9, it)) }
        assertEquals(7, s.history.size)
    }

    @Test fun stateSurvivesSaveAndLoad() {
        var s = engine.refresh(null, at(2026, 12, 7, 9))
        s = engine.skip(s, at(2026, 12, 7, 9, 1))
        s = engine.markLearned(s, at(2026, 12, 7, 9, 2))
        assertEquals(s, Store.decode(Store.encode(s)))
    }
}
