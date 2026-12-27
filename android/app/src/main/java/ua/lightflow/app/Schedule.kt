package ua.lightflow.app

import android.net.Network
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale

val kyiv: ZoneId = runCatching { ZoneId.of("Europe/Kyiv") }.getOrElse { ZoneId.of("Europe/Kiev") }
val clock: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)
private const val API = "https://lightflow-api.lightflow-viliesov.workers.dev"

fun duration(minutes: Int) = listOfNotNull(
    if (minutes >= 60) (minutes / 60).toString() + " год" else null,
    if (minutes % 60 > 0) (minutes % 60).toString() + " хв" else null
).joinToString(" ")

private fun minute(text: String): Int {
    if (text == "24:00") return 1440
    require(text.matches(Regex("([01][0-9]|2[0-3]):[0-5][0-9]")))
    return text.take(2).toInt() * 60 + text.takeLast(2).toInt()
}

enum class State(val wire:String,val label:String) {
    ON("scheduled_on","За графіком є світло"), OFF("scheduled_off","Відключення"),
    POSSIBLE("possible_off","Можливе відключення"), SWITCH("switching","Перемикання"),
    UNKNOWN("unconfirmed","Немає даних")
}

data class Period(val start:String,val end:String,val state:State) {
    val from=minute(start)
    val to=minute(end)
    val range get()="$start–$end"
    val off get()=state==State.OFF
    init { require(from<to) }
}

data class Reference(val name:String,val url:String,val checked:Instant)
data class Day(val periods:List<Period>,val checked:Instant,val source:String,
               val trust:String="official",val refs:List<Reference> = emptyList(),
               private val lifetime:Duration=Duration.ofMinutes(20)) {
    val expiresAt:Instant get()=checked.plus(lifetime)
    fun fresh(at:Instant)=!at.isBefore(checked.minusSeconds(60)) && at.isBefore(expiresAt) && trust!="stale"
    fun current(now:ZonedDateTime)=periods.first { now.hour*60+now.minute in it.from until it.to }
    fun matches(url:String)=url==source || refs.any { it.url==url }
}
data class Change(val period:Period,val tomorrow:Boolean,val minutes:Int)

fun change(current:Period,today:Day,tomorrow:Day?,now:ZonedDateTime):Change? {
    val later=today.periods.firstOrNull { it.from>=current.to && it.state!=current.state }
    val next=later ?: tomorrow?.periods?.firstOrNull { it.state!=current.state } ?: return null
    val day=if(later==null)now.toLocalDate().plusDays(1) else now.toLocalDate()
    val target=day.atTime(next.from/60,next.from%60).atZone(kyiv)
    return Change(next,later==null,Duration.between(now.withSecond(0).withNano(0),target).toMinutes().toInt().coerceAtLeast(1))
}

private fun JSONObject.string(key:String)=if(isNull(key))"" else getString(key)
private fun JSONArray.objects()=List(length()) { getJSONObject(it) }
private fun parseChoice(row:JSONObject,now:Instant,future:Boolean):Day? {
    val trust=row.getString("trust")
    require(trust in listOf("official","single","matched","conflict","stale"))
    val checked=Instant.parse(row.getString("checkedAt"))
    require(!checked.isAfter(now.plusSeconds(60)))
    val stale=trust=="stale"
    if(stale && future)return null
    val limit=if(row.string("sourceKind")=="svitlyachok")4200L else 1200L
    val expiry=if(stale)checked else minOf(checked.plusSeconds(limit),Instant.parse(row.getString("expiresAt")))
    if(!stale && !now.isBefore(expiry))return null
    val periods=row.getJSONArray("periods").objects().map { item ->
        Period(item.getString("start"),item.getString("end"),State.entries.single { it.wire==item.getString("state") })
    }
    require(periods.first().from==0 && periods.last().to==1440 && periods.zipWithNext().all { (a,b)->a.to==b.from })
    val refs=row.getJSONArray("refs").objects().map {
        Reference(it.getString("name"),it.getString("url"),Instant.parse(it.getString("checkedAt")))
    }
    val url=row.getString("sourceUrl")
    require(refs.any { it.url==url } && refs.all { it.url.startsWith("https://") })
    return Day(periods,checked,url,trust,refs,Duration.between(checked,expiry))
}

data class DayResult(val choices:List<Day> = emptyList(),val reason:String="",val source:String="",val checked:Instant?=null) {
    fun pick(preferred:String,now:Instant,allowStale:Boolean=false):Day? {
        val usable=choices.filter { it.fresh(now) || allowStale && it.trust=="stale" }
        return usable.firstOrNull { it.matches(preferred) } ?: usable.singleOrNull()
    }
}
data class Schedule(
    val date:LocalDate,val queue:String,val today:Day?,val tomorrow:Day?,
    val todayError:Exception?=null,val operator:String="cherkasy",val preferred:String="",
    val days:List<DayResult> = emptyList()
) {
    fun choose(url:String,now:Instant)=copy(preferred=url,
        today=days[0].pick(url,now),tomorrow=days[1].pick(url,now))
    val identity get()=listOf(operator,queue,preferred).joinToString("|")
}

