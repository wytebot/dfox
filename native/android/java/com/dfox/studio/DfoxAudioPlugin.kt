package com.dfox.studio

import android.Manifest
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Capacitor bridge for the native Oboe engine. All heavy lifting is in C++; these methods only marshal data. */
@CapacitorPlugin(
    name = "DfoxAudio",
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class DfoxAudioPlugin : Plugin() {
    private val n = DfoxNative()
    private var latencyOffsetMs = 0.0

    @PluginMethod
    fun start(call: PluginCall) {
        val r = n.nStart(call.getInt("sampleRate") ?: 48000)
        if (r == null) { call.reject("Native audio could not start"); return }
        call.resolve(JSObject().put("sampleRate", r[0]).put("framesPerBurst", r[1]).put("mmap", r[2] == 1))
    }

    @PluginMethod fun stop(call: PluginCall) { n.nShutdown(); call.resolve() }

    @PluginMethod
    fun loadClip(call: PluginCall) {
        val ok = n.nLoadClip(call.getInt("id")!!, call.getInt("channels")!!, call.getInt("sampleRate")!!, (call.getDouble("frames")!!).toLong())
        if (ok) call.resolve() else call.reject("Clip too large or invalid")
    }

    @PluginMethod
    fun clipChunk(call: PluginCall) {
        val bytes = Base64.decode(call.getString("data")!!, Base64.DEFAULT)
        n.nClipChunk(call.getInt("id")!!, bytes, (call.getDouble("offsetFrames")!!).toLong())
        call.resolve()
    }

    @PluginMethod fun dropClip(call: PluginCall) { n.nDropClip(call.getInt("id")!!); call.resolve() }

    @PluginMethod
    fun setMix(call: PluginCall) {
        val items: JSArray = call.getArray("items") ?: JSArray()
        val c = items.length()
        val ids = IntArray(c); val starts = DoubleArray(c); val gains = FloatArray(c); val pans = FloatArray(c)
        for (i in 0 until c) {
            val o = items.getJSONObject(i)
            ids[i] = o.getInt("id"); starts[i] = o.getDouble("startSec"); gains[i] = o.getDouble("gain").toFloat(); pans[i] = o.getDouble("pan").toFloat()
        }
        n.nSetMix(ids, starts, gains, pans, (call.getFloat("master") ?: 0.82f), call.getDouble("endSec") ?: 0.0)
        call.resolve()
    }

    @PluginMethod fun play(call: PluginCall) { n.nPlay(call.getDouble("fromSec") ?: 0.0); call.resolve() }
    @PluginMethod fun halt(call: PluginCall) { n.nHalt(); call.resolve() }
    @PluginMethod fun setLatencyOffset(call: PluginCall) { latencyOffsetMs = call.getDouble("ms") ?: 0.0; call.resolve() }

    @PluginMethod
    fun recordStart(call: PluginCall) {
        val r = n.nRecordStart(latencyOffsetMs)
        if (r == null) { call.reject("Could not open the microphone"); return }
        call.resolve(JSObject().put("takeStartSec", r[0]).put("roundTripMs", r[1]).put("outputMs", r[2]).put("inputMs", r[3]))
    }

    @PluginMethod
    fun recordStop(call: PluginCall) {
        val frames = n.nRecordStop()
        call.resolve(JSObject().put("frames", frames.toDouble()))
    }

    @PluginMethod
    fun readTake(call: PluginCall) {
        val f = n.nReadTake((call.getDouble("offsetFrames")!!).toLong(), call.getInt("frames")!!) ?: FloatArray(0)
        val bb = ByteBuffer.allocate(f.size * 4).order(ByteOrder.LITTLE_ENDIAN)
        bb.asFloatBuffer().put(f)
        call.resolve(JSObject().put("data", Base64.encodeToString(bb.array(), Base64.NO_WRAP)))
    }

    @PluginMethod fun freeTake(call: PluginCall) { n.nFreeTake(); call.resolve() }

    @PluginMethod
    fun poll(call: PluginCall) {
        val s = n.nPoll()
        val from = call.getInt("peaksFrom") ?: 0
        val peaks = JSArray()
        if (s[5] != 0.0 || s[6] > from) n.nReadPeaks(from)?.forEach { peaks.put(it.toDouble()) }
        call.resolve(
            JSObject().put("playing", s[0] == 1.0).put("posSec", s[1]).put("ended", s[2] == 1.0)
                .put("inPeak", s[3]).put("outPeak", s[4]).put("recording", s[5] != 0.0)
                .put("peakCount", s[6].toInt()).put("restartNeeded", s[7] == 1.0).put("dropped", s[8]).put("peaks", peaks)
        )
    }

    override fun handleOnDestroy() { n.nShutdown() }
}
