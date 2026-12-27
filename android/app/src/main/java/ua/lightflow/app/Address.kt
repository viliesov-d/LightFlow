package ua.lightflow.app

import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*
import org.json.JSONObject

private const val ADDRESS="/ukraine/addresses/"
data class House(val id:Any,val name:String,val queues:List<String>?)
fun parseHouses(data:JSONObject):List<House> {
    val rows=data.getJSONArray("houses")
    return List(rows.length()) { i->
        val row=rows.getJSONArray(i)
        House(row.get(0),row.getString(1),row.optJSONArray(2)?.strings())
    }
}
private suspend fun streets(op:NetworkInfo,town:Town)=withContext(Dispatchers.Default) {
    if(op.id=="cherkasy")op.streets(town)
    else {
        val data=JSONObject(request(ADDRESS+town.id+"?operator="+op.id))
        require(data.getString("operator")==op.id && data.getString("id")==town.id)
        parseStreets(data.getJSONObject("streets"))
    }
}

@Composable
fun Address(op:NetworkInfo,choice:Choice,apply:(String,String,String)->Unit) {
    val town=choice.town?:return
    val focus=LocalFocusManager.current
    var road by remember { mutableStateOf(choice.street) }
    var number by remember { mutableStateOf(choice.house) }
    var list by remember { mutableStateOf<List<Street>>(emptyList()) }
    var street by remember { mutableStateOf<Street?>(null) }
    var houses by remember { mutableStateOf<List<House>>(emptyList()) }
    var active by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var submitted by remember { mutableStateOf(false) }
    var candidates by remember { mutableStateOf<List<String>>(emptyList()) }
    val selected=street
    var backupFailed by remember(road,number) { mutableStateOf(false) }
    val backup=op.id=="dtek-kyiv" && error
    val roads=remember(list,road){ val key=streetKey(road);list.filter { key in it.key }.sortedBy { !it.key.startsWith(key) } }
    val matches=remember(houses,number){houses.filter { it.name.startsWith(number.trim(),true) }}
    val house=matches.singleOrNull { it.name.equals(number.trim(),true) }
    val local=selected?.takeIf { it.remoteId==null }
    val result=local?.matches(number)?:candidates
    LaunchedEffect(retry) {
        error=false;loading=true
        try {
            list=streets(op,town)
            error=list.isEmpty()
            street=list.singleOrNull { it.name==road }
        } catch(e:Exception) { if(e is CancellationException)throw e;error=true }
        finally { loading=false }
    }
    LaunchedEffect(selected,retry) {
        val id=selected?.remoteId?:return@LaunchedEffect
        loading=true
        try {
            val body=JSONObject().put("id",town.id).put("streetId",id)
            houses=withContext(Dispatchers.Default) { parseHouses(JSONObject(request(ADDRESS+op.id,body))) }
            error=houses.isEmpty()
        } catch(e:Exception) { if(e is CancellationException)throw e;error=true }
        finally { loading=false }
    }
    LaunchedEffect(submitted,road,number) {
        if(!submitted)return@LaunchedEffect
        backupFailed=false
        loading=true
        try {
            val values=when {
                backup -> {
                    val body=JSONObject().put("id",town.id).put("street",road).put("number",number)
                    listOf(JSONObject(request(ADDRESS+"yasno-kyiv",body)).getString("queue"))
                }
                house?.queues!=null -> house.queues
                house!=null -> {
                    val body=JSONObject().put("id",town.id).put("streetId",selected?.remoteId).put("houseId",house.id)
                    JSONObject(request(ADDRESS+op.id,body)).getJSONArray("queues").strings()
                }
                else -> emptyList()
            }
            require(values.isNotEmpty() && values.all { it in op.queues })
            if(values.size==1)apply(values.first(),road,number) else candidates=values
        } catch(e:Exception) { if(e is CancellationException)throw e;backupFailed=backup;error=true }
        finally { loading=false;submitted=false }
    }
    if(op.id!="cherkasy") Text(if(backup)"Резервний пошук передає вулицю й будинок до YASNO після натискання."
        else "Для пошуку запитуємо дані в оператора. Адресу зберігаємо на пристрої.",
        fontSize=13.sp,lineHeight=18.sp,color=dim,modifier=Modifier.padding(vertical=8.dp))
    InputRow(active=="street") {
        SearchBox(road,"Вулиця",Modifier.weight(1f),{active=if(it)"street" else ""},{focus.clearFocus()}) {
            road=it;street=null;number="";houses=emptyList();candidates=emptyList();submitted=false
            if(!backup && list.isNotEmpty())error=false
        }
    }
    if(active=="street" && list.isNotEmpty() && !backup) Suggestions(roads,{it.name},{it.name}) {
        street=it;road=it.name;number="";houses=emptyList();candidates=emptyList();error=false;focus.clearFocus()
    }
    if(backup || selected!=null && local?.numbered!=false) {
        Spacer(Modifier.height(8.dp))
        InputRow(active=="house") {
            SearchBox(number,"Будинок",Modifier.weight(1f),{active=if(it)"house" else ""},{focus.clearFocus()}) {
                number=it.take(16);candidates=emptyList();submitted=false
            }
        }
    }
    if(active=="house" && houses.isNotEmpty() && !backup) Suggestions(matches,{it.id.toString()},{it.name}) {
        number=it.name;candidates=emptyList();focus.clearFocus()
    }
    when {
        loading -> Text("Перевіряємо…",color=dim)
        backup && road.isNotBlank() && number.isNotBlank() -> {
            if(backupFailed)Text("YASNO не підтвердив підчергу. Перевірте адресу або виберіть підчергу вручну.",color=dim,fontSize=14.sp)
            Action("Знайти через YASNO",yellow){submitted=true}
        }
        error -> {
            Text("Не вдалося визначити підчергу. Виберіть її вручну або повторіть пошук.",color=dim,fontSize=14.sp)
            Action("Повторити",yellow){street=null;houses=emptyList();retry++}
        }
        local?.numbered==true && number.isBlank()->Text("Вкажіть номер будинку",color=dim)
        result.isNotEmpty()->result.filter { it in op.queues }.forEach { q->
            Action("Графік · $q",yellow) { apply(q,road,number) }
        }
        local!=null -> Text("Будинку немає в переліку",color=dim)
        house!=null -> Action("Знайти підчергу будинку",yellow){submitted=true}
        selected!=null -> Text("Виберіть будинок із переліку",color=dim)
    }
}
