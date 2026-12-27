package ua.lightflow.app

import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.*

val ink = Color(0xFFF6F6F4)
val dim = Color(0xFFA1A1A6)
val edge = Color(0xFF29292B)
val yellow = Color(0xFFFFDA52)
val surface = Color(0xFF121213)
val medium = FontWeight.Medium
val dateFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMMM",Locale.forLanguageTag("uk"))

@Composable
fun Glyph(id: Int, size: Int = 18, tint: Color = dim) =
    Icon(painterResource(id),null,Modifier.size(size.dp),tint=tint)

@Composable
fun Days(date: LocalDate, future: Boolean, switch: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment=Alignment.CenterVertically) {
        listOf("Сьогодні","Завтра").forEachIndexed { i, text ->
            val active = (i == 1) == future
            Box(Modifier.height(46.dp).clickable { switch(i == 1) }
                .semantics { selected = active },contentAlignment=Alignment.Center) {
                Text(text, color=if(active) ink else dim, fontWeight=medium, fontSize=16.sp,
                    modifier=Modifier.padding(bottom=4.dp).drawTab(active))
            }
            Spacer(Modifier.width(20.dp))
        }
        Spacer(Modifier.weight(1f))
        Text(date.format(dateFormat),color=dim,fontSize=14.sp)
    }
    HorizontalDivider(color=edge)
}

private fun Modifier.drawTab(active: Boolean) = if (!active) this else this.drawBehind {
    drawRect(yellow, topLeft=androidx.compose.ui.geometry.Offset(0f,size.height/2+23.dp.toPx()),
        size=androidx.compose.ui.geometry.Size(size.width,2.dp.toPx()))
}

@Composable
fun Dial(day: Day, queue: String, now: ZonedDateTime, future: Boolean, modifier: Modifier = Modifier,group:String="Підчерга") {
    val off = !future && day.current(now).off
    val uncertain=!future && day.current(now).state !in listOf(State.ON,State.OFF)
    val paint = remember { Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif-medium",Typeface.NORMAL)
    } }
    BoxWithConstraints(modifier.aspectRatio(1f),contentAlignment=Alignment.Center) {
        val face = maxWidth.value
        Canvas(Modifier.fillMaxSize().semantics { contentDescription = "Круговий графік на 24 години" }) {
            val canvas = drawContext.canvas.nativeCanvas
            canvas.save()
            canvas.scale(size.width/480f,size.height/480f)
            val ring = RectF(56f,56f,424f,424f)
            paint.style=Paint.Style.STROKE
            paint.strokeWidth=29f
            day.periods.forEach {
                paint.color = when(it.state) {
                    State.ON -> yellow.toArgb()
                    State.OFF -> 0xFF73747C.toInt()
                    State.SWITCH -> 0xFF80C8FF.toInt()
                    State.POSSIBLE -> 0xFFC797FF.toInt()
                    State.UNKNOWN -> 0xFF434349.toInt()
                }
                canvas.drawArc(ring,it.from/4f-90f,(it.to-it.from)/4f,false,paint)
            }
            paint.color=android.graphics.Color.BLACK
            repeat(144) { tick ->
                paint.strokeWidth = if(tick%6==0) 4.5f else 2.2f
                canvas.drawLine(240f,38f,240f,74f,paint)
                canvas.rotate(2.5f,240f,240f)
            }
            paint.style=Paint.Style.FILL
            paint.textSize=17f
            for(hour in 0..21 step 3) {
                val a=hour*PI/12
                paint.color=(if(hour%6==0) ink else dim).toArgb()
                canvas.drawText(hour.toString().padStart(2,'0'),240f+224f*sin(a).toFloat(),
                    240f-224f*cos(a).toFloat()-(paint.ascent()+paint.descent())/2,paint)
            }
            if(!future) {
                canvas.rotate(now.toLocalTime().toSecondOfDay()/240f,240f,240f)
                paint.strokeWidth=3f
                paint.color=android.graphics.Color.WHITE
                canvas.drawLine(240f,84f,240f,56f,paint)
                paint.color=android.graphics.Color.BLACK
                canvas.drawCircle(240f,56f,10f,paint)
                paint.color=android.graphics.Color.WHITE
                canvas.drawCircle(240f,56f,6f,paint)
            }
            canvas.restore()
        }
        Column(horizontalAlignment=Alignment.CenterHorizontally) {
            Glyph(if(future || uncertain || day.trust=="stale") R.drawable.ic_calendar else if(off) R.drawable.ic_unlit else R.drawable.ic_bulb,
                (face*.089f).toInt(),if(off) Color(0xFFCBCCD1) else yellow)
            val size=(face*.167f).coerceAtMost(84f)
            Text(if(future) queue else now.format(clock),fontSize=size.sp,letterSpacing=(-size*.065f).sp,
                fontWeight=medium,lineHeight=(size*1.12f).sp,maxLines=1)
            Text(if(future) group else "$group $queue", color=dim,fontSize=16.sp,
                modifier=Modifier.padding(top=4.dp))
        }
    }
}

