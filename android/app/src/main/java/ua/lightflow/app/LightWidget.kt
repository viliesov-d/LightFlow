package ua.lightflow.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.widget.RemoteViews
import androidx.work.*
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

val Context.prefs get() = getSharedPreferences("lightflow", Context.MODE_PRIVATE)
val Context.selected get() = prefs.getString("queue", "1.1").orEmpty()

// Match the 320 x 132 transparent Scriptable lock screen artwork.
fun widgetFace(schedule: Schedule?, now: ZonedDateTime): Pair<Bitmap, String> {
    val today = schedule?.takeIf { it.date == now.toLocalDate() }?.today?.takeIf { it.fresh(now.toInstant()) }
    val tomorrow = schedule?.tomorrow?.takeIf { it.fresh(now.toInstant()) }
    val current = today?.current(now)
    val next = if (current != null) change(current, today, tomorrow, now) else null
    val status = when(current?.off) {
        null -> "Немає графіка"
        true -> "Немає світла"
        false -> "Є світло"
    }
    val label = when {
        next == null -> if (current != null && tomorrow != null) "Змін не заплановано" else "Далі невідомо"
        next.tomorrow -> if (next.period.off) "Завтра: відключення" else "Завтра: світло"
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
    line(status,39f,30f,true)
    line(label,76f,if (label.length > 18) 19f else 23f,false)
    if (next != null) line(next.period.range,113f,29f,true)
    return bitmap to listOfNotNull(status,label,next?.period?.range).joinToString(", ")
}

private const val PERIODIC = "lightflow-refresh"
private const val IMMEDIATE = "lightflow-now"
private const val BOUNDARY = "ua.lightflow.app.BOUNDARY"
private fun Context.widgetIds() = AppWidgetManager.getInstance(this)
    .getAppWidgetIds(ComponentName(this,LightWidget::class.java))

private fun Context.alarmIntent() = PendingIntent.getBroadcast(this,1,
    Intent(this,LightWidget::class.java).setAction(BOUNDARY),PendingIntent.FLAG_IMMUTABLE)

fun widgetViews(context: Context, schedule: Schedule?, now: ZonedDateTime): RemoteViews {
    val (image,description) = widgetFace(schedule,now)
    return RemoteViews(context.packageName,R.layout.rectangular).apply {
        setImageViewBitmap(R.id.face,image)
        setContentDescription(R.id.face,description)
        setOnClickPendingIntent(R.id.face,PendingIntent.getActivity(context,0,
            Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
}

fun Context.updateWidget(schedule: Schedule?) {
    val ids = widgetIds()
    if (ids.isEmpty() || schedule != null && schedule.queue != selected) return
    val now = ZonedDateTime.now(kyiv)
    AppWidgetManager.getInstance(this).updateAppWidget(ids,widgetViews(this,schedule,now))
    val today = schedule?.today ?: return
    val end = today.current(now).to
    val at = now.toLocalDate().atStartOfDay().plusMinutes(end.toLong()).atZone(kyiv)
    if (at.isAfter(now)) getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(
        AlarmManager.RTC_WAKEUP, at.toInstant().toEpochMilli(), alarmIntent())
}

class RefreshWorker(context: Context, params: WorkerParameters): CoroutineWorker(context,params) {
    override suspend fun doWork(): Result {
        val queue = applicationContext.selected
        if (queue !in queues || applicationContext.widgetIds().isEmpty()) return Result.success()
        val schedule = download(queue,ZonedDateTime.now(kyiv).toLocalDate())
        applicationContext.updateWidget(schedule)
        return if (schedule.today == null && runAttemptCount < 2) Result.retry() else Result.success()
    }
}

class LightWidget: AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        context.updateWidget(null)
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<RefreshWorker>(15,TimeUnit.MINUTES)
                .setInitialDelay(15,TimeUnit.MINUTES).build())
        refresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context,intent)
        if (intent.action in listOf(BOUNDARY,Intent.ACTION_TIME_CHANGED,Intent.ACTION_TIMEZONE_CHANGED)) refresh(context)
    }

    private fun refresh(context: Context) {
        if (context.widgetIds().isNotEmpty()) WorkManager.getInstance(context).enqueueUniqueWork(
            IMMEDIATE,ExistingWorkPolicy.REPLACE,OneTimeWorkRequestBuilder<RefreshWorker>().build())
    }

    override fun onDisabled(context: Context) {
        val work = WorkManager.getInstance(context)
        work.cancelUniqueWork(PERIODIC)
        work.cancelUniqueWork(IMMEDIATE)
        context.getSystemService(AlarmManager::class.java).cancel(context.alarmIntent())
    }
}
