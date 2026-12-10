package com.dfox.studio

/** Thin JNI wrapper around libdfoxaudio.so (see cpp/dfox_engine.cpp). */
class DfoxNative {
    companion object { init { System.loadLibrary("dfoxaudio") } }
    external fun nStart(sampleRate: Int): IntArray?
    external fun nShutdown()
    external fun nLoadClip(id: Int, channels: Int, rate: Int, frames: Long): Boolean
    /** Loads a DF32 stem file (see dfox_engine.cpp). Returns [channels, sampleRate, frames] or null. */
    external fun nLoadClipFile(id: Int, path: String): LongArray?
    external fun nClipChunk(id: Int, bytes: ByteArray, offsetFrames: Long)
    external fun nDropClip(id: Int)
    external fun nSetMix(ids: IntArray, starts: DoubleArray, gains: FloatArray, pans: FloatArray, master: Float, endSec: Double)
    external fun nPlay(fromSec: Double)
    external fun nHalt()
    external fun nRecordStart(userOffsetMs: Double): DoubleArray?
    external fun nRecordStop(): Long
    external fun nReadTake(offsetFrames: Long, frames: Int): FloatArray?
    external fun nFreeTake()
    external fun nReadPeaks(from: Int): FloatArray?
    external fun nPoll(): DoubleArray
}
