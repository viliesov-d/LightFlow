package ua.lightflow.app

import android.content.Context
import android.content.Intent
import android.net.Uri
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
                            Directory(read("towns.json"),read("address-directory.json"),date)
                        }
                    }
                    dir?.let { Home(it,now,resumed) }
                }
            }
        }
    }
}

private fun Context.restore(dir:Directory):Choice {
    val town=dir.places.firstOrNull { it.id==prefs.getString("town","") }
    val manual=prefs.getBoolean("manual",false) && dir.local(town)!=null
    val available=if(manual)queues else dir.local(town) ?: queues
    val queue=selected.takeIf { it in available } ?: if(town==null)"1.1" else ""
    return Choice(town,queue,manual,prefs.getString("street","").orEmpty(),prefs.getString("house","").orEmpty())
}

@Composable
private fun Home(dir:Directory,now:ZonedDateTime,resumed:Boolean) {
    val context=LocalContext.current
    val focus=LocalFocusManager.current
    var choice by remember(dir){ mutableStateOf(context.restore(dir)) }
    val queue=choice.queue
    fun select(new:Choice) {
        context.prefs.edit().putString("town",new.town?.id).putString("queue",new.queue)
            .putBoolean("manual",new.manual).putString("street",new.street).putString("house",new.house).apply()
        if(new.queue!=queue) context.updateWidget(null)
        choice=new
    }
    val today=now.toLocalDate()
    var future by rememberSaveable { mutableStateOf(false) }
    val date=if(future) today.plusDays(1) else today
    var refresh by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var schedule by remember(queue,today){ mutableStateOf<Schedule?>(null) }
    var comparison by remember(queue,date){ mutableStateOf<Map<String,String>?>(null) }
    LaunchedEffect(queue,today,if(queue.isEmpty())date else today,refresh,resumed) {
        if(!resumed)return@LaunchedEffect
        while(isActive) {
            loading=true
            if(queue.isEmpty()) {
                comparison = try { overview(date) } catch(e:Exception) {
                    if(e is CancellationException) throw e
                    null
                }
            } else {
                val result=download(queue,today)
                schedule=result
                context.updateWidget(result)
            }
            loading=false
            delay(120000)
        }
    }
    val current=schedule?.today?.takeIf { it.fresh(now.toInstant()) }
    val tomorrow=schedule?.tomorrow?.takeIf { it.fresh(now.toInstant()) }
    val day=if(future)tomorrow else current
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().imePadding(),contentAlignment=Alignment.TopCenter) {
        val wide=maxWidth>=820.dp
        Column(Modifier.widthIn(max=if(wide)1040.dp else 550.dp).fillMaxWidth()
            .verticalScroll(rememberScrollState()).padding(horizontal=if(maxWidth<371.dp)14.dp else 20.dp)
            .padding(top=12.dp,bottom=16.dp)) {
            Picker(dir,choice,::select)
            Spacer(Modifier.height(16.dp))
            val changeDay:(Boolean)->Unit={ focus.clearFocus(); future=it }
            if(wide && day!=null) {
                HorizontalDivider(color=edge)
                Row(Modifier.padding(vertical=32.dp),horizontalArrangement=Arrangement.spacedBy(48.dp),
                    verticalAlignment=Alignment.CenterVertically) {
                    Dial(day,queue,now,future,Modifier.weight(1.08f))
                    Column(Modifier.weight(1f)) {
                        Days(date,future,changeDay)
                        Intervals(day,tomorrow,now,future)
                    }
                }
            } else {
                Days(date,future,changeDay)
                when {
                    queue.isEmpty() && comparison!=null -> {
                        val local=if(choice.manual)null else dir.local(choice.town)
                        Text(if(local==null)"Підчерги області" else "Відключення",fontSize=21.sp,
                            fontWeight=medium,modifier=Modifier.padding(top=24.dp,bottom=16.dp))
                        val suggested=dir.suggestions(choice.town)
                        (local ?: queues).sortedBy { it !in suggested }.forEach { q ->
                            HorizontalDivider(color=edge)
                            Row(Modifier.fillMaxWidth().heightIn(min=54.dp).clickable {
                                focus.clearFocus()
                                select(choice.copy(queue=q,street="",house=""))
                            },verticalAlignment=Alignment.CenterVertically) {
                                Text(q,Modifier.width(48.dp),fontSize=18.sp,fontWeight=medium,color=if(q in suggested)yellow else ink)
                                Text(comparison?.get(q).orEmpty(),Modifier.weight(1f),color=Color(0xFFC2C2C7),fontSize=15.sp)
                                Text("›",color=dim,fontSize=22.sp)
                            }
                        }
                    }
                    day!=null -> {
                        Spacer(Modifier.height(16.dp))
                        Dial(day,queue,now,future,Modifier.align(Alignment.CenterHorizontally).widthIn(max=386.dp).fillMaxWidth())
                        Spacer(Modifier.height(12.dp))
                        Intervals(day,tomorrow,now,future)
                    }
                    else -> Column(Modifier.fillMaxWidth().height(280.dp),horizontalAlignment=Alignment.CenterHorizontally,
                        verticalArrangement=Arrangement.Center) {
                        Glyph(R.drawable.ic_calendar,34)
                        Spacer(Modifier.height(10.dp))
                        Text(if(loading)"Оновлюємо…" else "Графік поки недоступний",fontSize=20.sp)
                    }
                }
            }
            Spacer(Modifier.height(28.dp))
            HorizontalDivider(color=edge)
            Row(Modifier.fillMaxWidth().padding(vertical=8.dp),verticalAlignment=Alignment.CenterVertically) {
                val source=day?.source?.ifEmpty { dir.source } ?: dir.source
                Row(Modifier.heightIn(min=44.dp).clickable {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(source))) }
                },verticalAlignment=Alignment.CenterVertically) {
                    Text(if(source.startsWith("https://t.me/"))"Telegram обленерго" else "Черкасиобленерго",
                        fontSize=13.sp,color=dim)
                    Glyph(R.drawable.ic_external,15)
                }
                Spacer(Modifier.weight(1f))
                Row(Modifier.heightIn(min=44.dp).widthIn(min=44.dp).clickable(enabled=!loading){ refresh++ }
                    .semantics { contentDescription="Оновити графік" },verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.End) {
                    if(day!=null) Text("Оновлено "+day.checked.atZone(kyiv).format(clock),
                        Modifier.padding(end=8.dp),fontSize=13.sp,color=dim)
                    Glyph(R.drawable.ic_refresh,17)
                }
            }
        }
    }
}
