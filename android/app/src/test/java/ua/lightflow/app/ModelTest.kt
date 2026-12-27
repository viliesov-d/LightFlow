package ua.lightflow.app

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.time.*

class ModelTest {
    private val now = ZonedDateTime.of(2026,12,19,23,40,59,0,kyiv)
    private val directory by lazy {
        val files = File("build/generated/directory")
        Directory(files.resolve("towns.json").readText(),files.resolve("networks.json").readText(),now.toLocalDate())
    }

    @Test fun settlementAndHouse() {
        assertEquals(29703, directory.places.size)
        assertEquals(24,directory.providers.values.count { !it.external })
        val op=directory.providers.getValue("cherkasy")
        assertTrue(directory.search("Че").isEmpty())
        val city = directory.search("Чер").first()
        assertEquals("Черкаси", city.name)
        val street = op.streets(city).first { it.key == streetKey("Бульвар Тараса Шевченка") }
        assertEquals(listOf("4.1"),street.matches("112/2"))
        assertEquals(setOf("2.1","3.1"),street.matches("№ 367").toSet())
        assertTrue(street.matches("9797").isEmpty())
        assertEquals(listOf("2.1","5.1"),op.local(directory.search("Леськи").first()))
        assertNull(op.local(directory.search("Оршанець").first()))
        assertEquals(12, queues.size)
    }

    @Test fun houseForms() {
        val street = Street("вул.",mapOf("1.1" to listOf("1-74","77А"),"4.1" to listOf("5")))
        assertEquals(listOf("1.1"),street.matches("77-a"))
        assertEquals(listOf("1.1","4.1"),street.matches("5"))
        assertTrue(street.matches("5А").isEmpty())
    }

    @Test fun nextVerifiedPeriod() {
        val off = Period("00:00","24:00",State.OFF)
        fun day(vararg parts: Period) = Day(parts.toList(), now.toInstant(), "")
        val today = day(off)
        assertNull(change(off,today,null,now))
        assertNull(change(off,today,today,now))
        val future = day(Period("00:00","02:15",State.OFF),Period("02:15","24:00",State.ON))
        assertEquals(155,change(off,today,future,now)?.minutes)
        assertEquals(20,change(off,today,day(off.copy(state=State.ON)),now)?.minutes)
        assertEquals(135,change(future.periods.first(),future,null,now.plusDays(1).withHour(0).withMinute(0))?.minutes)
        assertEquals("2 год 35 хв",duration(155))
    }

    @Test fun regionsAndNetworkBoundaries() {
        val kyiv=directory.search("Київ").first()
        assertEquals(listOf("dtek-kyiv"),kyiv.networks)
        assertEquals("60.1",directory.providers.getValue("dtek-kyiv").queues.last())
        assertEquals("12",directory.providers.getValue("chernivtsi").queues.last())
        assertEquals(setOf("UA01","UA44","UA85"),directory.regions.takeLast(3).map { it.first }.toSet())
        assertTrue(directory.search("Черк","UA73").none { it.id.startsWith("UA71") })
        assertTrue(directory.search("Вараш").first().networks.isEmpty())
        assertEquals("Лише в оператора",directory.status(directory.search("Херсон").first()))
        assertEquals("Немає даних",directory.status(directory.search("Луганськ").first()))
        assertTrue(directory.places.any { "atomservice" in it.networks && "mykolaiv" in it.networks })
        assertTrue(directory.places.any { "cek" in it.networks && "dtek-dnipro" in it.networks })
    }

    @Test fun addressIdentifiersRemainTyped() {
        val entries=org.json.JSONObject("""{"Вулиця":21,"Інша":"abc","Бульвар":{"2.1":"21,44"}}""")
        val streets=parseStreets(entries).associateBy { it.name }
        assertEquals(21,streets.getValue("Вулиця").remoteId)
        assertEquals("abc",streets.getValue("Інша").remoteId)
        assertEquals(listOf("2.1"),streets.getValue("Бульвар").matches("44"))
        val houses=parseHouses(org.json.JSONObject("""{"houses":[[88,"10"],["22","22",["4.1","4.2"]]]}"""))
        assertEquals(88,houses[0].id)
        assertNull(houses[0].queues)
        assertEquals(listOf("4.1","4.2"),houses[1].queues)
    }

    private val sample="""{"operator":"poltava","queue":"1.1","days":[
      {"operator":"poltava","queue":"1.1","date":"2026-12-19","kind":"schedule","choices":[
        {"sourceUrl":"https://example.org","checkedAt":"2026-12-19T21:40:00Z","expiresAt":"2026-12-19T22:00:00Z","trust":"single",
         "refs":[{"name":"Копія","url":"https://example.org","checkedAt":"2026-12-19T21:40:00Z"}],
         "periods":[{"start":"00:00","end":"15:00","state":"possible_off"},
          {"start":"15:00","end":"17:00","state":"unconfirmed"},
          {"start":"17:00","end":"24:00","state":"switching"}]}]},
      {"operator":"poltava","queue":"1.1","date":"2026-12-20","kind":"unknown","reason":"suspended"}]}"""
    private fun parse(raw:String)=parseSchedule(raw,"poltava","1.1",now.toLocalDate(),now.toInstant(),"")
    @Test fun rejectStaleWrongOrBroken() {
        val data=parse(sample)
        assertEquals(listOf(State.POSSIBLE,State.UNKNOWN,State.SWITCH),data.today!!.periods.map { it.state })
        assertEquals("suspended",data.days[1].reason)
        assertNull(parse(sample.replace("21:40","20:40")).today)
        for(bad in listOf(sample.replace("1.1","1.2"),sample.replace("poltava","vinnytsia"),
            sample.replace("24:00","23:59"),sample.replace("12-19","12-20"),sample.replace("switching","other")))
            assertTrue(runCatching { parse(bad) }.isFailure)
    }
    @Test fun widgetRequiresExplicitChoiceAndNeverUsesStaleHours() {
        val data=parse(sample)
        val day=data.today!!
        val conflict=data.days[0].copy(choices=listOf(day,day.copy(source="https://other",refs=emptyList())))
        val options=data.copy(days=listOf(conflict,data.days[1]))
        assertNull(options.choose("",now.toInstant()).today)
        assertEquals("https://other",options.choose("https://other",now.toInstant()).today?.source)
        val stale=parse(sample.replace("single","stale"))
        assertNull(stale.today)
        assertNotNull(stale.days.first().pick("",now.toInstant(),true))
    }
}
