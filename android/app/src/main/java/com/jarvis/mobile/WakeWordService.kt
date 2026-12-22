package com.jarvis.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import ai.picovoice.porcupine.Porcupine
import ai.picovoice.porcupine.PorcupineException
import ai.picovoice.porcupine.PorcupineManager

/**
 * Foreground Service keeping offline "JARVIS" wake-word detection active
 * even when the phone screen is turned off or locked.
 *
 * Uses Picovoice Porcupine's built-in JARVIS keyword.
 */
class WakeWordService : Service() {

    companion object {
        private const val TAG = "JarvisWakeService"
        private const val CHANNEL_ID = "jarvis_wake_channel"
        private const val WAKE_CHANNEL_ID = "jarvis_wake_alert_channel"
        private const val NOTIF_ID = 1001
        private const val WAKE_NOTIF_ID = 1002

        const val ACTION_START = "com.jarvis.mobile.action.START_WAKE"
        const val ACTION_STOP = "com.jarvis.mobile.action.STOP_WAKE"
        const val ACTION_PAUSE = "com.jarvis.mobile.action.PAUSE_WAKE"
        const val ACTION_RESUME = "com.jarvis.mobile.action.RESUME_WAKE"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var lastError: String = ""
            private set

        fun start(ctx: Context) {
            val intent = Intent(ctx, WakeWordService::class.java).apply { action = ACTION_START }
            ContextCompat.startForegroundService(ctx, intent)
        }

        fun stop(ctx: Context) {
            val intent = Intent(ctx, WakeWordService::class.java).apply { action = ACTION_STOP }
            ctx.startService(intent)
        }

        fun pause(ctx: Context) {
            if (!isRunning) return
            val intent = Intent(ctx, WakeWordService::class.java).apply { action = ACTION_PAUSE }
            ctx.startService(intent)
        }

        fun resume(ctx: Context) {
            if (!WakePrefs.isWakeEnabled(ctx)) return
            val intent = Intent(ctx, WakeWordService::class.java).apply { action = ACTION_RESUME }
            ContextCompat.startForegroundService(ctx, intent)
        }
    }