@Composable
private fun ChangeRow(next: Change?, verifiedTomorrow: Boolean) {
    val small = LocalWindowInfo.current.containerSize.width < with(LocalDensity.current) { 371.dp.roundToPx() }
    Row(Modifier.fillMaxWidth().padding(top=10.dp,bottom=20.dp).heightIn(min=50.dp),
        horizontalArrangement=Arrangement.SpaceBetween, verticalAlignment=Alignment.CenterVertically) {
        if (next == null) {
            Text(if(verifiedTomorrow) "До кінця завтрашнього дня без змін" else "До кінця дня без змін",color=dim)
        } else {
            Column(Modifier.weight(1f)) {
                Text(if(next.period.state==State.ON)"Увімкнення" else next.period.state.label,
                    fontWeight=medium,fontSize=if(small) 17.sp else 19.sp)
                val start = next.period.start
                Text((if(next.tomorrow) "Завтра" else "Сьогодні") +
                    (if(start.startsWith("11:")) " об " else " о ") + start,color=dim,fontSize=14.sp)
            }
            Text(buildAnnotatedString {
                append("через")
                duration(next.minutes).split(" ").forEach { part ->
                    append(" ")
                    if(part.toIntOrNull()!=null) withStyle(SpanStyle(
                        color=yellow,fontSize=if(small) 22.sp else 27.sp,fontWeight=medium)) { append(part) }
                    else append(part)
                }
            }, color=Color(0xFFC7C7CA),fontSize=if(small) 13.sp else 15.sp)
        }
    }
}

@Composable
fun Intervals(day: Day, tomorrow: Day?, now: ZonedDateTime, future: Boolean) {
    val current = if(future || day.trust=="stale") null else day.current(now)
    if(current != null) ChangeRow(change(current,day,tomorrow,now),tomorrow != null)
    day.periods.forEachIndexed { i, period ->
        val active=period==current
        if(i>0 || !future) HorizontalDivider(color=edge)
        Row(Modifier.fillMaxWidth().heightIn(min=54.dp).semantics(mergeDescendants=true) {
            stateDescription=period.state.label + if(active) ", зараз" else ""
        },verticalAlignment=Alignment.CenterVertically) {
            val color=when(period.state) {
                State.ON->yellow
                State.OFF->dim
                State.SWITCH->Color(0xFF80C8FF)
                State.POSSIBLE->Color(0xFFC797FF)
                State.UNKNOWN->dim
            }
            Glyph(when(period.state) {
                State.ON->R.drawable.ic_lit
                State.OFF->R.drawable.ic_unlit
                else->R.drawable.ic_calendar
            },18,color)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f).padding(vertical=7.dp)) {
                Text(period.start+" – "+period.end,fontSize=17.sp,fontWeight=medium)
                Text(period.state.label,fontSize=13.sp,color=color,lineHeight=18.sp)
            }
            if(active) Box(Modifier.padding(end=8.dp).size(6.dp).background(if(period.off) ink else yellow,CircleShape))
            Text(duration(period.to-period.from),color=if(active)ink else dim,fontSize=14.sp)
        }
    }
}
