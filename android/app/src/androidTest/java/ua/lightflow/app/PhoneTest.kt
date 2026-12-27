package ua.lightflow.app

import android.appwidget.AppWidgetManager
import android.graphics.Bitmap
import android.graphics.drawable.BitmapDrawable
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.time.ZonedDateTime

class PhoneTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    private fun waitForText(text:String) {
        ui.waitUntil(15000) { ui.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    }

    @Test fun addressAndDays() {
        waitForText("LightFlow")
        val prefs=ui.activity.prefs
        val original=prefs.all
        try {
            if(ui.onAllNodesWithText("Де ви живете?").fetchSemanticsNodes().isEmpty()) {
                val stored=ui.activity.prefs.getString("town",null)
                val file=org.json.JSONArray(ui.activity.assets.open("towns.json").bufferedReader().use { it.readText() })
                val found=(0 until file.length()).map { file.getJSONArray(it) }.first { it.getString(0)==stored }
                ui.onNodeWithText(found.getString(1)).performClick()
            }
            val town=ui.onNodeWithContentDescription("Місто чи село")
            ui.onNodeWithText("Усі області").performClick()
            ui.onNode(hasScrollToKeyAction()).performScrollToKey("UA71")
            ui.onNodeWithText("Черкаська область").performClick()
            town.performTextInput("Черкас")
            waitForText("Черкаси")
            ui.onNodeWithText("Черкаси").performClick()
            ui.onNodeWithText("Знайти підчергу").performClick()
            ui.onNodeWithContentDescription("Вулиця").performTextInput("Шевченка")
            waitForText("бул. Шевченка")
            ui.onNodeWithText("бул. Шевченка").performClick()
            ui.onNodeWithContentDescription("Будинок").performTextInput("112/2")
            ui.onNodeWithText("Графік · 4.1").performClick()
            ui.waitForIdle()
            assertEquals("4.1",ui.activity.selected)
            ui.activityRule.scenario.recreate()
            waitForText("LightFlow")
            ui.onNodeWithText("Черкаси").assertExists()
            assertEquals("4.1",ui.activity.selected)
            ui.onNodeWithText("Завтра").performClick().assertIsSelected()
            ui.onNodeWithText("Сьогодні").performClick().assertIsSelected()
            ui.onNodeWithText("Черкаси").performClick()
            town.performTextInput("Чернівц")
            waitForText("Чернівці")
            ui.onAllNodesWithText("Чернівці").onFirst().performClick()
            ui.onNodeWithContentDescription("Група").performClick()
            ui.onAllNodesWithText("12").onLast().performScrollTo().performClick()
            ui.waitForIdle()
            assertEquals("12",ui.activity.selected)
            assertEquals("chernivtsi",prefs.getString("operator",null))
        } finally {
            val edit=prefs.edit().clear()
            original.forEach { (key,value) ->
                when (value) {
                    is String -> edit.putString(key,value)
                    is Boolean -> edit.putBoolean(key,value)
                }
            }
            edit.commit()
        }
    }

    @Test fun singleWidgetUsesTransparentArtworkAndOpensApp() {
        val context = ui.activity
        val widgets = AppWidgetManager.getInstance(context).installedProviders.filter {
            it.provider.packageName == context.packageName
        }
        assertEquals(1,widgets.size)
        assertEquals(LightWidget::class.java.name,widgets.single().provider.className)
        val now = ZonedDateTime.of(2026,12,19,16,30,0,0,kyiv)
        val day = Day(listOf(Period("00:00","18:00",State.ON),Period("18:00","22:00",State.OFF),
            Period("22:00","24:00",State.ON)),now.toInstant(),"")
        val data=Schedule(now.toLocalDate(),"1.1",day,null)
        ui.runOnIdle {
            val widget = widgetViews(context,data,now).apply(context,FrameLayout(context)) as ImageView
            assertEquals("Світло за графіком, Відключення, 18:00–22:00",widget.contentDescription)
            val art = (widget.drawable as BitmapDrawable).bitmap
            assertEquals(0,art.getPixel(0,0))
            assertEquals(320*art.height,132*art.width)
            File(context.cacheDir,"widget-preview.png").outputStream().use {
                art.compress(Bitmap.CompressFormat.PNG,100,it)
            }
            val later=now.plusHours(2)
            val off = widgetFace(data.copy(today=day.copy(checked=later.toInstant())),later)
            assertEquals("Планове відключення, Буде світло, 22:00–24:00",off.second)
            assertEquals("Немає графіка, Далі невідомо",widgetFace(data,later).second)
            assertTrue(widget.performClick())
        }
    }
}
