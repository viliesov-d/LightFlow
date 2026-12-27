package ua.lightflow.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.activity.compose.BackHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

data class Choice(val town: Town?, val queue: String, val manual: Boolean=false,
                  val street: String="", val house: String="", val operator:String="", val preferred:String="")

@Composable
fun Action(text: String, color: Color=ink, click: () -> Unit) {
    Box(Modifier.heightIn(min=44.dp).clickable(onClick=click),contentAlignment=Alignment.Center) {
        Text(text,fontSize=14.sp,color=color,fontWeight=medium)
    }
}

@Composable
fun SearchBox(text: String, hint: String, modifier: Modifier, onFocus: (Boolean)->Unit,
                      onSubmit: ()->Unit, onText: (String)->Unit) {
    Row(modifier,verticalAlignment=Alignment.CenterVertically) {
        BasicTextField(text,onValueChange={ onText(it.take(100)) },singleLine=true,
            textStyle=LocalTextStyle.current.copy(color=ink,fontSize=16.sp),
            modifier=Modifier.weight(1f).heightIn(min=46.dp).onFocusChanged { onFocus(it.isFocused) }
                .semantics { contentDescription=hint },
            cursorBrush=SolidColor(yellow),
            keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),
            keyboardActions=KeyboardActions(onDone={onSubmit()}),
            decorationBox={ input ->
                Box(contentAlignment=Alignment.CenterStart) {
                    if(text.isEmpty()) Text(hint,color=dim,maxLines=1,fontSize=16.sp)
                    input()
                }
            })
        if(text.isNotEmpty()) Box(Modifier.size(40.dp).clickable { onText("") }
            .semantics { contentDescription="Очистити поле «$hint»" }, contentAlignment=Alignment.Center) {
            Glyph(R.drawable.ic_close,16)
        }
    }
}

@Composable
fun InputRow(focused: Boolean, content: @Composable RowScope.()->Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).background(surface,shape)
        .border(1.dp,if(focused)yellow else edge,shape).padding(start=14.dp),
        verticalAlignment=Alignment.CenterVertically,content=content)
}

@Composable
fun <T> Suggestions(options:List<T>, key:(T)->String, name:(T)->String,
                            caption:(T)->String={""}, select:(T)->Unit) {
    val shape=RoundedCornerShape(14.dp)
    LazyColumn(Modifier.fillMaxWidth().padding(top=6.dp).heightIn(max=270.dp)
        .background(Color(0xFF19191B),shape).border(1.dp,edge,shape),contentPadding=PaddingValues(6.dp)) {
        if(options.isEmpty()) item { Text("Збігів немає",Modifier.padding(12.dp),color=dim) }
        items(options,key=key) { option ->
            Column(Modifier.fillMaxWidth().clickable { select(option) }.padding(11.dp)) {
                Text(name(option),color=yellow,fontWeight=medium)
                val sub=caption(option)
                if(sub.isNotEmpty()) Text(sub, fontSize=13.sp,color=dim,lineHeight=18.sp)
            }
        }
    }
}

@Composable
fun Link(label:String,url:String) {
    val uri=LocalUriHandler.current
    if(url.startsWith("https://")) Action("$label ↗",dim) { runCatching { uri.openUri(url) } }
}

@Composable
private fun Brand() {
    Row(verticalAlignment=Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.mark),null,Modifier.size(24.dp,29.dp),tint=yellow)
        Text("LightFlow",Modifier.padding(start=7.dp),fontSize=22.sp,fontWeight=FontWeight.Bold,letterSpacing=(-1).sp)
    }
}

