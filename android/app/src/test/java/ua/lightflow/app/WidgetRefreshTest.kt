package ua.lightflow.app

import org.junit.Assert.*
import org.junit.Test
import java.net.SocketTimeoutException
import java.time.ZonedDateTime

class WidgetRefreshTest {
    private val now = ZonedDateTime.of(2026, 12, 19, 21, 54, 0, 0, kyiv)
    private val day = Day(listOf(Period("00:00","22:00",State.ON), Period("22:00","24:00",State.OFF)), now.toInstant(), "")
    private val schedule = Schedule(now.toLocalDate(), "1.1", day, null)
    private val failed = schedule.copy(today = null, todayError = SocketTimeoutException())
    private val display = checkNotNull(schedule.widgetDisplay(now))

    @Test fun keepValidImageOnlyForRedrawAndNetworkFailures() {
        val later = now.plusMinutes(5).toInstant().toEpochMilli()
        assertTrue(display.canKeep(schedule.identity, later, failed))
        assertTrue(display.canKeep(schedule.identity, later, null))
        assertFalse(display.canKeep(schedule.identity, later, schedule))
        assertFalse(display.canKeep(schedule.identity, later, schedule.copy(today = null)))
        assertFalse(display.canKeep(schedule.identity, later, failed.copy(todayError = IllegalArgumentException())))
        assertFalse(display.canKeep(schedule.copy(operator="poltava").identity,later,failed))
        assertFalse(display.canKeep(schedule.copy(preferred="other").identity,later,failed))
        assertFalse(display.canKeep("2.1", later, failed))
        assertFalse(display.canKeep("2.1", later, null))
    }

    @Test fun doNotKeepPastIntervalOrAfterClockRollback() {
        val boundary = now.plusMinutes(6).toInstant().toEpochMilli()
        assertEquals(boundary, display.expiresAt)
        assertFalse(display.canKeep(schedule.identity, boundary, failed))
        assertFalse(display.canKeep(schedule.identity, display.shownAt - 1, null))
        assertNull(schedule.widgetDisplay(now.plusDays(1)))
    }

    @Test fun retriesNeverExtendSourceFreshness() {
        val checked = now.minusMinutes(18).toInstant()
        val recent = schedule.copy(today = day.copy(checked = checked))
        val first = checkNotNull(recent.widgetDisplay(now))
        val second = checkNotNull(recent.widgetDisplay(now.plusMinutes(1)))
        assertEquals(first.expiresAt, second.expiresAt)
        assertTrue(second.canKeep(schedule.identity, second.expiresAt - 1, failed))
        assertFalse(second.canKeep(schedule.identity, second.expiresAt, failed))
        assertNull(recent.widgetDisplay(now.plusMinutes(3)))
    }

    @Test fun nextDayOnlyLimitsArtworkThatUsesIt() {
        val current = now.plusMinutes(10)
        val future = day.copy(checked = current.minusMinutes(17).toInstant())
        val data = schedule.copy(tomorrow = future)
        assertEquals(display, data.widgetDisplay(now))
        assertEquals(future.expiresAt.toEpochMilli(), data.widgetDisplay(current)?.expiresAt)
        val last = now.withHour(23).withMinute(59)
        val late = schedule.copy(today = day.copy(checked = last.toInstant()))
        assertEquals(last.plusMinutes(1).toInstant().toEpochMilli(), late.widgetDisplay(last)?.expiresAt)
    }
}