    private var porcupineManager: PorcupineManager? = null
    private var partialWakeLock: PowerManager.WakeLock? = null
    private var isPausedForAssistant: Boolean = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                WakePrefs.setWakeEnabled(this, false)
                stopPorcupine()
                releasePartialWakeLock()
                isRunning = false
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }

            ACTION_PAUSE -> {
                isPausedForAssistant = true
                stopPorcupine()
                updateNotification("JARVIS active — listening to command...")
                return START_STICKY
            }

            ACTION_RESUME -> {
                isPausedForAssistant = false
                promoteToForeground("Listening for \"Jarvis\"...")
                startPorcupineIfPossible()
                return START_STICKY
            }

            else -> {
                promoteToForeground("Listening for \"Jarvis\"...")
                acquirePartialWakeLock()
                isPausedForAssistant = false
                val ok = startPorcupineIfPossible()
                if (!ok) {
                    updateNotification(
                        if (lastError.isNotEmpty()) lastError else "Add Picovoice AccessKey in Setup"
                    )
                }
                return START_STICKY
            }
        }
    }

    private fun promoteToForeground(statusText: String) {
        val notification = buildNotification(statusText)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }
        isRunning = true
    }

    private fun startPorcupineIfPossible(): Boolean {
        if (isPausedForAssistant) return true
        val accessKey = WakePrefs.getAccessKey(this)
        if (accessKey.isEmpty()) {
            lastError = "Picovoice AccessKey missing"
            return false
        }

        stopPorcupine()
        return try {
            val sensitivity = WakePrefs.getSensitivity(this)
            porcupineManager = PorcupineManager.Builder()
                .setAccessKey(accessKey)
                .setKeyword(Porcupine.BuiltInKeyword.JARVIS)
                .setSensitivity(sensitivity)
                .setErrorCallback { err ->
                    lastError = err.message ?: "Wake-word audio error"
                    Log.e(TAG, "Porcupine error: $lastError")
                    updateNotification("Wake error: $lastError")
                }
                .build(applicationContext) { keywordIndex ->
                    if (keywordIndex >= 0) {
                        onWakeWordDetected()
                    }
                }
            porcupineManager?.start()
            lastError = ""
            updateNotification("Screen-off ready — bolo \"Jarvis\"")
            true
        } catch (e: PorcupineException) {
            lastError = e.message ?: "Invalid AccessKey or mic busy"
            Log.e(TAG, "Failed to start Porcupine", e)
            false
        } catch (e: Exception) {
            lastError = e.message ?: "Unexpected error"
            Log.e(TAG, "Unexpected wake error", e)
            false
        }
    }

    private fun onWakeWordDetected() {
        Log.i(TAG, "Wake word JARVIS detected!")
        // Release microphone before launching MainActivity so WebView SpeechRecognition can use it
        isPausedForAssistant = true
        stopPorcupine()
        wakeScreenBriefly()

        val launch = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_AUTO_LISTEN, true)
        }
        // High-priority full-screen intent ensures Android 10-15 reliably wakes and opens JARVIS
        // even when the phone is locked or in the background.
        val fullScreenPending = PendingIntent.getActivity(
            this,
            2,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val alertNotif = NotificationCompat.Builder(this, WAKE_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("J.A.R.V.I.S. Activated")
            .setContentText("Tap or speak your command...")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setTimeoutAfter(8_000L)
            .setFullScreenIntent(fullScreenPending, true)
            .setContentIntent(fullScreenPending)
            .build()
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(WAKE_NOTIF_ID, alertNotif)

        try {
            startActivity(launch)
        } catch (e: Exception) {
            Log.w(TAG, "Direct startActivity blocked; full-screen intent posted", e)
        }
        updateNotification("JARVIS activated!")
    }

    private fun wakeScreenBriefly() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        @Suppress("DEPRECATION")
        val screenLock = pm.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or
                PowerManager.ACQUIRE_CAUSES_WAKEUP or
                PowerManager.ON_AFTER_RELEASE,
            "jarvis:ScreenWake"
        )
        screenLock.acquire(8_000L)
    }

    private fun acquirePartialWakeLock() {
        if (partialWakeLock?.isHeld == true) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        partialWakeLock = pm.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "jarvis:WakeWordCpuLock"
        ).apply {
            setReferenceCounted(false)
            acquire(24 * 60 * 60 * 1000L) // Safe bounded lock (renewed on restart)
        }
    }

    private fun releasePartialWakeLock() {
        try {
            if (partialWakeLock?.isHeld == true) partialWakeLock?.release()
        } catch (_: Exception) {
        }
        partialWakeLock = null
    }

    private fun stopPorcupine() {
        try {
            porcupineManager?.stop()
            porcupineManager?.delete()
        } catch (e: Exception) {
            Log.w(TAG, "Error stopping Porcupine", e)
        }
        porcupineManager = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "JARVIS Always-On Wake Word",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps offline 'Jarvis' wake word listening even when screen is off."
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)

            val wakeChannel = NotificationChannel(
                WAKE_CHANNEL_ID,
                "JARVIS Wake Activation",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Wakes the screen and opens JARVIS when the wake word is heard."
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            nm.createNotificationChannel(wakeChannel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(MainActivity.EXTRA_AUTO_LISTEN, true)
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, WakeWordService::class.java).apply { action = ACTION_STOP }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("J.A.R.V.I.S. Always-On")
            .setContentText(text)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(0, "Activate", openPending)
            .addAction(0, "Stop", stopPending)
            .build()
    }

    private fun updateNotification(text: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(text))
    }

    override fun onDestroy() {
        isRunning = false
        stopPorcupine()
        releasePartialWakeLock()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
