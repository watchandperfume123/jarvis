package com.jarvis.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Automatically restarts Always-On wake-word detection after phone reboot
 * when the user enabled it and provided a Picovoice AccessKey.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == Intent.ACTION_BOOT_COMPLETED) {
            if (WakePrefs.isWakeEnabled(context) && WakePrefs.getAccessKey(context).isNotEmpty()) {
                WakeWordService.start(context)
            }
        }
    }
}
