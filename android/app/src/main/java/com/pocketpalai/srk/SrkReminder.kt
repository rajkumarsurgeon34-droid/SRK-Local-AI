package com.pocketpal.srk

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.Calendar

/** SRK Local AI — daily study / revision reminder. */
object SrkReminderScheduler {
  private const val PREFS = "srk_reminder"
  const val CHANNEL = "srk_study"

  fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun pending(c: Context): PendingIntent =
    PendingIntent.getBroadcast(
      c, 4711, Intent(c, SrkReminderReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  fun schedule(c: Context) {
    val p = prefs(c)
    val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    am.cancel(pending(c))
    if (!p.getBoolean("enabled", false)) return
    val cal = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, p.getInt("hour", 7))
      set(Calendar.MINUTE, p.getInt("minute", 0))
      set(Calendar.SECOND, 0)
      if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
    }
    am.setInexactRepeating(AlarmManager.RTC_WAKEUP, cal.timeInMillis, AlarmManager.INTERVAL_DAY, pending(c))
  }
}

class SrkReminderReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
      SrkReminderScheduler.schedule(c)
      return
    }
    val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(
        NotificationChannel(SrkReminderScheduler.CHANNEL, "Study reminders", NotificationManager.IMPORTANCE_DEFAULT),
      )
    }
    val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
    val pi = PendingIntent.getActivity(c, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val text = SrkReminderScheduler.prefs(c).getString("text", null)
      ?: "Time to revise! Open Exam Coach and say \"Good morning\" for today's plan and quiz."
    val n = NotificationCompat.Builder(c, SrkReminderScheduler.CHANNEL)
      .setSmallIcon(c.applicationInfo.icon)
      .setContentTitle("SRK Local AI · Study time")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setContentIntent(pi)
      .setAutoCancel(true)
      .build()
    try { nm.notify(4711, n) } catch (_: SecurityException) {}
  }
}

class SrkReminderModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "SrkReminder"

  @ReactMethod
  fun set(enabled: Boolean, hour: Double, minute: Double, promise: Promise) {
    SrkReminderScheduler.prefs(ctx).edit()
      .putBoolean("enabled", enabled).putInt("hour", hour.toInt()).putInt("minute", minute.toInt()).apply()
    SrkReminderScheduler.schedule(ctx)
    promise.resolve(true)
  }

  @ReactMethod
  fun get(promise: Promise) {
    val p = SrkReminderScheduler.prefs(ctx)
    val m = Arguments.createMap()
    m.putBoolean("enabled", p.getBoolean("enabled", false))
    m.putInt("hour", p.getInt("hour", 7))
    m.putInt("minute", p.getInt("minute", 0))
    promise.resolve(m)
  }
}
