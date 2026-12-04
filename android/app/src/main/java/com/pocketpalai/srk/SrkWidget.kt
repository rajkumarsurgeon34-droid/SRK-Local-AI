package com.pocketpal.srk

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.widget.RemoteViews
import com.pocketpal.R

/** SRK Local AI home-screen widget: one tap to ask your offline AI. */
class SrkWidget : AppWidgetProvider() {
  override fun onUpdate(c: Context, mgr: AppWidgetManager, ids: IntArray) {
    val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
    val pi = PendingIntent.getActivity(c, 0, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    for (id in ids) {
      val v = RemoteViews(c.packageName, R.layout.srk_widget)
      v.setOnClickPendingIntent(R.id.srk_widget_root, pi)
      mgr.updateAppWidget(id, v)
    }
  }
}
