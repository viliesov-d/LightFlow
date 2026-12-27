package ua.lightflow.app

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

val queues = (1..6).flatMap { listOf("$it.1", "$it.2") }
fun JSONArray.strings() = List(length()) { getString(it) }

private val apostrophes = Regex("['’ʼ‘\u0060]")
private val separators = Regex("[.\\s,‐‑‒–—-]+")
fun searchKey(value: String) = value.lowercase().replace(apostrophes,"").replace(separators," ").trim()
fun streetKey(value: String) = searchKey(value)
    .replace(Regex("^вулиця "), "вул ").replace(Regex("^провулок "), "пров ")
    .replace(Regex("^проспект "), "просп ").replace(Regex("^(бульвар|б р) "), "бул ")
    .replace(Regex("^(бул )?(тараса|т) шевченка$"), "$1шевченка")

data class Street(val name: String, val homes: Map<String, List<String>>, val remoteId: Any? = null) {
    val key = streetKey(name)
    val numbered = homes.values.any { it.isNotEmpty() }
    fun matches(input: String): List<String> {
        val number = input.uppercase().replace(Regex("[№\\s]"), "")
            .map { ch -> "ABCEHIKMOPTX".indexOf(ch).let { if (it < 0) ch else "АВСЕНІКМОРТХ"[it] } }
            .joinToString("").replace(Regex("(\\d)-([А-ЯІЇЄҐ])$"), "$1$2")
        if (number.isEmpty()) return homes.keys.toList()
        return homes.filterValues { entries -> entries.any { entry ->
            if ('-' !in entry) entry == number else {
                val start = entry.substringBefore('-').toIntOrNull()
                val end = entry.substringAfter('-').toIntOrNull()
                val n = number.toIntOrNull()
                n != null && n.toString() == number && start != null && end != null && n in start..end
            }
        } }.keys.toList()
    }
}

data class Town(val id:String,val name:String,val caption:String,val city:Boolean,
                val networks:List<String>,val former:List<String>,val community:String) {
    val region=id.take(4)
    val key=searchKey(name)
}
class NetworkInfo(private val data:JSONObject, today:LocalDate) {
    val id=data.getString("id")
    val name=data.getString("name")
    val source=data.getString("source")
    val queues=data.getJSONArray("queues").strings()
    val external=data.optBoolean("external")
    val notice=data.optString("notice")
    val addressUrl=data.optString("addressUrl")
    val groupLabel=if(id=="chernivtsi") "Група" else "Підчерга"
    private val raw=data.optJSONObject("directory")
    private val directory=raw?.takeIf { !it.has("start") ||
        today.toString()>=it.getString("start") && today.toString()<it.getString("end") }
    val mapping=id+"/"+(directory?.optString("asOf")?:"manual")
    fun externalUrl(town:Town)=data.optJSONObject("channels")?.optString(town.id)
        ?.takeIf { it.isNotBlank() } ?: data.optString("botUrl")
    private fun record(town:Town)=directory?.getJSONObject("places")?.optJSONObject(town.id)
    fun local(town:Town)=record(town)?.optJSONArray("queues")?.strings()
    fun note(town:Town)=record(town)?.optString("note").orEmpty()
    fun suggestions(town:Town)=directory?.optJSONObject("suggestions")?.optJSONArray(town.id)?.strings().orEmpty()
    fun hasAddress(town:Town)=record(town)?.let { it.optBoolean("hasStreets") ||
        (it.optJSONObject("streets")?.length()?:0)>0 }==true
    fun streets(town:Town)=record(town)?.optJSONObject("streets")?.let(::parseStreets).orEmpty()
    fun auto(town:Town)=local(town)?.singleOrNull()?.takeIf { note(town).isEmpty() }.orEmpty()
}

fun parseStreets(entries:JSONObject)=entries.keys().asSequence().map { name ->
    val data=entries.optJSONObject(name)
    if(data==null) Street(name,emptyMap(),entries.get(name))
    else Street(name,data.keys().asSequence().associateWith { q ->
        data.getString(q).split(',').filter(String::isNotEmpty)
    })
}.sortedBy { it.key }.toList()

class Directory(towns:String, networks:String, today:LocalDate) {
    private val source=JSONObject(networks)
    val providers=source.getJSONArray("networks").let { rows ->
        List(rows.length()) { NetworkInfo(rows.getJSONObject(it),today) }.associateBy { it.id }
    }
    val others=source.getJSONArray("others").let { rows ->
        List(rows.length()) { rows.getJSONArray(it).strings() }
    }
    val uncovered=source.getJSONArray("uncovered").strings()
    val regions=source.getJSONObject("regions").let { names ->
        names.keys().asSequence().map { it to names.getString(it) }.toList()
            .sortedWith(compareBy<Pair<String,String>> { it.first in uncovered }
                .thenBy(java.text.Collator.getInstance(java.util.Locale.forLanguageTag("uk"))) { it.second })
    }
    val places=JSONArray(towns).let { rows ->
        List(rows.length()) { i ->
            val row=rows.getJSONArray(i)
            Town(row.getString(0),row.getString(1),row.getString(2),row.getBoolean(3),
                row.getJSONArray(4).strings(),row.getJSONArray(5).strings().map(::searchKey),searchKey(row.getString(6)))
        }
    }
    private val activeRegions=places.filter { status(it).isEmpty() }.map { it.region }.toSet()
    fun regionStatus(code:String)=when {
        code.isEmpty() || code in activeRegions -> ""
        code in uncovered -> "Немає даних"
        else -> "Лише в оператора"
    }
    fun status(t:Town)=when {
        t.networks.isEmpty() -> if(t.region in uncovered)"Немає даних" else "Скоро буде доступно"
        t.networks.all { providers.getValue(it).external } -> "Лише в оператора"
        else -> ""
    }
    fun search(input:String,region:String=""):List<Town> {
        val key=searchKey(input)
        val letters=key.count { it.isLetter() }
        if(letters<2)return emptyList()
        return places.asSequence().filter { region.isEmpty() || region==it.region }.mapNotNull { t ->
            val rank=when {
                t.key==key -> if(t.city)0 else 1
                letters<3 -> return@mapNotNull null
                key.startsWith(t.key+" ") && t.community.startsWith(key.substring(t.key.length+1))->2
                t.key.startsWith(key) -> if(t.city)3 else 4
                key in t.key->5
                t.former.any { key in it }->6
                else->return@mapNotNull null
            }
            rank to t
        }.sortedWith(compareBy<Pair<Int,Town>> { it.first }.thenBy { it.second.name }).map { it.second }.toList()
    }
}
