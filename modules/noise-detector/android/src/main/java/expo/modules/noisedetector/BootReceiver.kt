package expo.modules.noisedetector

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * After the phone restarts, opens the app (and resumes listening if it was on).
 *
 * Android does not let a microphone service start from boot, so the app itself has to be
 * brought to the foreground. That needs "Display over other apps"; without it we post a
 * notification the user can tap instead.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (action != Intent.ACTION_BOOT_COMPLETED &&
      action != "android.intent.action.QUICKBOOT_POWERON" &&
      action != "com.htc.intent.action.QUICKBOOT_POWERON"
    ) return

    val store = NoiseStore(context)
    if (!store.openOnBoot) return
    val resume = store.wasListening
    val link = "$SCHEME://autostart?listen=${if (resume) 1 else 0}"

    if (Settings.canDrawOverlays(context)) {
      try {
        val launch = Intent(Intent.ACTION_VIEW, Uri.parse(link))
          .setPackage(context.packageName)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        context.startActivity(launch)
        return
      } catch (e: Exception) {
        Log.w("NoiseBoot", "Could not open app after boot", e)
      }
    }

    if (!NoiseListenerService.canNotify(context)) return
    NoiseListenerService.createChannels(context)
    val n = NotificationCompat.Builder(context, NoiseListenerService.CH_ALERT)
      .setSmallIcon(R.drawable.ic_stat_noise)
      .setContentTitle(store.bootTitle)
      .setContentText(store.bootBody)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(NoiseListenerService.launchPending(context, link))
      .build()
    try {
      NotificationManagerCompat.from(context).notify(NoiseListenerService.NOTIF_BOOT, n)
    } catch (_: SecurityException) {}
  }

  companion object {
    const val SCHEME = "noisealarm"
  }
}
