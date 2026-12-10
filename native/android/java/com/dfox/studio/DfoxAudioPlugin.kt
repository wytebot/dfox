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
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/** Capacitor bridge for the native Oboe engine. All heavy lifting is in C++; these methods only marshal data. */
@CapacitorPlugin(
    name = "DfoxAudio",
    permissions = [Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")]
)
class DfoxAudioPlugin : Plugin() {
    private val n = DfoxNative()
    private var latencyOffsetMs = 0.0

    // ---- Zero-Base64 stem upload: raw Float32 PCM over a loopback-only socket, streamed straight to a disk cache ----
    @Volatile private var uploadToken = ""
    private var server: ServerSocket? = null
    private var pool: ExecutorService? = null
    private val stemsDir: File by lazy { File(context.cacheDir, "stems").apply { mkdirs() } }

    @Synchronized
    private fun ensureUploadServer(): Int {
        server?.let { if (!it.isClosed) return it.localPort }
        val rnd = ByteArray(16); SecureRandom().nextBytes(rnd)
        uploadToken = rnd.joinToString("") { "%02x".format(it) }
        val ss = ServerSocket(0, 16, InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)))   // loopback only, random port
        server = ss
        val ex = Executors.newCachedThreadPool { r -> Thread(r, "dfox-stem").apply { isDaemon = true } }
        pool = ex
        stemsDir.listFiles { f -> f.name.endsWith(".tmp") }?.forEach { it.delete() }   // leftovers of an interrupted upload
        Thread({
            while (!ss.isClosed) {
                try { val sock = ss.accept(); ex.execute { handleUpload(sock) } } catch (e: Exception) { break }
            }
        }, "dfox-upload").apply { isDaemon = true; start() }
        return ss.localPort
    }

    @Synchronized
    private fun stopUploadServer() {
        try { server?.close() } catch (e: IOException) {}
        server = null
        pool?.shutdownNow(); pool = null
    }

    /** Reads HTTP headers one byte at a time so no body bytes are ever consumed by a text reader. */
    private fun readHead(inp: BufferedInputStream): String? {
        val buf = ByteArrayOutputStream()
        var tail = 0
        while (buf.size() < 8192) {
            val b = inp.read()
            if (b < 0) return null
            buf.write(b)
            tail = ((tail shl 8) or b) and 0x7fffffff
            if (buf.size() >= 4 && tail == 0x0d0a0d0a) return buf.toString(Charsets.ISO_8859_1.name())
        }
        return null
    }

    private fun reply(out: OutputStream, code: Int, text: String, body: String = "") =
        replyBytes(out, code, text, body.toByteArray(Charsets.UTF_8), "application/json")

    private fun replyBytes(out: OutputStream, code: Int, text: String, bytes: ByteArray, type: String) {
        val head = "HTTP/1.1 $code $text\r\n" +
            "Access-Control-Allow-Origin: *\r\n" +
            "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
            "Access-Control-Allow-Headers: X-Dfox-Token, Content-Type\r\n" +
            "Access-Control-Allow-Private-Network: true\r\n" +
            "Access-Control-Max-Age: 600\r\n" +
            "Content-Type: $type\r\n" +
            "Content-Length: ${bytes.size}\r\n" +
            "Connection: close\r\n\r\n"
        out.write(head.toByteArray(Charsets.ISO_8859_1)); out.write(bytes); out.flush()
    }

    /** GET /take?offset=&frames= : a slice of the finished recording as raw little-endian Float32 (no Base64, no JSON). */
    private fun serveTake(out: OutputStream, headers: Map<String, String>, target: String, q: Int) {
        if (!MessageDigest.isEqual((headers["x-dfox-token"] ?: "").toByteArray(Charsets.UTF_8), uploadToken.toByteArray(Charsets.UTF_8))) return reply(out, 403, "Forbidden")
        val query = HashMap<String, String>()
        if (q >= 0) for (kv in target.substring(q + 1).split("&")) { val e = kv.indexOf('='); if (e > 0) query[URLDecoder.decode(kv.substring(0, e), "UTF-8")] = URLDecoder.decode(kv.substring(e + 1), "UTF-8") }
        val offset = query["offset"]?.toLongOrNull(); val frames = query["frames"]?.toIntOrNull()
        if (offset == null || frames == null || offset < 0 || frames <= 0 || frames > MAX_TAKE_CHUNK) return reply(out, 400, "Bad Request")
        val f = n.nReadTake(offset, frames) ?: FloatArray(0)
        val bb = ByteBuffer.allocate(f.size * 4).order(ByteOrder.LITTLE_ENDIAN)
        bb.asFloatBuffer().put(f)
        replyBytes(out, 200, "OK", bb.array(), "application/octet-stream")
    }

    private fun handleUpload(sock: Socket) {
        sock.use { s ->
            s.soTimeout = 30_000
            val inp = BufferedInputStream(s.getInputStream(), 65536)
            val out = s.getOutputStream()
            var tmp: File? = null
            try {
                val head = readHead(inp) ?: return reply(out, 400, "Bad Request")
                val lines = head.split("\r\n")
                val req = lines[0].split(" ")
                if (req.size < 2) return reply(out, 400, "Bad Request")
                val headers = HashMap<String, String>()
                for (i in 1 until lines.size) { val c = lines[i].indexOf(':'); if (c > 0) headers[lines[i].substring(0, c).trim().lowercase()] = lines[i].substring(c + 1).trim() }
                if (req[0] == "OPTIONS") return reply(out, 204, "No Content")   // CORS / private-network preflight carries no token
                val target = req[1]; val q = target.indexOf('?')
                val path = if (q >= 0) target.substring(0, q) else target
                if (req[0] == "GET" && path == "/take") return serveTake(out, headers, target, q)
                if (req[0] != "POST" || path != "/stem") return reply(out, 404, "Not Found")
                if (!MessageDigest.isEqual((headers["x-dfox-token"] ?: "").toByteArray(Charsets.UTF_8), uploadToken.toByteArray(Charsets.UTF_8))) return reply(out, 403, "Forbidden")
                val query = HashMap<String, String>()
                if (q >= 0) for (kv in target.substring(q + 1).split("&")) { val e = kv.indexOf('='); if (e > 0) query[URLDecoder.decode(kv.substring(0, e), "UTF-8")] = URLDecoder.decode(kv.substring(e + 1), "UTF-8") }
                val id = query["id"]?.toIntOrNull(); val ch = query["ch"]?.toIntOrNull(); val sr = query["sr"]?.toIntOrNull()
                val frames = query["frames"]?.toLongOrNull(); val key = query["keyHash"]
                val len = headers["content-length"]?.toLongOrNull()
                if (id == null || ch == null || sr == null || frames == null || key == null || len == null ||
                    ch !in 1..2 || sr !in 8000..192000 || frames <= 0 || frames > 160_000_000L / ch ||
                    !KEY_RE.matches(key) || len != frames * ch * 4L) return reply(out, 400, "Bad Request")

                val dir = stemsDir; dir.mkdirs()
                val t = File(dir, "$key.$id.tmp"); tmp = t
                FileOutputStream(t).use { fo ->
                    fo.write(ByteBuffer.allocate(20).order(ByteOrder.LITTLE_ENDIAN).put("DF32".toByteArray(Charsets.US_ASCII)).putInt(ch).putInt(sr).putLong(frames).array())
                    val chunk = ByteArray(65536); var left = len
                    while (left > 0) {
                        val r = inp.read(chunk, 0, minOf(chunk.size.toLong(), left).toInt())
                        if (r < 0) { t.delete(); return reply(out, 400, "Truncated body") }
                        fo.write(chunk, 0, r); left -= r
                    }
                }
                val dest = File(dir, "$key.f32")
                if (!t.renameTo(dest)) { dest.delete(); if (!t.renameTo(dest)) { t.delete(); return reply(out, 500, "Server Error") } }   // same-directory rename = atomic
                tmp = null
                if (n.nLoadClipFile(id, dest.absolutePath) == null) { dest.delete(); return reply(out, 500, "Load failed") }
                dest.setLastModified(System.currentTimeMillis())
                trimCache(dest)
                reply(out, 200, "OK", "{\"ok\":true}")
            } catch (e: Exception) {
                tmp?.delete()
                try { reply(out, 500, "Server Error") } catch (e: Exception) {}
            }
        }
    }

    /** Keeps the stem cache under 250 MB by deleting the least recently used files (never the one just written). */
    private fun trimCache(keep: File) {
        val files = stemsDir.listFiles { f -> f.name.endsWith(".f32") } ?: return
        var total = files.sumOf { it.length() }
        if (total <= CACHE_CAP) return
        for (f in files.sortedBy { it.lastModified() }) {
            if (total <= CACHE_CAP) break
            if (f.absolutePath == keep.absolutePath) continue
            val sz = f.length(); if (f.delete()) total -= sz
        }
    }

    @PluginMethod
    fun start(call: PluginCall) {
        val r = n.nStart(call.getInt("sampleRate") ?: 44100)
        if (r == null) { call.reject("Native audio could not start"); return }
        val res = JSObject().put("sampleRate", r[0]).put("framesPerBurst", r[1]).put("mmap", r[2] == 1)
        try { val port = ensureUploadServer(); res.put("uploadPort", port).put("uploadToken", uploadToken) } catch (e: Exception) {}   // no port = JS uses the Base64 bridge
        call.resolve(res)
    }

    /** If a stem with this content hash is already on disk, load it into the native engine without any transfer. */
    @PluginMethod
    fun loadCachedStem(call: PluginCall) {
        val id = call.getInt("id"); val key = call.getString("keyHash")
        val miss = JSObject().put("hit", false)
        if (id == null || key == null || !KEY_RE.matches(key)) { call.resolve(miss); return }
        val f = File(stemsDir, "$key.f32")
        if (!f.isFile) { call.resolve(miss); return }
        val r = n.nLoadClipFile(id, f.absolutePath)
        if (r == null) { f.delete(); call.resolve(miss); return }   // corrupt or truncated: drop it, JS re-renders
        f.setLastModified(System.currentTimeMillis())
        call.resolve(JSObject().put("hit", true).put("channels", r[0].toInt()).put("sampleRate", r[1].toInt()).put("frames", r[2].toDouble()))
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
        n.nSetMix(ids, starts, gains, pans, (call.getFloat("master") ?: 1.4f), call.getDouble("endSec") ?: 0.0)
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
                .put("peakCount", s[6].toInt()).put("restartNeeded", s[7] == 1.0).put("dropped", s[8]).put("xruns", s[9]).put("bufferFrames", s[10]).put("peaks", peaks)
        )
    }

    override fun handleOnDestroy() { stopUploadServer(); n.nShutdown() }

    private companion object {
        val KEY_RE = Regex("^[a-f0-9]{16,64}$")
        const val CACHE_CAP = 250L * 1024 * 1024
        const val MAX_TAKE_CHUNK = 1_048_576   // frames per /take request (4 MB): bounds the memory one request can hold
    }
}
