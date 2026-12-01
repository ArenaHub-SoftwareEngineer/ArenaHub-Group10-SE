package ph.edu.wmsu.arenahub.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.PowerManager
import io.livekit.android.LiveKit
import io.livekit.android.RoomOptions
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.room.Room
import io.livekit.android.room.participant.VideoTrackPublishDefaults
import io.livekit.android.room.track.LocalVideoTrack
import io.livekit.android.room.track.LocalVideoTrackOptions
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.VideoCaptureParameter
import io.livekit.android.room.track.VideoCodec
import io.livekit.android.room.track.VideoEncoding
import io.livekit.android.room.track.screencapture.ScreenCaptureParams
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import livekit.org.webrtc.RtpParameters
import livekit.org.webrtc.RtpSender
import org.json.JSONObject

/**
 * Live screen sharing to match staff through LiveKit (WebRTC). The phone uploads ONE stream; LiveKit forwards it
 * to every facilitator, so more watchers never cost the phone anything. The LiveKit SDK runs its own
 * media-projection foreground service (with our notification), which also keeps this process alive.
 */
object LiveShare {
    private const val SHARE_NOTIFICATION = 23
    private const val PAUSE_NOTIFICATION = 24
    private const val STARTED_NOTIFICATION = 25
    private const val LOST_NOTIFICATION = 26
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var room: Room? = null
    private var events: Job? = null
    @Volatile var running = false; private set
    /** When the live started (ms), who is sharing and in which match: shown on the live screen. */
    var startedAt = 0L; private set
    var who = ""; private set
    var match = ""; private set
    /** Null while the match runs; the referee's note (possibly empty) while it is paused. */
    var pausedNote: String? = null; private set
    /** The connection dropped and is being retried: staff may not see the screen right now. */
    var reconnecting = false; private set
    /** Called on the main thread when sharing starts, stops or is paused. */
    var onChange: (() -> Unit)? = null

    /** Must be called while PovActivity is on screen: Android only lets a visible app start screen capture. */
    suspend fun start(context: Context, url: String, token: String, permission: Intent, player: String = "", matchLabel: String = "") {
        val app = context.applicationContext
        stop(app)
        val next = LiveKit.create(app, RoomOptions(
            // Dynacast: layers no facilitator is watching are not encoded, which saves the phone's battery and data.
            dynacast = true,
            screenShareTrackCaptureDefaults = LocalVideoTrackOptions(isScreencast = true, captureParams = VideoCaptureParameter(1280, 720, 60)),
            screenShareTrackPublishDefaults = VideoTrackPublishDefaults(
                // 720p at 60 fps: fast game motion stays smooth for staff and for replays.
                videoEncoding = VideoEncoding(4_000_000, 60),
                // One encode only: a second (360p) copy would take encoder time from the game.
                simulcast = false,
                // Every Android phone has a hardware H.264 encoder, so sharing does not take CPU from the game.
                videoCodec = VideoCodec.H264.codecName,
                degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_FRAMERATE,
            ),
        ))
        room = next
        events = scope.launch {
            next.events.collect { event ->
                when (event) {
                    is RoomEvent.RoomMetadataChanged -> showPause(app, event.newMetadata)
                    is RoomEvent.Reconnecting -> setReconnecting(next, true)
                    is RoomEvent.Reconnected -> setReconnecting(next, false)
                    is RoomEvent.Disconnected -> if (room === next) dropped(app)
                    else -> {}
                }
            }
        }
        try {
            next.connect(url, token)
            showPause(app, next.metadata)
            val params = ScreenCaptureParams(permission, SHARE_NOTIFICATION, sharingNotification(app)) { scope.launch { if (room === next) dropped(app) } }
            check(next.localParticipant.setScreenShareEnabled(true, params)) { "Screen sharing did not start." }
            check(videoSent(next)) { if (room === next) "Your video could not reach your match staff. Try another Wi-Fi or mobile data." else "Screen sharing stopped." }
            running = true
            startedAt = System.currentTimeMillis()
            who = player; match = matchLabel
            lost = false
            cancelLost(app)
            keepAwake(app)
            watchHeat(app)
            announce(app)
            onChange?.invoke()
        } catch (error: Exception) {
            stop(app)
            throw error
        }
    }

