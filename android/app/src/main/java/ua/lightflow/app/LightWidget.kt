package ua.lightflow.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.os.Build
import android.util.Log
import android.widget.RemoteViews
import androidx.work.*
import java.io.IOException
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

val Context.prefs get() = getSharedPreferences("lightflow", Context.MODE_PRIVATE)
val Context.selected get() = prefs.getString("queue","").orEmpty()
val Context.sourcePreference get() = prefs.getString("preferred","").orEmpty()
private val Context.networkId get()=prefs.getString("operator","cherkasy").orEmpty()
val Context.widgetSelection get()=listOf(networkId,selected,sourcePreference).joinToString("|")

// Match the 320 x 132 transparent Scriptable lock screen artwork.
fun widgetFace(schedule: Schedule?, now: ZonedDateTime, selected:Boolean=false): Pair<Bitmap, String> {
    val today = schedule?.takeIf { it.date == now.toLocalDate() }?.today?.takeIf { it.fresh(now.toInstant()) }
    val tomorrow = schedule?.tomorrow?.takeIf { it.fresh(now.toInstant()) }
    val current = today?.current(now)
    val next = if (current != null) change(current, today, tomorrow, now) else null
    val status=when(current?.state) {
        null -> when {
            schedule==null -> if(selected)"Очікуємо графік" else "Виберіть підчергу"
            (schedule.days.firstOrNull()?.choices?.size?:0)>1 -> "Виберіть джерело"
            schedule.days.firstOrNull()?.reason=="suspended" -> "Графік призупинено"
            else -> "Немає графіка"
        }
        State.ON -> "Світло за графіком"
        State.OFF -> "Планове відключення"
        else -> current.state.label
    }
    val label = when {
        next == null -> if (current != null && tomorrow != null) "Змін не заплановано" else "Далі невідомо"
        next.tomorrow -> "Завтра · "+next.period.state.label
        next.period.state!=State.ON && !next.period.off -> next.period.state.label
        next.period.off -> "Відключення"
        else -> "Буде світло"
    }
    val bitmap = Bitmap.createBitmap(960,396,Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.scale(3f,3f)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        setShadowLayer(4f,0f,1f,0xDA000000.toInt())
        style = Paint.Style.STROKE
        strokeWidth = 0.06f
    }
    canvas.save()
    canvas.translate(44f,64f)
    canvas.scale(38f,38f)
    canvas.drawPath(Path().apply {
        moveTo(-.32f,.24f)
        cubicTo(-.82f,-.23f,-.45f,-.79f,0f,-.79f)
        cubicTo(.45f,-.79f,.82f,-.23f,.32f,.24f)
        cubicTo(.25f,.31f,.20f,.40f,.20f,.50f)
        lineTo(-.20f,.50f)
        cubicTo(-.20f,.40f,-.25f,.31f,-.32f,.24f)
        close()
    },paint)
    canvas.drawLine(-.22f,.64f,.22f,.64f,paint)
    canvas.drawLine(-.17f,.77f,.17f,.77f,paint)
    paint.style = Paint.Style.FILL
    canvas.drawPath(Path().apply {
        moveTo(.08f,-.48f); lineTo(-.21f,.06f); lineTo(-.03f,.06f)
        lineTo(-.11f,.34f); lineTo(.23f,-.17f); lineTo(.04f,-.17f); close()
    },paint)
    canvas.restore()
    paint.strokeWidth = 4f
    if (current?.off == true) canvas.drawLine(15f,35f,73f,93f,paint)

    fun line(text: String, baseline: Float, size: Float, bold: Boolean) {
        paint.typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.create("sans-serif-medium",Typeface.NORMAL)
        paint.textSize = size
        paint.textSize *= minOf(1f,228f/paint.measureText(text))
        canvas.drawText(text,87f,baseline,paint)
    }
    val title=if(today!=null && today.trust!="official") "Копія · $status" else status
    line(title,39f,30f,true)
    line(label,76f,if (label.length > 18) 19f else 23f,false)
    if (next != null) line(next.period.range,113f,29f,true)
    return bitmap to listOfNotNull(title,label,next?.period?.range).joinToString(", ")
}

private const val PERIODIC = "lightflow-refresh"
private const val IMMEDIATE = "lightflow-now"
private const val BOUNDARY = "ua.lightflow.app.BOUNDARY"
private fun Context.widgetIds() = AppWidgetManager.getInstance(this)
    .getAppWidgetIds(ComponentName(this,LightWidget::class.java))

private fun Context.alarmIntent() = PendingIntent.getBroadcast(this,1,
    Intent(this,LightWidget::class.java).setAction(BOUNDARY),PendingIntent.FLAG_IMMUTABLE)

