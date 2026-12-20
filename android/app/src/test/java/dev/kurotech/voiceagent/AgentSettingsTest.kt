package dev.kurotech.voiceagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

private class MapStore : KeyValueStore {
    private val m = HashMap<String, Any>()
    override fun getBoolean(key: String, default: Boolean) = (m[key] as? Boolean) ?: default
    override fun putBoolean(key: String, value: Boolean) { m[key] = value }
    override fun getString(key: String, default: String) = (m[key] as? String) ?: default
    override fun putString(key: String, value: String) { m[key] = value }
}

class AgentSettingsTest {
    @Test fun defaultsMatchTheSpec() {
        val s = AgentSettings(MapStore())
        assertTrue(s.voiceEnabled)
        assertTrue(s.replyDraftingEnabled)
        assertFalse(s.styleLearningEnabled)
        assertFalse(s.onboardingDone)
        assertEquals(0, s.allowlist.size())
    }

    @Test fun microphonePermissionOnlyWhenVoiceIsOn() {
        val s = AgentSettings(MapStore())
        assertTrue(s.needsMicrophonePermission())
        s.voiceEnabled = false
        assertFalse(s.needsMicrophonePermission())
    }

    @Test fun togglesAndAllowlistPersistInTheStore() {
        val store = MapStore()
        val a = AgentSettings(store)
        a.voiceEnabled = false
        a.replyDraftingEnabled = false
        a.allowlist = AppAllowlist.empty().with("com.whatsapp")
        a.onboardingDone = true
        val b = AgentSettings(store) // pembacaan ulang dari penyimpanan yang sama
        assertFalse(b.voiceEnabled)
        assertFalse(b.replyDraftingEnabled)
        assertTrue(b.allowlist.isAllowed("com.whatsapp"))
        assertTrue(b.onboardingDone)
    }
}
