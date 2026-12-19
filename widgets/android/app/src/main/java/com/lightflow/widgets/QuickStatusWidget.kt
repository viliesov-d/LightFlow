package com.lightflow.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import java.time.ZonedDateTime

internal object QuickStatusWidget {
    private fun widgetIds(context: Context, manager: AppWidgetManager): IntArray =
        manager.getAppWidgetIds(ComponentName(context, QuickStatusWidgetProvider::class.java))

    fun hasWidgets(context: Context): Boolean =
        widgetIds(context, AppWidgetManager.getInstance(context)).isNotEmpty()

    fun render(context: Context, today: Schedule?, tomorrow: Schedule?, now: ZonedDateTime) {
        val manager = AppWidgetManager.getInstance(context)
        val ids = widgetIds(context, manager)
        if (ids.isEmpty()) return
        val periods = today?.takeIf { it.date == now.toLocalDate() }?.periods.orEmpty()
        val minute = now.hour * 60 + now.minute
        val index = periods.indexOfFirst { period ->
            val start = minutes(period.start) ?: return@indexOfFirst false
            val end = minutes(period.end) ?: return@indexOfFirst false
            minute in start until end
        }
        val current = periods.getOrNull(index)
        val immediate = current?.let { state -> periods.drop(index + 1).firstOrNull { it.off != state.off } }
        val nextDay = if (immediate == null && current != null && tomorrow != null &&
            tomorrow.queue == today?.queue && tomorrow.date == now.toLocalDate().plusDays(1)
        ) {
            tomorrow.periods.firstOrNull { it.off != current.off }
        } else null
        val next = immediate ?: nextDay

        val status = when (current?.off) {
            true -> "Відключення"
            false -> "Світло є"
            null -> "Немає графіка"
        }
        val label = when {
            next == null -> "Далі невідомо"
            nextDay != null && next.off -> "Завтра: відключення"
            nextDay != null -> "Завтра: буде світло"
            next.off -> "Далі: відключення"
            else -> "Далі: буде світло"
        }
        val range = next?.let { "${it.start}–${it.end}" }.orEmpty()
        update(context, manager, ids, status, label, range, current != null)
    }

    fun initial(context: Context, manager: AppWidgetManager, ids: IntArray) =
        update(context, manager, ids, "Оновлюємо…", "Далі невідомо", "", false)

    private fun update(
        context: Context,
        manager: AppWidgetManager,
        ids: IntArray,
        status: String,
        next: String,
        range: String,
        isScheduled: Boolean
    ) {
        if (ids.isEmpty()) return
        // Звичайний PendingIntent: Android сам вирішує, коли потрібне розблокування.
        val open = PendingIntent.getActivity(
            context, 9002,
            Intent(context, OpenSiteActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val views = RemoteViews(context.packageName, R.layout.widget_quick_status).apply {
            setTextViewText(R.id.quick_status_today, if (isScheduled) "Графік: $status" else status)
            setContentDescription(R.id.quick_status_today, if (isScheduled) "За графіком: $status" else status)
            setTextViewText(R.id.quick_status_next, next)
            setTextViewText(R.id.quick_status_range, range)
            setViewVisibility(R.id.quick_status_range, if (range.isEmpty()) android.view.View.GONE else android.view.View.VISIBLE)
            setOnClickPendingIntent(android.R.id.background, open)
        }
        manager.updateAppWidget(ids, views)
    }
}

class QuickStatusWidgetProvider : AppWidgetProvider() {
    override fun onEnabled(context: Context) = RefreshWorker.schedule(context)

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        QuickStatusWidget.initial(context, manager, ids)
        RefreshWorker.schedule(context)
    }

    override fun onDisabled(context: Context) = RefreshWorker.stopIfNoWidgets(context)
}
