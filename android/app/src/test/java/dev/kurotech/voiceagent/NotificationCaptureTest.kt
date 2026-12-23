package dev.kurotech.voiceagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationCaptureTest {
    private val day = 86_400_000L

    @Test fun masksTitleAndTextBeforeAnythingLeaves() {
        val item = NotificationCapture.prepare("com.whatsapp", "081234567890", "kirim ke budi@contoh.example ya", day)!!
        assertFalse(item.maskedText.contains("081234567890"))
        assertFalse(item.maskedText.contains("budi@contoh.example"))
    }

    @Test fun referenceIsStableWithinADayOnly() {
        fun ref(at: Long) = NotificationCapture.prepare("a", "Rina", "besok ya", at)!!.externalRef
        assertEquals(ref(day), ref(day + 1000))
        assertNotEquals(ref(day), ref(day * 2))
    }

    @Test fun emptyTextIsIgnored() {
        assertNull(NotificationCapture.prepare("a", "Rina", "   ", 0))
    }

    @Test fun recentRefsSendOnceAndForgetOldest() {
        val r = RecentRefs(2)
        assertTrue(r.firstTime("1"))
        assertFalse(r.firstTime("1"))
        r.firstTime("2"); r.firstTime("3")
        assertTrue(r.firstTime("1"))
    }
}
