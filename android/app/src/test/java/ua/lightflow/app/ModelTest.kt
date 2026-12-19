package ua.lightflow.app

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.time.*

class ModelTest {
    private val now = ZonedDateTime.of(2026,12,19,23,40,59,0,kyiv)
    private val directory by lazy {
        val files = File("build/generated/directory")
        Directory(files.resolve("towns.json").readText(),files.resolve("address-directory.json").readText(),now.toLocalDate())
    }

    @Test fun settlementAndHouse() {
        assertEquals(854, directory.places.size)
        assertTrue(directory.search("Че").isEmpty())
        val city = directory.search("Чер").first()
        assertEquals("Черкаси", city.name)
        val street = directory.streets(city).first { it.key == streetKey("Бульвар Тараса Шевченка") }
        assertEquals(listOf("4.1"),street.matches("112/2"))
        assertEquals(setOf("2.1","3.1"),street.matches("№ 367").toSet())
        assertTrue(street.matches("9797").isEmpty())
        assertEquals(listOf("2.1","5.1"),directory.local(directory.search("Леськи").first()))
        assertNull(directory.local(directory.search("Оршанець").first()))
        assertEquals(12, queues.size)
    }

    @Test fun houseForms() {
        val street = Street("вул.",mapOf("1.1" to listOf("1-74","77А"),"4.1" to listOf("5")))
        assertEquals(listOf("1.1"),street.matches("77-a"))
        assertEquals(listOf("1.1","4.1"),street.matches("5"))
        assertTrue(street.matches("5А").isEmpty())
    }

    @Test fun nextVerifiedPeriod() {
        val off = Period("00:00","24:00",true)
        fun day(vararg parts: Period) = Day(parts.toList(), now.toInstant(), "")
        val today = day(off)
        assertNull(change(off,today,null,now))
        assertNull(change(off,today,today,now))
        val future = day(Period("00:00","02:15",true),Period("02:15","24:00",false))
        assertEquals(155,change(off,today,future,now)?.minutes)
        assertEquals(20,change(off,today,day(off.copy(off=false)),now)?.minutes)
        assertEquals(135,change(future.periods.first(),future,null,now.plusDays(1).withHour(0).withMinute(0))?.minutes)
        assertEquals("2 год 35 хв",duration(155))
    }

    @Test fun rejectStaleWrongOrBroken() {
        val data = """{"kind":"schedule","date":"2026-12-19","queue":"1.1","checkedAt":"2026-12-19T21:40:00Z","outages":[],"state":"scheduled_on","periods":[{"start":"00:00","end":"24:00","state":"scheduled_on"}]}"""
        fun parse(value:String) = runCatching { parseDay(value, now.toLocalDate(), "1.1", now) }.getOrNull()
        assertNotNull(parse(data))
        assertNull(parse(data.replace("21:40","20:40")))
        assertNull(parse(data.replace("1.1","1.2")))
        assertNull(parse(data.replace("24:00","23:59")))
        assertNull(parse(data.replace("12-19","12-20")))
    }
}
