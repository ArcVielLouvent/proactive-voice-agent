package dev.kurotech.voiceagent.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.View

/** Cincin kapasitas (FR-BAL-04): seberapa penuh waktu hari ini. Warna mengikuti status dari server. */
class CapacityRing(context: Context, private val fraction: Float, private val color: Int, private val center: String) : View(context) {
    private val stroke = context.dp(12).toFloat()
    private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = context.font(Weight.EXTRABOLD)
        textSize = context.dp(22).toFloat()
        this.color = Palette.SURFACE
    }

    init { contentDescription = "Kapasitas hari ini: $center terisi" }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val side = context.dp(112)
        setMeasuredDimension(side, side)
    }

    override fun onDraw(canvas: Canvas) {
        val box = RectF(stroke / 2, stroke / 2, width - stroke / 2, height - stroke / 2)
        arc.color = 0x33FFFFFF
        canvas.drawArc(box, 0f, 360f, false, arc)
        arc.color = color
        canvas.drawArc(box, -90f, 360f * fraction.coerceIn(0f, 1f), false, arc)
        canvas.drawText(center, width / 2f, height / 2f - (label.ascent() + label.descent()) / 2, label)
    }
}
