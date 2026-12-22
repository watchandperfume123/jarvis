package com.jarvis.mobile

import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

/**
 * Clean native setup screen for configuring real screen-off "Jarvis" wake-word detection.
 */
class WakeSetupActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val bg = Color.parseColor("#040D1A")
        val cardBg = Color.parseColor("#081B30")
        val cyan = Color.parseColor("#00E5FF")
        val textMain = Color.parseColor("#EAF8FF")
        val textDim = Color.parseColor("#8BB4CC")

        val scroll = ScrollView(this).apply { setBackgroundColor(bg) }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 56, 48, 64)
        }
        scroll.addView(root)

        val title = TextView(this).apply {
            text = "SCREEN-OFF \"JARVIS\" SETUP"
            textSize = 20f
            setTextColor(cyan)
            setPadding(0, 0, 0, 12)
        }
        val subtitle = TextView(this).apply {
            text = "Phone ki screen band hone par bhi offline \"Jarvis\" wake-word sunne ke liye Picovoice Porcupine ka free AccessKey lagayein (console.picovoice.ai)."
            textSize = 14f
            setTextColor(textDim)
            setPadding(0, 0, 0, 32)
        }

        val keyLabel = TextView(this).apply {
            text = "Picovoice AccessKey"
            textSize = 14f
            setTextColor(textMain)
        }
        val keyInput = EditText(this).apply {
            hint = "Paste free Picovoice AccessKey..."
            setText(WakePrefs.getAccessKey(this@WakeSetupActivity))
            setTextColor(textMain)
            setHintTextColor(textDim)
            setBackgroundColor(cardBg)
            setPadding(28, 28, 28, 28)
            isSingleLine = true
        }

        val sensLabel = TextView(this).apply {
            val pct = (WakePrefs.getSensitivity(this@WakeSetupActivity) * 100).toInt()
            text = "Sensitivity: $pct%"
            textSize = 14f
            setTextColor(textMain)
            setPadding(0, 36, 0, 8)
        }
        val sensBar = SeekBar(this).apply {
            max = 85 // maps to 0.10 .. 0.95
            progress = ((WakePrefs.getSensitivity(this@WakeSetupActivity) - 0.10f) * 100).toInt().coerceIn(0, 85)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, progress: Int, fromUser: Boolean) {
                    sensLabel.text = "Sensitivity: ${progress + 10}%"
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        }

        val enableSwitch = Switch(this).apply {
            text = "Always-On Screen-Off Listening"
            textSize = 15f
            setTextColor(textMain)
            isChecked = WakePrefs.isWakeEnabled(this@WakeSetupActivity)
            setPadding(0, 36, 0, 24)
        }

        val statusView = TextView(this).apply {
            text = if (WakeWordService.isRunning) {
                "Status: RUNNING"
            } else if (WakeWordService.lastError.isNotEmpty()) {
                "Status: STOPPED (${WakeWordService.lastError})"
            } else {
                "Status: STOPPED"
            }
            textSize = 13f
            setTextColor(cyan)
            setPadding(0, 8, 0, 28)
        }

        val saveBtn = Button(this).apply {
            text = "SAVE & APPLY"
            setBackgroundColor(cyan)
            setTextColor(Color.parseColor("#02101A"))
            setOnClickListener {
                val key = keyInput.text.toString().trim()
                val sens = (sensBar.progress + 10) / 100f
                WakePrefs.setAccessKey(this@WakeSetupActivity, key)
                WakePrefs.setSensitivity(this@WakeSetupActivity, sens)
                if (enableSwitch.isChecked) {
                    if (key.isEmpty()) {
                        Toast.makeText(
                            this@WakeSetupActivity,
                            "Pehle Picovoice AccessKey enter karein",
                            Toast.LENGTH_LONG
                        ).show()
                        return@setOnClickListener
                    }
                    WakePrefs.setWakeEnabled(this@WakeSetupActivity, true)
                    WakeWordService.start(this@WakeSetupActivity)
                    statusView.text = "Status: STARTING (check notification)"
                    Toast.makeText(this@WakeSetupActivity, "Always-On Wake Word enabled!", Toast.LENGTH_SHORT).show()
                } else {
                    WakePrefs.setWakeEnabled(this@WakeSetupActivity, false)
                    WakeWordService.stop(this@WakeSetupActivity)
                    statusView.text = "Status: STOPPED"
                    Toast.makeText(this@WakeSetupActivity, "Always-On Wake Word stopped", Toast.LENGTH_SHORT).show()
                }
            }
        }

        val getKeyBtn = Button(this).apply {
            text = "GET FREE PICOVOICE KEY"
            setBackgroundColor(cardBg)
            setTextColor(cyan)
            setOnClickListener {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://console.picovoice.ai/")))
            }
        }

        val batteryBtn = Button(this).apply {
            text = "ALLOW UNRESTRICTED BATTERY"
            setBackgroundColor(cardBg)
            setTextColor(textMain)
            setOnClickListener {
                val pm = getSystemService(PowerManager::class.java)
                if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                    val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                        data = Uri.parse("package:$packageName")
                    }
                    startActivity(i)
                } else {
                    Toast.makeText(this@WakeSetupActivity, "Already unrestricted!", Toast.LENGTH_SHORT).show()
                }
            }
        }

        val spacer = { h: Int ->
            TextView(this).apply { height = h }
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(keyLabel)
        root.addView(spacer(12))
        root.addView(keyInput)
        root.addView(sensLabel)
        root.addView(sensBar)
        root.addView(enableSwitch)
        root.addView(statusView)
        root.addView(saveBtn)
        root.addView(spacer(24))
        root.addView(batteryBtn)
        root.addView(spacer(16))
        root.addView(getKeyBtn)

        setContentView(scroll)
    }
}
