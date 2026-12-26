package dev.kurotech.voiceagent.ui

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import dev.kurotech.voiceagent.R

/**
 * Bahasa visual Noters: biru tinta dan biru pena; kuning stabilo HANYA untuk yang menunggu
 * persetujuan pengguna, sehingga mata langsung tahu apa yang butuh tindakan.
 */
object Palette {
    const val INK = 0xFF14213D.toInt()
    const val PEN = 0xFF2F5BEA.toInt()
    const val PEN_SOFT = 0xFFE8EEFF.toInt()
    const val STABILO = 0xFFFFD23F.toInt()
    const val STABILO_SOFT = 0xFFFFF4C7.toInt()
    const val PAPER = 0xFFF5F7FB.toInt()
    const val SURFACE = 0xFFFFFFFF.toInt()
    const val TEXT = 0xFF1B2030.toInt()
    const val MUTED = 0xFF5D667A.toInt()
    const val LINE = 0xFFE2E7F0.toInt()
    const val GOOD = 0xFF3ECF8E.toInt()
    const val BAD = 0xFFFF6B6B.toInt()
    const val DANGER_TEXT = 0xFFB42318.toInt()
}

enum class Weight { REGULAR, SEMIBOLD, EXTRABOLD }
enum class Kind { PRIMARY, SECONDARY, DANGER }

fun Context.dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

fun Context.font(w: Weight): Typeface = resources.getFont(
    when (w) {
        Weight.REGULAR -> R.font.pjs_regular
        Weight.SEMIBOLD -> R.font.pjs_semibold
        Weight.EXTRABOLD -> R.font.pjs_extrabold
    },
)

fun Context.shape(color: Int, radius: Int, stroke: Int? = null): GradientDrawable = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radius).toFloat()
    if (stroke != null) setStroke(dp(1), stroke)
}

private fun Context.ripple(content: Drawable, onDark: Boolean) =
    RippleDrawable(ColorStateList.valueOf(if (onDark) 0x33FFFFFF else 0x1F14213D), content, null)

fun Context.text(t: CharSequence, sp: Float = 15f, weight: Weight = Weight.REGULAR, color: Int = Palette.TEXT): TextView =
    TextView(this).apply {
        text = t
        textSize = sp
        typeface = font(weight)
        setTextColor(color)
        setLineSpacing(0f, 1.15f)
    }

fun Context.button(label: String, kind: Kind = Kind.PRIMARY, onClick: () -> Unit): Button = Button(this).apply {
    text = label
    isAllCaps = false
    textSize = 14f
    typeface = font(Weight.SEMIBOLD)
    stateListAnimator = null
    minHeight = dp(48)
    minimumHeight = dp(48)
    minWidth = 0
    minimumWidth = 0
    setPadding(dp(18), dp(8), dp(18), dp(8))
    val (bg, fg, stroke) = when (kind) {
        Kind.PRIMARY -> Triple(Palette.PEN, Palette.SURFACE, null)
        Kind.SECONDARY -> Triple(Palette.SURFACE, Palette.INK, Palette.LINE)
        Kind.DANGER -> Triple(Palette.SURFACE, Palette.DANGER_TEXT, Palette.LINE)
    }
    setTextColor(fg)
    background = ripple(shape(bg, 14, stroke), kind == Kind.PRIMARY)
    setOnClickListener { onClick() }
}

fun Context.field(hint: String, value: String = ""): EditText = EditText(this).apply {
    this.hint = hint
    setText(value)
    textSize = 15f
    typeface = font(Weight.REGULAR)
    setTextColor(Palette.TEXT)
    setHintTextColor(Palette.MUTED)
    background = shape(Palette.SURFACE, 14, Palette.LINE)
    setPadding(dp(16), dp(12), dp(16), dp(12))
    setSingleLine()
}

fun Context.column(padding: Int = 0): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.VERTICAL
    setPadding(dp(padding), dp(padding), dp(padding), dp(padding))
}

fun Context.row(): LinearLayout = LinearLayout(this).apply {
    orientation = LinearLayout.HORIZONTAL
    gravity = Gravity.CENTER_VERTICAL
}

fun Context.card(color: Int = Palette.SURFACE, stroke: Int? = null): LinearLayout = column(16).apply {
    background = shape(color, 18, stroke)
}

/** Kartu yang dapat diketuk (mis. pilihan profil). */
fun Context.tappableCard(onClick: () -> Unit): LinearLayout = card(Palette.SURFACE, Palette.LINE).apply {
    background = ripple(shape(Palette.SURFACE, 18, Palette.LINE), false)
    isClickable = true
    isFocusable = true
    setOnClickListener { onClick() }
}

fun LinearLayout.add(view: View, top: Int = 0, width: Int = ViewGroup.LayoutParams.MATCH_PARENT, weight: Float = 0f): View {
    val lp = LinearLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, weight)
    lp.topMargin = context.dp(top)
    addView(view, lp)
    return view
}

/** Dua atau lebih tombol berdampingan dengan lebar seimbang. */
fun Context.actions(vararg buttons: Button): LinearLayout = row().apply {
    buttons.forEachIndexed { i, b ->
        val lp = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        if (i > 0) lp.marginStart = dp(8)
        addView(b, lp)
    }
}
