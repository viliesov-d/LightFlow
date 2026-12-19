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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

data class Choice(val town: Town?, val queue: String, val manual: Boolean=false,
                  val street: String="", val house: String="")

@Composable
fun Action(text: String, color: Color=ink, click: () -> Unit) {
    Box(Modifier.heightIn(min=44.dp).clickable(onClick=click),contentAlignment=Alignment.Center) {
        Text(text,fontSize=14.sp,color=color,fontWeight=medium)
    }
}

@Composable
private fun SearchBox(text: String, hint: String, modifier: Modifier, onFocus: (Boolean)->Unit,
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
private fun InputRow(focused: Boolean, content: @Composable RowScope.()->Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(Modifier.fillMaxWidth().heightIn(min=52.dp).background(surface,shape)
        .border(1.dp,if(focused)yellow else edge,shape).padding(start=14.dp),
        verticalAlignment=Alignment.CenterVertically,content=content)
}

@Composable
private fun <T> Suggestions(options:List<T>, key:(T)->String, name:(T)->String,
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
fun Picker(dir:Directory, choice:Choice, choose:(Choice)->Unit) {
    val town=choice.town
    val local=dir.local(town)
    val options=if(choice.manual) queues else local ?: queues
    val streets=remember(dir,town){dir.streets(town)}
    val focus=LocalFocusManager.current
    val townFocus=remember { FocusRequester() }
    val streetFocus=remember { FocusRequester() }
    var query by rememberSaveable { mutableStateOf(town?.name.orEmpty()) }
    var road by rememberSaveable(choice.street,choice.town) { mutableStateOf(choice.street) }
    var number by rememberSaveable(choice.house,choice.town) { mutableStateOf(choice.house) }
    var address by rememberSaveable { mutableStateOf(false) }
    var requested by rememberSaveable { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var active by remember { mutableStateOf("") }
    val matches=remember(query,dir) { dir.search(query) }
    val street=remember(streets,road){ streets.find { it.name==road } }
    val roads=remember(streets,road) {
        val key=streetKey(road)
        streets.filter { key in it.key }.sortedBy { !it.key.startsWith(key) }
    }
    fun setTown(value:Town?) {
        val list=dir.local(value)
        val q=if(value==null) choice.queue.ifEmpty { "1.1" }
            else if(list?.size==1 && dir.note(value).isEmpty()) list.first() else ""
        number=""; road=""
        address=value!=null && requested
        if (value!=null) {
            query=value.name
            requested=false
            focus.clearFocus()
        }
        choose(Choice(value,q))
    }
    fun pickRoad(item:Street) {
        road=item.name
        number=""
        focus.clearFocus()
    }
    LaunchedEffect(town,address) {
        if(address && streets.isNotEmpty() && road.isEmpty()) streetFocus.requestFocus()
    }
    val small=LocalWindowInfo.current.containerSize.width < with(LocalDensity.current) { 371.dp.roundToPx() }
    Row(Modifier.fillMaxWidth().padding(bottom=8.dp),verticalAlignment=Alignment.CenterVertically) {
        Icon(painterResource(R.drawable.mark),null,Modifier.size(24.dp,29.dp),tint=yellow)
        Text("LightFlow",Modifier.padding(start=7.dp),fontSize=if(small)21.sp else 23.sp,
            fontWeight=androidx.compose.ui.text.font.FontWeight.Bold,letterSpacing=(-1).sp)
        Spacer(Modifier.weight(1f))
        if(town==null || streets.isNotEmpty()) Row(Modifier.heightIn(min=44.dp).clickable {
            if(town==null) { requested=true;townFocus.requestFocus() }
            else { focus.clearFocus(); address=!address }
        },verticalAlignment=Alignment.CenterVertically) {
            Glyph(R.drawable.ic_search,17,yellow)
            Text("Знайти підчергу",Modifier.padding(start=7.dp),fontSize=if(small)13.sp else 14.sp,
                color=if(address)yellow else ink,fontWeight=medium)
        }
    }
    InputRow(active=="town" || menu) {
        Glyph(R.drawable.ic_pin,19)
        Spacer(Modifier.width(9.dp))
        SearchBox(query,"Місто чи село",Modifier.weight(1f).focusRequester(townFocus),
            { if(it) active="town" else if(active=="town") active="" },
            { matches.firstOrNull()?.let { setTown(it) } }) {
            query=it
            if(town!=null)setTown(null)
            townFocus.requestFocus()
        }
        VerticalDivider(Modifier.height(22.dp),color=edge)
        Box {
            Row(Modifier.width(82.dp).height(50.dp).clickable { focus.clearFocus();menu=true }
                .semantics {contentDescription="Підчерга"},verticalAlignment=Alignment.CenterVertically,
                horizontalArrangement=Arrangement.Center) {
                Text(choice.queue.ifEmpty { "—" }, fontWeight=medium)
                Spacer(Modifier.width(10.dp))
                Glyph(R.drawable.ic_chevron,16)
            }
            DropdownMenu(menu,{menu=false},Modifier.heightIn(max=360.dp),containerColor=surface) {
                options.forEach { q ->
                    DropdownMenuItem(text={Text(q,color=if(q==choice.queue)yellow else ink)},onClick={
                        menu=false
                        if(q!=choice.queue) { road="";number="";address=false;choose(Choice(town,q,choice.manual)) }
                    })
                }
            }
        }
    }
    if(active=="town" && town==null && query.count(Char::isLetter)>=3)
        Suggestions(matches,{it.id},{it.name},{it.caption}) { setTown(it) }
    if(town==null)return
    val suggested=dir.suggestions(town)
    val note=when {
        !dir.active -> "Термін дії переліку минув"
        choice.manual -> "Ручний вибір"
        dir.note(town).isNotEmpty() -> dir.note(town)
        suggested.isNotEmpty() -> "За попередніми графіками — "+suggested.joinToString()+". Лише підказка."
        local==null -> "Підчергу не визначено"
        dir.places.any { it.id!=town.id && it.name==town.name } -> town.caption
        else -> ""
    }
    if(note.isNotEmpty()) Text(note,Modifier.padding(top=8.dp),fontSize=14.sp,color=dim)
    Row(horizontalArrangement=Arrangement.spacedBy(16.dp)) {
        if(choice.queue.isNotEmpty() && options.size>1) Action("Порівняти",dim) {
            focus.clearFocus();choose(choice.copy(queue=""))
        }
        if(local!=null) Action(if(choice.manual)"Місцеві підчерги" else "Інша підчерга",dim) {
            focus.clearFocus()
            if(choice.manual) setTown(town)
            else { number="";road="";address=false;choose(Choice(town,"",true)) }
        }
    }
    if(!address || streets.isEmpty())return
    val candidates=street?.matches(number).orEmpty()
    val valid=street!=null && (!street.numbered || number.isNotBlank()) && candidates.size==1
    fun apply() {
        if(valid) {
            focus.clearFocus()
            address=false
            choose(Choice(town,candidates.first(),false,road,number))
        }
    }
    InputRow(active=="street" || active=="house") {
        SearchBox(road,"Вулиця",Modifier.weight(1f).focusRequester(streetFocus),
            { if(it)active="street" else if(active=="street")active="" },
            { roads.firstOrNull()?.let { pickRoad(it) } }) {
            road=it;number="";streetFocus.requestFocus()
        }
        VerticalDivider(Modifier.height(22.dp),color=edge)
        if(street?.numbered==true) {
            SearchBox(number,"Будинок",Modifier.width(115.dp).padding(start=9.dp),
                { if(it)active="house" else if(active=="house")active="" },{apply()}) { number=it.take(16) }
        } else Text("Будинок",Modifier.width(104.dp).padding(start=10.dp),color=dim.copy(alpha=.5f))
    }
    if(active=="street") Suggestions(roads,{it.name},{it.name}) { pickRoad(it) }
    if(active=="house" && number.isNotBlank() && street!=null) {
        val homes=remember(street,number) {
            street.homes.values.flatten().filter {
                '-' !in it && it.startsWith(number.trim(),ignoreCase=true) && !it.equals(number.trim(),ignoreCase=true)
            }.distinct().take(8)
        }
        if(homes.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement=Arrangement.spacedBy(12.dp)) {
            homes.forEach { home ->
                Box(Modifier.widthIn(min=44.dp),contentAlignment=Alignment.Center) {
                    Action(home,yellow) { number=home; focus.clearFocus() }
                }
            }
        }
    }
    if(street!=null) Row(verticalAlignment=Alignment.CenterVertically) {
        val result=when {
            valid && !street.numbered -> "За вулицею — "+candidates.first()+" · без номерів будинків"
            valid -> "Підчерга "+candidates.first()+if(street.homes.values.any {it.isEmpty()})" · неповний перелік будинків" else ""
            candidates.isEmpty() -> "Будинку немає в переліку. Вулиця — "+street.homes.keys.joinToString()
            number.isBlank() -> "Вулиця — "+candidates.joinToString()
            else -> "Можливі підчерги — "+candidates.joinToString()
        }
        Text(result,Modifier.weight(1f).padding(vertical=8.dp),fontSize=14.sp,color=if(valid)yellow else dim)
        if(valid) Row(Modifier.heightIn(min=44.dp).clickable { apply() },verticalAlignment=Alignment.CenterVertically) {
            Text("Графік",color=yellow,fontSize=14.sp,fontWeight=medium)
            Spacer(Modifier.width(6.dp))
            Glyph(R.drawable.ic_arrow,16,yellow)
        }
    }
}
