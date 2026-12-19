package ua.lightflow.app

import android.net.Network
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale

val kyiv: ZoneId = runCatching { ZoneId.of("Europe/Kyiv") }.getOrElse { ZoneId.of("Europe/Kiev") }
val clock: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)
private const val API = "https://lightflow-api.lightflow-viliesov.workers.dev/api/v1/schedule"

fun duration(minutes: Int) = listOfNotNull(
    if (minutes >= 60) (minutes / 60).toString() + " год" else null,
    if (minutes % 60 > 0) (minutes % 60).toString() + " хв" else null
).joinToString(" ")

private fun minute(text: String): Int {
    if (text == "24:00") return 1440
    require(text.matches(Regex("([01][0-9]|2[0-3]):[0-5][0-9]")))
    return text.take(2).toInt() * 60 + text.takeLast(2).toInt()
}

data class Period(val start: String, val end: String, val off: Boolean) {
    val from = minute(start)
    val to = minute(end)
    val range get() = "$start–$end"
    init { require(from < to) }
}

data class Day(val periods: List<Period>, val checked: Instant, val source: String) {
    val expiresAt get() = checked.plusSeconds(1201)
    fun fresh(at: Instant) = !at.isBefore(checked.minusSeconds(60)) && at.isBefore(expiresAt)
    fun current(now: ZonedDateTime) = periods.first { now.hour * 60 + now.minute in it.from until it.to }
}

data class Change(val period: Period, val tomorrow: Boolean, val minutes: Int)

fun change(current: Period, today: Day, tomorrow: Day?, now: ZonedDateTime): Change? {
    val later = today.periods.firstOrNull { it.from >= current.to && it.off != current.off }
    val next = later ?: tomorrow?.periods?.firstOrNull { it.off != current.off } ?: return null
    val day = if (later == null) now.toLocalDate().plusDays(1) else now.toLocalDate()
    val target = day.atTime(next.from / 60, next.from % 60).atZone(kyiv)
    val left = Duration.between(now.withSecond(0).withNano(0), target).toMinutes().toInt()
    return Change(next, later == null, left.coerceAtLeast(1))
}

fun parseDay(raw: String, date: LocalDate, queue: String, now: ZonedDateTime): Day? {
    val json = JSONObject(raw)
    require(json.getString("queue") == queue && json.getString("date") == date.toString())
    if (json.getString("kind") != "schedule") return null
    val state = json.getString("state")
    require(if (date == now.toLocalDate()) state in listOf("scheduled_on","scheduled_off") else state == "future_schedule")
    json.getJSONArray("outages")
    val rows = json.getJSONArray("periods")
    var cursor = 0
    val periods = List(rows.length()) { i ->
        val row = rows.getJSONObject(i)
        val off = when (row.getString("state")) {
            "scheduled_off" -> true
            "scheduled_on" -> false
            else -> error("Invalid period")
        }
        Period(row.getString("start"), row.getString("end"), off).also {
            require(it.from == cursor)
            cursor = it.to
        }
    }
    require(cursor == 1440)
    val source = json.optString("sourceUrl").takeIf {
        it.matches(Regex("https://((www\\.)?cherkasyoblenergo\\.com/media/[a-zA-Z0-9-]+|t\\.me/pat_cherkasyoblenergo/\\d+)"))
    }.orEmpty()
    return Day(periods, Instant.parse(json.getString("checkedAt")), source).takeIf { it.fresh(now.toInstant()) }
}

data class Schedule(
    val date: LocalDate, val queue: String, val today: Day?, val tomorrow: Day?,
    val todayError: Exception? = null
)

private suspend fun request(date: LocalDate, queue: String, network: Network? = null) = withContext(Dispatchers.IO) {
    require(queue in queues || queue == "all")
    val url = URL("$API?queue=$queue&date=$date")
    val connection = (network?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
    try {
        connection.connectTimeout = 6500
        connection.readTimeout = 8500
        connection.useCaches = false
        connection.inputStream.bufferedReader().use { it.readText() }
    } finally { connection.disconnect() }
}

suspend fun download(queue: String, date: LocalDate, network: Network? = null): Schedule = coroutineScope {
    fun get(day: LocalDate) = async {
        try { Result.success(parseDay(request(day, queue, network), day, queue, ZonedDateTime.now(kyiv))) }
        catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            Result.failure<Day?>(error)
        }
    }
    val a = get(date)
    val b = get(date.plusDays(1))
    val today = a.await()
    Schedule(date, queue, today.getOrNull(), b.await().getOrNull(), today.exceptionOrNull() as? Exception)
}

suspend fun overview(date: LocalDate): Map<String, String> {
    val json = JSONObject(request(date, "all"))
    require(json.getString("date") == date.toString())
    val data = json.getJSONObject("queues")
    return queues.associateWith { q ->
        val spans = data.optJSONArray(q)
        when {
            spans == null -> "Графік не підтверджено"
            spans.length() == 0 -> "Без відключень"
            else -> (0 until spans.length()).joinToString("   ") {
                val row = spans.getJSONObject(it)
                Period(row.getString("start"), row.getString("end"), true).range
            }
        }
    }
}
