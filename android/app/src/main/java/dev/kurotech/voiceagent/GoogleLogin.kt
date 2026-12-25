package dev.kurotech.voiceagent

import android.content.Context
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.google.android.gms.tasks.Tasks
import dev.kurotech.voiceagent.net.ApiClient
import java.util.concurrent.TimeUnit

/**
 * Login Google: HP hanya memperoleh kode otorisasi untuk server. Token Gmail dan Calendar
 * tidak pernah tersimpan di HP; penukaran dan penyimpanannya dilakukan server.
 */
object GoogleLogin {
    private val SCOPES = listOf(
        "openid",
        "email",
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/gmail.send",
        "https://www.googleapis.com/auth/calendar.events",
    )

    /** `forceConsent` meminta persetujuan ulang agar server mendapat refresh token baru. */
    fun request(clientId: String, forceConsent: Boolean): AuthorizationRequest =
        AuthorizationRequest.builder()
            .setRequestedScopes(SCOPES.map { Scope(it) })
            .requestOfflineAccess(clientId, forceConsent)
            .build()

    /**
     * Memperbarui token server tanpa tampilan (token Google berumur 1 jam).
     * Hanya dipanggil dari thread latar belakang. false bila pengguna harus masuk lagi.
     */
    fun refreshToken(context: Context, store: KeyValueStore): Boolean =
        try {
            val api = ApiClient(store.getString("server_url", BuildConfig.SERVER_URL))
            val clientId = api.googleClientId()
            if (clientId == null) {
                false
            } else {
                val result = Tasks.await(Identity.getAuthorizationClient(context).authorize(request(clientId, false)), 20, TimeUnit.SECONDS)
                val code = result.serverAuthCode
                if (result.hasResolution() || code == null) {
                    false
                } else {
                    val session = api.signInGoogle(code)
                    if (session.linked) store.putString("token", session.token)
                    session.linked
                }
            }
        } catch (e: Exception) {
            false
        }
}
