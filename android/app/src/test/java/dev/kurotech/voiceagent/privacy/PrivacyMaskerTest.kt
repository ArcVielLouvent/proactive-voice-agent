package dev.kurotech.voiceagent.privacy

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PrivacyMaskerTest {
    @Test fun masksEmailPhoneAndAccountAndRestores() {
        val t = "Hubungi budi@maju.co.id atau 0812-3456-7890 (rek 1234567890123)"
        val r = PrivacyMasker.mask(t)
        assertFalse(r.masked.contains("budi@maju.co.id"))
        assertFalse(r.masked.contains("0812"))
        assertTrue(r.masked.contains("[EMAIL_1]"))
        assertTrue(r.masked.contains("[TELEPON_1]"))
        assertTrue(r.masked.contains("[REKENING_1]"))
        assertEquals(t, PrivacyMasker.unmask(r.masked, r.map))
    }

    @Test fun masksPlus62WithSpaces() {
        assertTrue(PrivacyMasker.mask("WA saya +62 812 3456 7890 ya").masked.contains("[TELEPON_1]"))
    }

    @Test fun luhnCardVersusNik() {
        assertTrue(PrivacyMasker.mask("kartu 4539 1488 0343 6467").masked.contains("[KARTU_1]"))
        assertTrue(PrivacyMasker.mask("NIK 3273011203900001").masked.contains("[NIK_1]"))
    }

    @Test fun plainTextUnchanged() {
        val t = "Rapat besok jam 10 membahas anggaran 2027"
        assertEquals(t, PrivacyMasker.mask(t).masked)
    }
}