fun widgetViews(context: Context, schedule: Schedule?, now: ZonedDateTime): RemoteViews {
    val (image,description) = widgetFace(schedule,now,context.selected.isNotEmpty())
    return RemoteViews(context.packageName,R.layout.rectangular).apply {
        setImageViewBitmap(R.id.face,image)
        setContentDescription(R.id.face,description)
        setOnClickPendingIntent(R.id.face,PendingIntent.getActivity(context,0,
            Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
}

// The launcher owns the image. Remember only how long it can still be shown.
internal data class WidgetDisplay(val queue: String, val shownAt: Long, val expiresAt: Long) {
    fun canKeep(selected: String, now: Long, result: Schedule?): Boolean =
        selected == queue && now in shownAt until expiresAt &&
            (result == null || result.todayError is IOException)
}

internal fun Schedule.widgetDisplay(now: ZonedDateTime): WidgetDisplay? {
    if (date != now.toLocalDate()) return null
    val day = today?.takeIf { it.fresh(now.toInstant()) } ?: return null
    val current = day.current(now)
    val end = date.atStartOfDay().plusMinutes(current.to.toLong()).atZone(kyiv).toInstant()
    var until = minOf(end, day.expiresAt)
    if (tomorrow != null && tomorrow.fresh(now.toInstant()) && change(current, day, null, now) == null) {
        until = minOf(until, tomorrow.expiresAt)
    }
    return WidgetDisplay(identity, now.toInstant().toEpochMilli(), until.toEpochMilli())
}

private val Context.displayPrefs get() = getSharedPreferences("widget_display", Context.MODE_PRIVATE)

@Synchronized
fun Context.updateWidget(schedule: Schedule?) {
    val ids = widgetIds()
    val queue = widgetSelection
    if (ids.isEmpty() || schedule != null && schedule.identity != queue) return
    val now = ZonedDateTime.now(kyiv)
    val prefs = displayPrefs
    val previous = WidgetDisplay(prefs.getString("selection", "").orEmpty(),
        prefs.getLong("shownAt", 0), prefs.getLong("until", 0))
    val alarms = getSystemService(AlarmManager::class.java)
    if (previous.canKeep(queue, now.toInstant().toEpochMilli(), schedule)) {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, previous.expiresAt, alarmIntent())
        return
    }
    val display = schedule?.widgetDisplay(now)
    AppWidgetManager.getInstance(this).updateAppWidget(ids, widgetViews(this, schedule, now))
    if (display == null) {
        prefs.edit().clear().apply()
        alarms.cancel(alarmIntent())
    } else {
        prefs.edit().putString("selection", queue).putLong("shownAt", display.shownAt)
            .putLong("until", display.expiresAt).apply()
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, display.expiresAt, alarmIntent())
    }
}

private val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

class RefreshWorker(context: Context, params: WorkerParameters): CoroutineWorker(context,params) {
    override suspend fun doWork(): Result {
        val queue = applicationContext.selected
        val operator=applicationContext.networkId
        if (queue.isEmpty() || operator.isEmpty() || applicationContext.prefs.getString("town",null)==null ||
            applicationContext.widgetIds().isEmpty()) return Result.success()
        val connection = if (Build.VERSION.SDK_INT >= 28) network else null
        val schedule = download(operator,queue,ZonedDateTime.now(kyiv).toLocalDate(),applicationContext.sourcePreference,connection)
        applicationContext.updateWidget(schedule)
        val outcome = schedule.today?.checked ?: schedule.todayError?.javaClass?.simpleName ?: "unconfirmed"
        Log.i("LightFlowWidget", "Refresh: $outcome, jobNetwork=${connection != null}, attempt=$runAttemptCount")
        return if (schedule.todayError is IOException && runAttemptCount < 2) Result.retry() else Result.success()
    }
}

class LightWidget: AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        if (ids.isEmpty()) return
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE,
            PeriodicWorkRequestBuilder<RefreshWorker>(15, TimeUnit.MINUTES)
                .setConstraints(connected).setInitialDelay(15, TimeUnit.MINUTES).build())
        refresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_BOOT_COMPLETED ->
                onUpdate(context, AppWidgetManager.getInstance(context), context.widgetIds())
            BOUNDARY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> refresh(context)
        }
    }

    private fun refresh(context: Context) {
        if (context.widgetIds().isEmpty()) return
        context.updateWidget(null)
        WorkManager.getInstance(context).enqueueUniqueWork(IMMEDIATE, ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<RefreshWorker>().setConstraints(connected).build())
    }

    override fun onDisabled(context: Context) {
        val work = WorkManager.getInstance(context)
        work.cancelUniqueWork(PERIODIC)
        work.cancelUniqueWork(IMMEDIATE)
        context.getSystemService(AlarmManager::class.java).cancel(context.alarmIntent())
        context.displayPrefs.edit().clear().apply()
    }
}
