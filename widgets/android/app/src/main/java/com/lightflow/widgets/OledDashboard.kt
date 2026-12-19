package com.lightflow.widgets

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.time.Duration
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/** Нативна версія OLED-екрана LightFlow; дані та завантаження лишаються у Activity. */
internal class OledDashboard(
    private val context: Context,
    onQueue: () -> Unit,
    onRefresh: () -> Unit,
    onAddress: () -> Unit,
    onSite: () -> Unit,
    onPrivacy: () -> Unit,
) {
    private val density = context.resources.displayMetrics.density
    private val black = Color.BLACK
    private val ink = Color.rgb(246, 246, 244)
    private val dim = Color.rgb(161, 161, 166)
    private val edge = Color.rgb(41, 41, 43)
    private val yellow = Color.rgb(255, 218, 82)
    private val surface = Color.rgb(18, 18, 19)
    private val clockFormat = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)
    private val dateFormat = DateTimeFormatter.ofPattern("d MMMM", Locale.forLanguageTag("uk-UA"))
    private val page = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(18), dp(8), dp(18), dp(20))
    }
    private val scroll = ScrollView(context).apply {
        setBackgroundColor(black)
        clipToPadding = true
        isFillViewport = true
        addView(page, FrameLayout.LayoutParams(-1, -2))
        setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 35) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            }
            insets
        }
    }
    val view: View get() = scroll

    private val queueButton = button("", yellow, onQueue)
    private val todayButton = button("Сьогодні") { selectDay(false) }
    private val tomorrowButton = button("Завтра") { selectDay(true) }
    private val day = label("", 13f, dim)
    private val ring = ScheduleRing(context)
    private val dialCenter = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
    }
    private val dialTime = label("", 42f, ink, medium = true).apply {
        gravity = Gravity.CENTER
        letterSpacing = -.045f
        fontFeatureSettings = "tnum"
    }
    private val dialStatus = label("", 14f, dim).apply {
        gravity = Gravity.CENTER
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    private val empty = label("", 20f, ink, medium = true).apply {
        minHeight = dp(206)
        gravity = Gravity.CENTER
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    private val dialBox = object : FrameLayout(context) {
        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val size = min(MeasureSpec.getSize(widthMeasureSpec), dp(386))
            val exact = MeasureSpec.makeMeasureSpec(size, MeasureSpec.EXACTLY)
            dialCenter.layoutParams.width = (size * .63f).toInt()
            super.onMeasure(exact, exact)
        }
    }.apply {
        addView(ring, FrameLayout.LayoutParams(-1, -1))
        addView(dialCenter, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
    }
    private val countdown = label("", 17f, yellow, medium = true)
    private val agenda = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    private val updated = label("", 13f, dim).apply {
        setPadding(0, dp(8), 0, dp(2))
    }
    private val refreshButton = button("Оновити графік", yellow, onRefresh)
    private var selectedTomorrow = false
    private var queue = ""
    private var now: ZonedDateTime? = null
    private var today: Schedule? = null
    private var tomorrow: Schedule? = null
    private var loadedDate: java.time.LocalDate? = null
    private var loading = true
    private var shownPeriods: List<Period>? = null
    private var shownCurrent: Period? = null
    private val tick = object : Runnable {
        override fun run() {
            val previous = now ?: return
            now = ZonedDateTime.now(previous.zone)
            update()
            view.postDelayed(this, 15_000)
        }
    }

    init {
        val header = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val mark = label("ϟ", 28f, yellow, medium = true).apply {
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            setPadding(0, 0, dp(7), 0)
        }
        val title = label("LightFlow", 24f, ink, medium = true).apply {
            if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
        }
        header.addView(mark, LinearLayout.LayoutParams(-2, -2))
        header.addView(title, LinearLayout.LayoutParams(0, -2, 1f))
        header.addView(queueButton, LinearLayout.LayoutParams(-2, -2))
        page.addView(header, LinearLayout.LayoutParams(-1, -2))
        page.addView(label("Черкаська область", 13f, dim).apply {
            setPadding(0, 0, 0, dp(8))
        })
        val days = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        days.addView(todayButton, LinearLayout.LayoutParams(0, -2, 1f))
        days.addView(tomorrowButton, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(8) })
        page.addView(days, LinearLayout.LayoutParams(-1, -2))
        day.setPadding(0, dp(10), 0, 0)
        page.addView(day)
        page.addView(dialBox, LinearLayout.LayoutParams(-1, -2).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            topMargin = dp(8)
            bottomMargin = dp(4)
        })
        dialCenter.addView(dialTime, LinearLayout.LayoutParams(-1, -2))
        dialCenter.addView(dialStatus, LinearLayout.LayoutParams(-1, -2))
        page.addView(empty, LinearLayout.LayoutParams(-1, -2))
        page.addView(countdown, LinearLayout.LayoutParams(-1, -2).apply {
            bottomMargin = dp(10)
        })
        page.addView(agenda, LinearLayout.LayoutParams(-1, -2))
        page.addView(line(), LinearLayout.LayoutParams(-1, dp(1)).apply { topMargin = dp(8) })
        page.addView(updated)
        page.addView(refreshButton)
        page.addView(button("Знайти підчергу за адресою", action = onAddress))
        page.addView(button("Графік на сайті LightFlow", action = onSite))
        page.addView(button("Політика конфіденційності", action = onPrivacy))
        page.addView(label("Джерело: Черкасиобленерго. LightFlow не є офіційним застосунком. Графік не підтверджує фактичну наявність світла.", 13f, dim).apply {
            setPadding(0, dp(10), 0, 0)
        })
        view.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
            override fun onViewAttachedToWindow(v: View) {
                v.requestApplyInsets()
                v.postDelayed(tick, 15_000)
            }
            override fun onViewDetachedFromWindow(v: View) {
                v.removeCallbacks(tick)
            }
        })
    }

    fun render(queue: String, now: ZonedDateTime, today: Schedule?, tomorrow: Schedule?, loading: Boolean) {
        this.queue = queue
        this.now = now
        this.today = today
        this.tomorrow = tomorrow
        this.loadedDate = now.toLocalDate()
        this.loading = loading
        update()
    }

    private fun selectDay(value: Boolean) {
        selectedTomorrow = value
        update()
    }

    private fun update() {
        val time = now ?: return
        val todayDate = time.toLocalDate()
        val isNewDay = loadedDate != todayDate
        val data = if (isNewDay) null else if (selectedTomorrow) tomorrow else today
        queueButton.text = "Підчерга $queue"
        todayButton.isSelected = !selectedTomorrow
        tomorrowButton.isSelected = selectedTomorrow
        todayButton.setTextColor(if (selectedTomorrow) dim else yellow)
        tomorrowButton.setTextColor(if (selectedTomorrow) yellow else dim)
        day.text = (if (selectedTomorrow) todayDate.plusDays(1) else todayDate).format(dateFormat)
        refreshButton.isEnabled = !loading
        dialBox.visibility = if (data == null) View.GONE else View.VISIBLE
        empty.visibility = if (data == null) View.VISIBLE else View.GONE
        empty.text = when {
            loading -> "Оновлюємо графік…"
            selectedTomorrow -> "Графік на завтра недоступний"
            else -> "Графік недоступний"
        }
        val minute = time.hour * 60 + time.minute
        val current = if (selectedTomorrow) null else data?.periods?.firstOrNull {
            minute >= (minutes(it.start) ?: 1440) && minute < (minutes(it.end) ?: 0)
        }
        dialTime.text = if (selectedTomorrow) queue else time.format(clockFormat)
        dialStatus.text = when (current?.off) {
            true -> "Планове відключення"
            false -> "Світло за графіком"
            null -> "Підчерга $queue"
        }
        dialStatus.setTextColor(if (current?.off == false) yellow else dim)
        ring.periods = data?.periods.orEmpty()
        ring.pointerMinute = if (selectedTomorrow) null else minute + time.second / 60f
        ring.invalidate()
        countdown.text = current?.let { changeNote(it, time) }.orEmpty()
        countdown.visibility = if (countdown.text.isEmpty()) View.GONE else View.VISIBLE
        if (shownPeriods != data?.periods || shownCurrent != current) {
            shownPeriods = data?.periods
            shownCurrent = current
            agenda.removeAllViews()
            data?.periods?.forEach { period -> addPeriod(period, period == current) }
        }
        updated.text = data?.let { "Перевірено о " + it.checkedAt.atZone(time.zone).format(clockFormat) }.orEmpty()
        updated.visibility = if (data == null) View.GONE else View.VISIBLE
    }

    private fun changeNote(period: Period, now: ZonedDateTime): String {
        val overnight = period.end == "24:00"
        val upcoming = if (overnight) tomorrow?.periods?.firstOrNull { it.off != period.off }?.start else period.end
        val minute = upcoming?.let(::minutes) ?: return if (tomorrow == null) "До кінця дня без змін" else "До кінця завтра без змін"
        val date = now.toLocalDate().plusDays(if (overnight) 1L else 0L)
        val target = date.atTime(minute / 60, minute % 60).atZone(now.zone)
        val left = (Duration.between(now, target).seconds.coerceAtLeast(0) + 59) / 60
        val verb = if (period.off) "Увімкнення" else "Відключення"
        return "$verb ${if (overnight) "завтра " else ""}о $upcoming · через ${length(left.toInt())}"
    }

    private fun addPeriod(period: Period, current: Boolean) {
        agenda.addView(line(), LinearLayout.LayoutParams(-1, dp(1)))
        val row = LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = dp(52)
            if (current) setBackgroundColor(surface)
            setPadding(dp(4), dp(7), dp(4), dp(7))
        }
        val statusDescription = if (period.off) "Відключення" else "Електропостачання"
        val length = length((minutes(period.end) ?: 0) - (minutes(period.start) ?: 0))
        row.addView(label(if (period.off) "○" else "ϟ", 21f, if (period.off) dim else yellow),
            LinearLayout.LayoutParams(dp(26), -2))
        row.addView(label("${period.start} – ${period.end}", 16f, ink, medium = current).apply {
            fontFeatureSettings = "tnum"
        }, LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(label(length, 14f, if (current) ink else dim).apply {
            gravity = Gravity.END
        }, LinearLayout.LayoutParams(-2, -2))
        for (i in 0 until row.childCount) row.getChildAt(i).importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        row.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        row.contentDescription = "${if (current) "Зараз, " else ""}$statusDescription, ${period.start} – ${period.end}, $length"
        agenda.addView(row)
    }

    private fun length(minutes: Int): String = when {
        minutes < 60 -> "$minutes хв"
        minutes % 60 == 0 -> "${minutes / 60} год"
        else -> "${minutes / 60} год ${minutes % 60} хв"
    }
    private fun dp(value: Int) = (value * density + .5f).toInt()
    private fun label(value: String, size: Float, color: Int, medium: Boolean = false) = TextView(context).apply {
        text = value
        textSize = size
        setTextColor(color)
        if (medium) typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
    }
    private fun line() = View(context).apply { setBackgroundColor(edge) }
    private fun button(value: String, color: Int = ink, action: () -> Unit) = Button(context).apply {
        text = value
        textSize = 14f
        setAllCaps(false)
        minHeight = dp(48)
        setTextColor(ColorStateList(
            arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()),
            intArrayOf(dim, color)
        ))
        setPadding(dp(9), dp(8), dp(9), dp(8))
        background = RippleDrawable(ColorStateList.valueOf(0x32FFDA52), null,
            GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(9).toFloat() })
        setOnClickListener { action() }
    }

    /** Точні сектори до хвилини, поділки кожні 10 хв та маркер тільки для сьогодні. */
    private class ScheduleRing(context: Context) : View(context) {
        var periods: List<Period> = emptyList()
        var pointerMinute: Float? = null
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val bounds = RectF(56f, 56f, 424f, 424f)
        private val bolt = Path()
        init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val scale = min(width, height) / 480f
            if (scale <= 0f) return
            canvas.save()
            canvas.translate((width - 480f * scale) / 2f, (height - 480f * scale) / 2f)
            canvas.scale(scale, scale)
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = 29f
            paint.strokeCap = Paint.Cap.BUTT
            paint.color = 0xFF73747C.toInt()
            canvas.drawCircle(240f, 240f, 184f, paint)
            for (segment in periods) {
                val start = minutes(segment.start) ?: continue
                val end = minutes(segment.end) ?: continue
                paint.color = if (segment.off) 0xFF73747C.toInt() else 0xFFFFDA52.toInt()
                canvas.drawArc(bounds, -90f + start / 4f, (end - start) / 4f, false, paint)
            }
            paint.color = Color.BLACK
            for (minute in 0 until 1440 step 10) {
                paint.strokeWidth = if (minute % 60 == 0) 4.5f else 2.2f
                radialLine(canvas, minute.toFloat(), 166f, 202f)
            }
            paint.style = Paint.Style.FILL
            paint.textAlign = Paint.Align.CENTER
            paint.textSize = 17f
            paint.typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            for (hour in 0 until 24 step 3) {
                paint.color = if (hour % 6 == 0) 0xFFF6F6F4.toInt() else 0xFFA1A1A6.toInt()
                val a = secondsAngle(hour * 60f)
                canvas.drawText(hour.toString().padStart(2, '0'), 240f + 224f * cos(a),
                    240f + 224f * sin(a) - (paint.ascent() + paint.descent()) / 2f, paint)
            }
            pointerMinute?.let { minute ->
                paint.color = Color.WHITE
                paint.strokeWidth = 3f
                paint.strokeCap = Paint.Cap.ROUND
                radialLine(canvas, minute, 156f, 184f)
                val angle = secondsAngle(minute)
                val x = 240f + 184f * cos(angle)
                val y = 240f + 184f * sin(angle)
                paint.color = Color.BLACK
                canvas.drawCircle(x, y, 10f, paint)
                paint.color = Color.WHITE
                canvas.drawCircle(x, y, 8f, paint)
            }
            val lit = pointerMinute?.let { t -> periods.firstOrNull {
                t >= (minutes(it.start) ?: 1440) && t < (minutes(it.end) ?: 0)
            } }?.off == false
            bolt.reset()
            bolt.moveTo(244f, 129f); bolt.lineTo(227f, 150f); bolt.lineTo(239f, 150f)
            bolt.lineTo(236f, 164f); bolt.lineTo(254f, 143f); bolt.lineTo(242f, 143f); bolt.close()
            paint.color = if (lit || pointerMinute == null) 0xFFFFDA52.toInt() else 0xFFA1A1A6.toInt()
            canvas.drawPath(bolt, paint)
            canvas.restore()
        }

        private fun radialLine(canvas: Canvas, minute: Float, inner: Float, outer: Float) {
            val angle = secondsAngle(minute)
            val x = cos(angle)
            val y = sin(angle)
            canvas.drawLine(240f + x * inner, 240f + y * inner, 240f + x * outer, 240f + y * outer, paint)
        }
        private fun secondsAngle(minute: Float) = Math.toRadians((minute / 4f - 90f).toDouble()).toFloat()
    }
}