    /** Capturing is not being live: wait until frames really leave the phone, so the player is never told "recording" while staff see nothing. */
    private suspend fun videoSent(next: Room): Boolean {
        repeat(25) {
            if (room !== next) return false
            val track = next.localParticipant.getTrackPublication(Track.Source.SCREEN_SHARE)?.track as? LocalVideoTrack
            val sent = track?.getRTCStats()?.statsMap?.values?.any { it.type == "outbound-rtp" && ((it.members["bytesSent"] as? Number)?.toLong() ?: 0L) > 0L } == true
            if (sent) return true
            delay(1000)
        }
        return false
    }

    private fun setReconnecting(from: Room, value: Boolean) {
        if (room !== from || reconnecting == value) return
        reconnecting = value
        onChange?.invoke()
    }

    /** Sharing ended by itself (screen locked, connection closed) and the player has not ended it: offer a one-tap resume. */
    @Volatile var lost = false; private set
    private var wake: PowerManager.WakeLock? = null
    private var unlock: BroadcastReceiver? = null
    private var heat: PowerManager.OnThermalStatusChangedListener? = null

    /** The screen never times out while live. Dimming is allowed; the power button still works. */
    @Suppress("DEPRECATION")
    private fun keepAwake(app: Context) {
        wake = app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.SCREEN_DIM_WAKE_LOCK, "arenahub:live").apply { acquire(4 * 60 * 60_000L) }
    }

    /** A hot phone slows the game down, so the share gives way first: 30 fps when warm, 540p and 30 fps when hot. */
    private fun watchHeat(app: Context) {
        val power = app.getSystemService(PowerManager::class.java)
        val listener = PowerManager.OnThermalStatusChangedListener { status -> scope.launch { applyHeat(status) } }
        power.addThermalStatusListener(app.mainExecutor, listener)
        heat = listener
    }

    private fun applyHeat(status: Int) {
        val track = room?.localParticipant?.getTrackPublication(Track.Source.SCREEN_SHARE)?.track as? LocalVideoTrack ?: return
        // The SDK keeps its sender internal. If a later SDK renames it, sharing goes on without heat control.
        val sender = try { track.javaClass.getMethod("getSender\$livekit_android_sdk_release").invoke(track) as? RtpSender } catch (_: ReflectiveOperationException) { null } ?: return
        val params = sender.parameters
        val encoding = params.encodings.firstOrNull() ?: return
        val hot = status >= PowerManager.THERMAL_STATUS_SEVERE
        val warm = status >= PowerManager.THERMAL_STATUS_MODERATE
        encoding.maxFramerate = if (warm) 30 else 60
        encoding.maxBitrateBps = if (hot) 1_500_000 else if (warm) 2_500_000 else 4_000_000
        encoding.scaleResolutionDownBy = if (hot) 4.0 / 3.0 else 1.0
        sender.parameters = params
    }

    private fun release(app: Context) {
        wake?.let { if (it.isHeld) it.release() }; wake = null
        heat?.let { app.getSystemService(PowerManager::class.java).removeThermalStatusListener(it) }; heat = null
    }

    /** Android ends sharing when the phone locks. Say so now, and again the moment the player unlocks. */
    private fun alertLost(app: Context) {
        lost = true
        notifyLost(app)
        if (unlock != null) return
        unlock = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) { if (lost) notifyLost(app) }
        }.also { app.registerReceiver(it, IntentFilter(Intent.ACTION_USER_PRESENT)) }
    }

    private fun notifyLost(app: Context) {
        val manager = app.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("live-lost", "Sharing stopped", NotificationManager.IMPORTANCE_HIGH))
        val resume = PendingIntent.getActivity(app, 24, Intent(app, PovActivity::class.java).setAction(PovActivity.ACTION_RESUME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        manager.cancel(LOST_NOTIFICATION)
        manager.notify(LOST_NOTIFICATION, Notification.Builder(app, "live-lost").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Your screen stopped sharing").setContentText("Tap to resume. Finish the fight first if you need to.")
            .setContentIntent(resume).setCategory(Notification.CATEGORY_ALARM).setOngoing(true).build())
    }

    private fun cancelLost(app: Context) {
        app.getSystemService(NotificationManager::class.java).cancel(LOST_NOTIFICATION)
        unlock?.let { app.unregisterReceiver(it) }; unlock = null
    }

    /** The player ended the live on purpose, so there is nothing to resume. */
    fun end(context: Context) {
        val app = context.applicationContext
        lost = false
        stop(app)
        cancelLost(app)
    }

    fun stop(context: Context) {
        val current = room ?: return
        room = null
        current.disconnect()
        current.release()
        cleanUp(context.applicationContext)
    }

    private fun dropped(app: Context) {
        if (running) alertLost(app)
        stop(app)
    }

    private fun cleanUp(context: Context) {
        val was = running
        release(context)
        running = false
        startedAt = 0L
        pausedNote = null
        reconnecting = false
        room = null
        events?.cancel(); events = null
        context.getSystemService(NotificationManager::class.java).cancel(PAUSE_NOTIFICATION)
        context.getSystemService(NotificationManager::class.java).cancel(STARTED_NOTIFICATION)
        if (was) onChange?.invoke()
    }

    private fun channels(context: Context): NotificationManager {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("screen-wall", "Live game sharing", NotificationManager.IMPORTANCE_LOW))
        // High importance shows the pause as a heads-up banner over the game.
        manager.createNotificationChannel(NotificationChannel("match-paused", "Referee pauses", NotificationManager.IMPORTANCE_HIGH))
        return manager
    }

    private fun sharingNotification(context: Context): Notification {
        channels(context)
        // Tapping the notification opens the live screen; only "End live" stops sharing.
        val open = PendingIntent.getActivity(context, 21, Intent(context, PovActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getActivity(context, 22, Intent(context, PovActivity::class.java).setAction(PovActivity.ACTION_STOP).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(context, "screen-wall").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Recording your screen (live)").setContentText("Match staff can see this phone. Sound and camera are off. Tap for controls.")
            .setWhen(System.currentTimeMillis()).setShowWhen(true).setUsesChronometer(true)
            .setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(null, "End live", stop).build()).build()
    }

    /** A banner over whatever is on screen at the moment sharing really starts. It removes itself. */
    private fun announce(context: Context) {
        val manager = channels(context)
        manager.createNotificationChannel(NotificationChannel("live-started", "Live started", NotificationManager.IMPORTANCE_HIGH))
        manager.notify(STARTED_NOTIFICATION, Notification.Builder(context, "live-started").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("Your screen is now being recorded")
            .setContentText("You are live to match staff. Go back to your game.")
            .setTimeoutAfter(6000).setAutoCancel(true).build())
    }

    private fun showPause(context: Context, metadata: String?) {
        val manager = channels(context)
        val state = try { JSONObject(metadata ?: "{}") } catch (_: Exception) { JSONObject() }
        if (!state.optBoolean("paused")) { manager.cancel(PAUSE_NOTIFICATION); if (pausedNote != null) { pausedNote = null; onChange?.invoke() }; return }
        val note = state.optString("note").take(200)
        pausedNote = note
        onChange?.invoke()
        manager.notify(PAUSE_NOTIFICATION, Notification.Builder(context, "match-paused").setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("The referee paused this match")
            .setContentText(if (note.isNotBlank()) note else "Stop playing and pause the game now.")
            .setStyle(Notification.BigTextStyle().bigText((if (note.isNotBlank()) "$note\n" else "") + "Stop playing and pause the game now. Keep sharing until the referee resumes."))
            .setCategory(Notification.CATEGORY_ALARM).setOngoing(true).build())
    }
}
