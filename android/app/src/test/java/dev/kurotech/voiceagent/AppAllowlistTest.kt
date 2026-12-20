package dev.kurotech.voiceagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AppAllowlistTest {
    @Test fun defaultIsEmptyAndAllowsNothing() {
        val a = AppAllowlist.empty()
        assertEquals(0, a.size())
        assertFalse(a.isAllowed("com.whatsapp"))
        assertFalse(AppAllowlist.parse(null).isAllowed("com.whatsapp"))
    }

    @Test fun addAndRemove() {
        val a = AppAllowlist.empty().with("com.whatsapp").with("com.google.android.gm")
        assertTrue(a.isAllowed("com.whatsapp"))
        assertFalse(a.isAllowed("org.telegram.messenger"))
        assertFalse(a.without("com.whatsapp").isAllowed("com.whatsapp"))
    }

    @Test fun serializeRoundTrip() {
        val a = AppAllowlist.empty().with("b.app").with("a.app")
        val back = AppAllowlist.parse(a.serialize())
        assertTrue(back.isAllowed("a.app") && back.isAllowed("b.app"))
        assertEquals(2, back.size())
    }

    @Test fun parseIgnoresBlankLines() {
        assertEquals(1, AppAllowlist.parse("\n  com.whatsapp \n\n").size())
    }
}
