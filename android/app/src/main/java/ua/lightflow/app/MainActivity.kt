package ua.lightflow.app

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.*
import java.time.*

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme=darkColorScheme(primary=yellow,background=Color.Black,
                surface=surface,onSurface=ink,onBackground=ink)) {
                Surface(Modifier.fillMaxSize(),color=Color.Black,contentColor=ink) {
                    var now by remember { mutableStateOf(ZonedDateTime.now(kyiv)) }
                    var resumed by remember { mutableStateOf(false) }
                    LifecycleResumeEffect(Unit) {
                        now=ZonedDateTime.now(kyiv)
                        resumed=true
                        onPauseOrDispose { resumed=false }
                    }
                    LaunchedEffect(resumed) {
                        while(resumed) {
                            now=ZonedDateTime.now(kyiv)
                            delay(1000)
                        }
                    }
                    val date=now.toLocalDate()
                    var dir by remember { mutableStateOf<Directory?>(null) }
                    LaunchedEffect(date) {
                        dir=withContext(Dispatchers.IO) {
                            fun read(path:String)=assets.open(path).bufferedReader().use { it.readText() }
                            Directory(read("towns.json"),read("networks.json"),date)
                        }
                    }
                    dir?.let { Home(it,now,resumed) } ?: Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
                        CircularProgressIndicator(color=yellow)
                    }
                }
            }
        }
    }
}

private fun Context.restore(dir:Directory):Choice {
    val id=prefs.getString("town","")
    val town=dir.places.firstOrNull { it.id==id } ?: return Choice(null,"")
    val operator=prefs.getString("operator","cherkasy").orEmpty()
    val op=dir.providers[operator]?.takeIf { operator in town.networks } ?:return Choice(null,"")
    val manual=prefs.getBoolean("manual",false)
    val options=if(manual)op.queues else op.local(town)?:op.queues
    if(prefs.getString("mapping",op.mapping)!=op.mapping || selected !in options)
        return Choice(town,op.auto(town),operator=operator)
    return Choice(town,selected,manual,prefs.getString("street","").orEmpty(),
        prefs.getString("house","").orEmpty(),operator,sourcePreference)
}

private fun Context.persist(choice:Choice,dir:Directory) {
    val previous=widgetSelection
    prefs.edit().putString("town",choice.town?.id).putString("queue",choice.queue)
        .putString("operator",choice.operator).putString("preferred",choice.preferred)
        .putString("mapping",dir.providers[choice.operator]?.mapping)
        .putBoolean("manual",choice.manual).putString("street",choice.street)
        .putString("house",choice.house).apply()
    if(previous!=widgetSelection)updateWidget(null)
}

