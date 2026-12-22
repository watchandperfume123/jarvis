package com.jarvis.mobile

import android.content.Context

/**
 * Shared preferences helper for native wake-word configuration.
 * AccessKey is provided by the user directly on-device (never hardcoded in the repo).
 */
object WakePrefs {
    private const val PREFS = "jarvis_native_prefs"
    private const val KEY_ACCESS_KEY = "picovoice_access_key"
    private const val KEY_ENABLED = "wake_service_enabled"
    private const val KEY_SENSITIVITY = "wake_sensitivity"

    fun getAccessKey(ctx: Context): String {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_ACCESS_KEY, "")
            ?.trim()
            .orEmpty()
    }

    fun setAccessKey(ctx: Context, value: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_ACCESS_KEY, value.trim())
            .apply()
    }

    fun isWakeEnabled(ctx: Context): Boolean {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_ENABLED, false)
    }

    fun setWakeEnabled(ctx: Context, enabled: Boolean) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ENABLED, enabled)
            .apply()
    }

    fun getSensitivity(ctx: Context): Float {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getFloat(KEY_SENSITIVITY, 0.65f)
            .coerceIn(0.1f, 0.95f)
    }

    fun setSensitivity(ctx: Context, value: Float) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putFloat(KEY_SENSITIVITY, value.coerceIn(0.1f, 0.95f))
            .apply()
    }
}