@Composable
private fun ColumnScope.Location(dir:Directory,cancel:(()->Unit)?,select:(Town,String)->Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var region by rememberSaveable { mutableStateOf("") }
    var menu by remember { mutableStateOf(false) }
    var other by remember { mutableStateOf(false) }
    var town by remember { mutableStateOf<Town?>(null) }
    val focus=LocalFocusManager.current
    val matches=remember(query,region,dir){ dir.search(query,region) }
    fun pick(t:Town) {
        focus.clearFocus()
        if(t.networks.size==1) select(t,t.networks.single()) else town=t
    }
    BackHandler(menu || town!=null || cancel!=null) {
        when { menu->menu=false; town!=null->town=null; else->cancel?.invoke() }
    }
    Row(verticalAlignment=Alignment.CenterVertically) {
        Brand()
        Spacer(Modifier.weight(1f))
        if(cancel!=null) Action("Скасувати",dim,cancel)
    }
    Spacer(Modifier.height(40.dp))
    Box(Modifier.align(Alignment.CenterHorizontally).size(76.dp).background(surface,RoundedCornerShape(38.dp))
        .border(1.dp,edge,RoundedCornerShape(38.dp)),contentAlignment=Alignment.Center) {
        Glyph(R.drawable.ic_pin,34,yellow)
    }
    val selected=town
    Text(selected?.name?:"Де ви живете?",Modifier.padding(vertical=22.dp),
        fontSize=28.sp,fontWeight=FontWeight.Bold,letterSpacing=(-0.8).sp)
    if(selected!=null) {
        Text(selected.caption,color=dim,fontSize=14.sp)
        Text("Оберіть свою мережу",Modifier.padding(top=20.dp,bottom=8.dp),fontWeight=medium)
        selected.networks.forEach { id->
            val op=dir.providers.getValue(id)
            HorizontalDivider(color=edge)
            Action(op.name+if(op.external)" · у оператора" else "",if(op.external)dim else yellow) { select(selected,id) }
        }
        Action("До пошуку",dim){town=null}
        return
    }
    var active by remember { mutableStateOf(false) }
    InputRow(active) {
        Glyph(R.drawable.ic_search,19)
        Spacer(Modifier.width(9.dp))
        SearchBox(query,"Місто чи село",Modifier.weight(1f),{active=it;if(it)menu=false},
            { matches.singleOrNull()?.takeIf { it.networks.isNotEmpty() }?.let(::pick) }) { query=it;menu=false }
    }
    val label=dir.regions.find { it.first==region }?.second?:"Усі області"
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).clickable { focus.clearFocus();menu=!menu }
        .padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically) {
        Text(label,Modifier.weight(1f),fontSize=15.sp,color=if(region.isEmpty())dim else yellow)
        Glyph(R.drawable.ic_chevron,16)
    }
    val box=Modifier.fillMaxWidth().heightIn(max=355.dp).background(surface,RoundedCornerShape(16.dp))
    if(menu) {
        val options=remember(dir) {
            val groups=dir.regions.groupBy { (id,_)->when {
                id in dir.uncovered -> 2
                dir.regionStatus(id).isNotEmpty() -> 1
                else->0
            } }
            listOf("" to "Усі області")+groups.toSortedMap().values.flatten()
        }
        LazyColumn(box,contentPadding=PaddingValues(6.dp)) {
            items(options,key={it.first}) { (code,name)->
                val status=dir.regionStatus(code)
                Column(Modifier.fillMaxWidth().clickable {region=code;menu=false}.padding(12.dp)) {
                    Text(name,color=when { status!=""->dim;region==code->yellow;else->ink })
                    if(status!="")Text(status,color=dim,fontSize=12.sp)
                }
            }
        }
    } else if(query.count(Char::isLetter)>=2) {
        LazyColumn(box,contentPadding=PaddingValues(6.dp)) {
            if(matches.isEmpty())item { Text("Збігів немає",Modifier.padding(12.dp),color=dim) }
            items(matches,key={it.id}) { t->
                val status=dir.status(t)
                Column(Modifier.fillMaxWidth().clickable(enabled=t.networks.isNotEmpty()) { pick(t) }.padding(12.dp)) {
                    Text(t.name,color=if(status.isEmpty())yellow else dim,fontWeight=medium)
                    Text(t.caption,fontSize=13.sp,lineHeight=18.sp,color=dim)
                    if(status.isNotEmpty()) Text(status,fontSize=13.sp,color=dim)
                }
            }
        }
    } else {
        Text("Введіть назву населеного пункту",fontSize=13.sp,color=dim)
    }
    if(!menu) {
        Action("Інші оператори",dim){other=!other}
        if(other) dir.others.forEach { Link(it[0],it[1]) }
    }
}