@Composable
private fun Home(dir:Directory,now:ZonedDateTime,resumed:Boolean) {
    val context=LocalContext.current
    val focus=LocalFocusManager.current
    var choice by remember(dir){ mutableStateOf(context.restore(dir)) }
    var changing by rememberSaveable { mutableStateOf(false) }
    val op=dir.providers[choice.operator]
    val town=choice.town
    val queue=choice.queue
    val today=now.toLocalDate()
    var future by rememberSaveable(choice.operator,choice.town?.id){ mutableStateOf(false) }
    val date=if(future)today.plusDays(1) else today
    var refresh by remember { mutableIntStateOf(0) }
    var schedule by remember(choice.operator,queue,today){ mutableStateOf<Schedule?>(null) }
    var overview by remember(choice.operator,queue,today){ mutableStateOf<List<Overview>?>(null) }
    var loading by remember { mutableStateOf(true) }
    fun select(next:Choice) {
        focus.clearFocus()
        context.persist(next,dir)
        choice=next
    }
    LaunchedEffect(dir) { context.persist(choice,dir) }
    LaunchedEffect(choice.operator,queue,today,refresh,resumed,changing) {
        if(!resumed || op==null || op.external || changing)return@LaunchedEffect
        while(isActive) {
            loading=true
            if(queue.isEmpty()) {
                overview=try { withContext(Dispatchers.Default){ overview(op,today) } }
                catch(e:Exception) { if(e is CancellationException)throw e;null }
            } else {
                val fetched=download(op.id,queue,today,choice.preferred)
                val result=if(fetched.days.size==2)fetched.choose(choice.preferred,Instant.now()) else fetched
                schedule=result
                context.updateWidget(result)
            }
            loading=false
            delay(120000)
        }
    }
    val at=now.toInstant()
    val index=if(future)1 else 0
    val data=schedule?.days?.getOrNull(index)
    val day=data?.pick(choice.preferred,at,allowStale=!future)
    val next=schedule?.days?.getOrNull(1)?.pick(choice.preferred,at)
    val comparison=overview?.getOrNull(index)?.takeIf { it.expiresAt?.isAfter(at)!=false }
    val scroll=rememberScrollState()
    LaunchedEffect(changing,town?.id,queue,choice.operator) { scroll.scrollTo(0) }
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().imePadding(),contentAlignment=Alignment.TopCenter) {
        val wide=maxWidth>=820.dp && day!=null && !changing
        Column(Modifier.widthIn(max=if(wide)1040.dp else 550.dp).fillMaxWidth()
            .verticalScroll(scroll).padding(horizontal=if(maxWidth<371.dp)14.dp else 20.dp)
            .padding(top=12.dp,bottom=16.dp)) {
            Picker(dir,choice,::select,changing) { changing=it }
            if(changing || op==null || town==null || op.external)return@Column
            Spacer(Modifier.height(12.dp))
            Days(date,future) { focus.clearFocus();future=it }
            fun prefer(url:String) {
                select(choice.copy(preferred=url))
                schedule?.takeIf { it.days.size==2 }?.let {
                    val result=it.choose(url,at)
                    schedule=result
                    context.updateWidget(result)
                }
            }
            when {
                queue.isEmpty() && comparison!=null -> {
                    val local=if(choice.manual)null else op.local(town)
                    val suggested=op.suggestions(town)
                    Text(if(op.id=="chernivtsi")"Групи оператора" else "Підчерги",fontSize=21.sp,
                        fontWeight=medium,modifier=Modifier.padding(top=24.dp,bottom=16.dp))
                    if(suggested.isNotEmpty())Text("За попередніми графіками · "+suggested.joinToString(),
                        fontSize=13.sp,color=dim)
                    (local?:op.queues).sortedBy { it !in suggested }.forEach { q->
                        HorizontalDivider(color=edge)
                        Row(Modifier.fillMaxWidth().heightIn(min=54.dp).clickable {
                            select(choice.copy(queue=q,street="",house=""))
                        }.padding(vertical=9.dp),verticalAlignment=Alignment.CenterVertically) {
                            Text(q,Modifier.width(50.dp),fontSize=18.sp,fontWeight=medium,color=if(q in suggested)yellow else ink)
                            Text(comparison.rows[q].orEmpty(),Modifier.weight(1f),color=Color(0xFFC2C2C7),fontSize=15.sp)
                            Text("›",color=dim,fontSize=22.sp)
                        }
                    }
                }
                day!=null -> {
                    if(day.trust!="official") Text(if(day.trust=="stale")"Застарілий графік · години могли змінитися"
                        else trustLabel(day.trust)+" · години можуть змінитися",color=yellow,fontSize=14.sp,
                        modifier=Modifier.padding(top=14.dp))
                    if(wide) {
                        Row(Modifier.padding(vertical=24.dp),horizontalArrangement=Arrangement.spacedBy(42.dp),
                            verticalAlignment=Alignment.CenterVertically) {
                            Dial(day,queue,now,future,Modifier.weight(1f),op.groupLabel)
                            Column(Modifier.weight(1f)) { Intervals(day,next,now,future) }
                        }
                    } else {
                        Spacer(Modifier.height(16.dp))
                        Dial(day,queue,now,future,Modifier.align(Alignment.CenterHorizontally).widthIn(max=386.dp).fillMaxWidth(),op.groupLabel)
                        Spacer(Modifier.height(12.dp))
                        Intervals(day,next,now,future)
                    }
                }
                else -> {
                    val message=when {
                        data!=null && data.choices.count { it.fresh(at) || !future && it.trust=="stale" }>1 -> "Джерела різняться. Оберіть графік"
                        loading -> "Оновлюємо…"
                        schedule?.todayError!=null || queue.isEmpty() -> "Не вдалося оновити графік"
                        data?.choices?.isNotEmpty()==true -> "Графік уточнюється"
                        else -> reasonLabel(data?.reason.orEmpty())
                    }
                    Column(Modifier.fillMaxWidth().heightIn(min=210.dp),horizontalAlignment=Alignment.CenterHorizontally,
                        verticalArrangement=Arrangement.Center) {
                        Glyph(R.drawable.ic_calendar,34)
                        Spacer(Modifier.height(12.dp))
                        Text(message,fontSize=19.sp,fontWeight=medium)
                    }
                }
            }
            Spacer(Modifier.height(20.dp))
            HorizontalDivider(color=edge)
            if(data!=null && data.choices.size>1) data.choices.filter {
                it.fresh(at) || !future && it.trust=="stale"
            }.forEach { option->
                val name=option.refs.joinToString(" і "){it.name}
                Action((if(option==day)"✓ " else "")+name+" · "+option.checked.atZone(kyiv).format(clock),
                    if(option==day)yellow else ink) { prefer(option.source) }
            }
            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    if(day!=null) day.refs.forEach { ref->
                        Link(ref.name+" · "+ref.checked.atZone(kyiv).format(clock),ref.url)
                    } else {
                        val url=data?.source?.ifBlank { op.source }?:op.source
                        val host=runCatching { java.net.URI(url).host }.getOrNull()
                        Link(if(url==op.source)op.name else host?:op.name,url)
                        data?.checked?.let { Text("Перевірено "+it.atZone(kyiv).format(clock),fontSize=13.sp,color=dim) }
                    }
                }
                Box(Modifier.size(48.dp).clickable(enabled=!loading){refresh++}
                    .semantics {contentDescription="Оновити графік"},contentAlignment=Alignment.Center) {
                    Glyph(R.drawable.ic_refresh,18)
                }
            }
            Text("LightFlow — незалежний сервіс. Графік не підтверджує фактичну наявність світла.",
                color=dim,fontSize=12.sp,lineHeight=17.sp)
        }
    }
}