private fun parseDays(raw:String,operator:String,queue:String,date:LocalDate):List<JSONObject> {
    val data=JSONObject(raw)
    require(data.getString("operator")==operator && data.getString("queue")==queue)
    val days=data.getJSONArray("days").objects()
    require(days.size==2)
    days.forEachIndexed { i,day ->
        require(day.getString("operator")==operator && day.getString("date")==date.plusDays(i.toLong()).toString())
        require(queue=="all" || day.getString("queue")==queue)
    }
    return days
}

fun parseSchedule(raw:String,operator:String,queue:String,date:LocalDate,now:Instant,preferred:String):Schedule {
    val days=parseDays(raw,operator,queue,date).mapIndexed { index,row ->
        if(row.getString("kind")=="schedule") {
            val choices=row.optJSONArray("choices")?.objects().orEmpty().mapNotNull { parseChoice(it,now,index==1) }
            DayResult(choices,when {
                !row.has("choices") -> "source_unavailable"
                choices.isEmpty() -> "stale"
                else -> ""
            })
        } else DayResult(reason=row.string("reason"),source=row.string("sourceUrl"),
            checked=row.string("checkedAt").takeIf(String::isNotEmpty)?.let(Instant::parse))
    }
    return Schedule(date,queue,null,null,operator=operator,days=days).choose(preferred,now)
}

fun reasonLabel(reason:String)=when(reason) {
    "suspended" -> "Дію графіка призупинено"
    "source_unavailable" -> "Не вдалося оновити графік"
    "not_published" -> "Графік ще не опубліковано"
    "stale" -> "Дані застаріли"
    "not_checked" -> "Очікуємо перевірки"
    else -> "Графік не підтверджено"
}
fun trustLabel(trust:String)=when(trust) {
    "matched" -> "Неофіційна копія · джерела збігаються"
    "official" -> "Офіційний графік"
    "stale" -> "Застарілий графік"
    "conflict" -> "Джерела різняться"
    else -> "Непідтверджений графік"
}

internal suspend fun request(path:String,body:JSONObject?=null,network:Network?=null)=withContext(Dispatchers.IO) {
    val url=URL(API+path)
    val conn=(network?.openConnection(url) ?: url.openConnection()) as HttpURLConnection
    try {
        conn.connectTimeout=6500
        conn.readTimeout=12000
        conn.useCaches=false
        conn.instanceFollowRedirects=false
        if(body!=null) {
            conn.requestMethod="POST"
            conn.doOutput=true
            conn.setRequestProperty("Content-Type","application/json")
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
        }
        if(conn.responseCode!=200)throw java.io.IOException("HTTP "+conn.responseCode)
        conn.inputStream.bufferedReader().use { it.readText() }
    } finally { conn.disconnect() }
}
private fun endpoint(operator:String,queue:String,date:LocalDate):String {
    require(operator.matches(Regex("[a-z0-9-]+")) && queue.matches(Regex("all|[0-9]+([.][0-9]+)?")))
    return "/api/v2/days?operator=$operator&queue=$queue&date=$date"
}
suspend fun download(operator:String,queue:String,date:LocalDate,preferred:String,network:Network?=null):Schedule {
    return try {
        val raw=request(endpoint(operator,queue,date),network=network)
        parseSchedule(raw,operator,queue,date,Instant.now(),preferred)
    } catch (e:Exception) {
        if(e is kotlinx.coroutines.CancellationException) throw e
        Schedule(date,queue,null,null,e,operator,preferred)
    }
}

data class Overview(val rows:Map<String,String>,val expiresAt:Instant?)
suspend fun overview(op:NetworkInfo,date:LocalDate):List<Overview> {
    val raw=request(endpoint(op.id,"all",date))
    return parseDays(raw,op.id,"all",date).map { json ->
        val queues=json.getJSONObject("queues")
        val rows=op.queues.associateWith { q ->
            val spans=queues.optJSONArray(q)
            val trust=json.optJSONObject("trust")?.string(q).orEmpty()
            when {
                spans==null -> reasonLabel(json.getJSONObject("reasons").string(q))
                trust=="conflict" -> "Вибрати джерело →"
                else -> {
                    val periods=spans.objects().map { Period(it.getString("start"),it.getString("end"),State.OFF) }+
                        listOf("alerts","unconfirmed").flatMap { key ->
                            json.optJSONObject(key)?.optJSONArray(q)?.objects().orEmpty().map {
                                val state=if(key=="unconfirmed") State.UNKNOWN else State.entries.single { s->s.wire==it.getString("state") }
                                Period(it.getString("start"),it.getString("end"),state)
                            }
                        }
                    periods.sortedBy { it.from }.joinToString("\n") {
                        it.range+if(it.off)"" else " · "+it.state.label
                    }.ifEmpty { "Відключень не вказано" }+if(trust.isBlank())"" else "\n"+trustLabel(trust)
                }
            }
        }
        Overview(rows,json.string("expiresAt").takeIf(String::isNotEmpty)?.let(Instant::parse))
    }
}