@Composable
fun ColumnScope.Picker(dir:Directory,choice:Choice,choose:(Choice)->Unit,changing:Boolean,change:(Boolean)->Unit) {
    val town=choice.town
    val op=dir.providers[choice.operator]
    if(town==null || op==null || changing) {
        Location(dir,if(town==null)null else {{change(false)}}) { t,id->
            choose(Choice(t,dir.providers.getValue(id).auto(t),operator=id))
            change(false)
        }
        return
    }
    var menu by remember { mutableStateOf(false) }
    var address by rememberSaveable(town.id,op.id) { mutableStateOf(false) }
    val local=op.local(town)
    val options=if(choice.manual)op.queues else local?:op.queues
    Row(Modifier.fillMaxWidth().padding(bottom=8.dp),verticalAlignment=Alignment.CenterVertically) {
        Brand()
        Spacer(Modifier.weight(1f))
        if(op.hasAddress(town))Action("Знайти підчергу",yellow) { address=!address }
        else if(op.addressUrl.isNotBlank())Link("За адресою",op.addressUrl)
    }
    InputRow(false) {
        Row(Modifier.weight(1f).heightIn(min=52.dp).clickable { change(true) },verticalAlignment=Alignment.CenterVertically) {
            Glyph(R.drawable.ic_pin,19)
            Spacer(Modifier.width(9.dp))
            Text(town.name,maxLines=1,overflow=TextOverflow.Ellipsis)
        }
        if(!op.external) {
            VerticalDivider(Modifier.height(22.dp),color=edge)
            Box {
                Row(Modifier.width(86.dp).height(52.dp).clickable { menu=true }
                    .semantics {contentDescription=op.groupLabel},verticalAlignment=Alignment.CenterVertically,
                    horizontalArrangement=Arrangement.Center) {
                    Text(choice.queue.ifEmpty { "Усі" },fontWeight=medium)
                    Spacer(Modifier.width(10.dp))
                    Glyph(R.drawable.ic_chevron,16)
                }
                DropdownMenu(menu,{menu=false},Modifier.heightIn(max=340.dp),containerColor=surface) {
                    options.forEach { q->
                        DropdownMenuItem(text={Text(q,color=if(q==choice.queue)yellow else ink)},onClick={
                            menu=false;address=false
                            choose(choice.copy(queue=q,street="",house=""))
                        })
                    }
                }
            }
        }
    }
    Text(op.name,Modifier.padding(top=8.dp),color=dim,fontSize=14.sp)
    if(choice.street.isNotBlank()) Text(listOf(choice.street,choice.house).filter(String::isNotBlank).joinToString(", "),color=dim,fontSize=13.sp)
    if(town.networks.size>1) {
        Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(16.dp)) {
            town.networks.filter { it!=op.id }.forEach { id->
                val other=dir.providers.getValue(id)
                Action("Перейти до "+other.name,yellow) { choose(Choice(town,other.auto(town),operator=id)) }
            }
        }
    }
    if(op.external) {
        Text("Години доступні лише в оператора",Modifier.padding(top=28.dp),fontSize=20.sp,fontWeight=medium)
        Link("Відкрити в Telegram",op.externalUrl(town))
        Link("Сайт оператора",op.source)
        return
    }
    val note=op.note(town).ifEmpty { op.notice }
    if(note.isNotBlank())Text(note,color=dim,fontSize=13.sp,lineHeight=18.sp)
    Row(horizontalArrangement=Arrangement.spacedBy(18.dp)) {
        if(choice.queue.isNotEmpty() && options.size>1) Action("Порівняти",dim) {
            choose(choice.copy(queue="",street="",house=""))
        }
        if(local!=null)Action(if(choice.manual)"Місцеві підчерги" else "Інша підчерга",dim) {
            choose(choice.copy(queue=if(choice.manual)op.auto(town) else "",manual=!choice.manual,street="",house=""))
        }
    }
    if(address)key(op.id,town.id) {
        Address(op,choice){ q,road,number->
            address=false
            choose(choice.copy(queue=q,manual=local!=null && q !in local,street=road,house=number))
        }
    }
}
