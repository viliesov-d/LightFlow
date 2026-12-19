package ua.lightflow.app

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

val queues = (1..6).flatMap { listOf("$it.1", "$it.2") }
private fun JSONArray.strings() = List(length()) { getString(it) }

fun searchKey(value: String) = value.lowercase()
    .replace(Regex("['’ʼ\u0060]"), "").replace(Regex("[.\\s-]+"), " ").trim()
fun streetKey(value: String) = searchKey(value)
    .replace(Regex("^вулиця "), "вул ").replace(Regex("^провулок "), "пров ")
    .replace(Regex("^проспект "), "просп ").replace(Regex("^(бульвар|б р) "), "бул ")
    .replace(Regex("^(бул )?(тараса|т) шевченка$"), "$1шевченка")

data class Street(val name: String, val homes: Map<String, List<String>>) {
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

data class Town(val id: String, val name: String, val caption: String, val city: Boolean) {
    val key = searchKey(name)
}

class Directory(towns: String, addresses: String, today: LocalDate) {
    private val directory = JSONObject(addresses)
    val active = today.toString() >= directory.getString("start") && today.toString() < directory.getString("end")
    val source = directory.getString("source")
    val places = JSONArray(towns).let { rows ->
        List(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val type = row.getString("type")
            Town(row.getString("id"), row.getString("name"),
                "$type · " + row.getString("community") + " громада · " + row.getString("district") + " район",
                type == "місто")
        }
    }
    fun search(input: String): List<Town> {
        val key = searchKey(input)
        if (key.count { it.isLetter() } < 3) return emptyList()
        return places.filter { key in it.key }.sortedWith(
            compareBy<Town> { when { it.key == key -> 0; it.key.startsWith(key) -> 1; else -> 2 } }
                .thenByDescending { it.city }.thenBy { it.name })
    }
    private fun record(town: Town?) = if (town != null && active)
        directory.getJSONObject("places").optJSONObject(town.id) else null
    fun local(town: Town?) = record(town)?.getJSONArray("queues")?.strings()
    fun note(town: Town?) = record(town)?.optString("note").orEmpty()
    fun suggestions(town: Town?) = if (active && town != null)
        directory.getJSONObject("suggestions").optJSONArray(town.id)?.strings().orEmpty() else emptyList()
    fun streets(town: Town?): List<Street> {
        val streets = record(town)?.optJSONObject("streets") ?: return emptyList()
        return streets.keys().asSequence().map { name ->
            val data = streets.getJSONObject(name)
            Street(name, data.keys().asSequence().associateWith { q ->
                data.getString(q).split(',').filter(String::isNotEmpty)
            })
        }.sortedBy { it.key }.toList()
    }
}
