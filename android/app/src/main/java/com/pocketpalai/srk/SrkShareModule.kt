package com.pocketpal.srk

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.security.SecureRandom
import java.util.concurrent.atomic.AtomicBoolean

/**
 * SRK Local AI — share downloaded models phone-to-phone over Wi-Fi or a
 * mobile hotspot, with no internet. The sender serves the chosen model files
 * on the local network, protected by a 6-digit PIN; the receiver downloads
 * them straight into its models folder.
 */
class SrkShareModule(private val ctx: ReactApplicationContext) :
  ReactContextBaseJavaModule(ctx) {

  override fun getName() = "SrkShare"

  private var server: ServerSocket? = null
  private var files: List<Pair<String, File>> = emptyList()
  private var pin: String = ""
  private val cancelDownload = AtomicBoolean(false)

  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Double) {}

  private fun emit(event: String, data: com.facebook.react.bridge.WritableMap) {
    ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(event, data)
  }

  private fun localIp(): String? {
    val list = NetworkInterface.getNetworkInterfaces()?.toList() ?: return null
    // Prefer Wi-Fi / hotspot interfaces.
    val sorted = list.sortedBy {
      when {
        it.name.startsWith("wlan") -> 0
        it.name.startsWith("ap") || it.name.startsWith("swlan") -> 1
        else -> 2
      }
    }
    for (nif in sorted) {
      if (!nif.isUp || nif.isLoopback) continue
      for (addr in nif.inetAddresses.toList()) {
        if (addr is Inet4Address && !addr.isLoopbackAddress) {
          return addr.hostAddress
        }
      }
    }
    return null
  }

  @ReactMethod
  fun startServer(items: ReadableArray, promise: Promise) {
    try {
      stopInternal()
      val list = mutableListOf<Pair<String, File>>()
      for (i in 0 until items.size()) {
        val m = items.getMap(i) ?: continue
        val f = File(m.getString("path") ?: continue)
        if (f.exists()) list.add(Pair(m.getString("name") ?: f.name, f))
      }
      if (list.isEmpty()) throw IllegalStateException("No model files found")
      files = list
      pin = (100000 + SecureRandom().nextInt(900000)).toString()
      val ss = ServerSocket(8787)
      server = ss
      Thread {
        while (!ss.isClosed) {
          try {
            val sock = ss.accept()
            Thread { handle(sock) }.start()
          } catch (_: Throwable) {
          }
        }
      }.start()
      val res = Arguments.createMap()
      res.putString("ip", localIp() ?: "unknown")
      res.putInt("port", 8787)
      res.putString("pin", pin)
      promise.resolve(res)
    } catch (t: Throwable) {
      promise.reject("SRK_SHARE", t.message ?: "Could not start sharing", t)
    }
  }

  private fun handle(sock: Socket) {
    sock.use { s ->
      s.soTimeout = 30000
      val reader = BufferedReader(InputStreamReader(s.getInputStream()))
      val first = reader.readLine() ?: return
      while (true) {
        val l = reader.readLine() ?: break
        if (l.isEmpty()) break
      }
      val parts = first.split(" ")
      val path = if (parts.size > 1) parts[1] else "/"
      val out = s.getOutputStream()
      val q = path.substringAfter('?', "")
      val reqPin = q.split('&').firstOrNull { it.startsWith("pin=") }?.substringAfter("=")
      if (reqPin != pin) {
        out.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
        return
      }
      val route = path.substringBefore('?')
      if (route == "/list") {
        val arr = JSONArray()
        files.forEachIndexed { i, (name, f) ->
          arr.put(JSONObject().put("id", i).put("name", name).put("file", f.name).put("size", f.length()))
        }
        val body = arr.toString().toByteArray()
        out.write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray())
        out.write(body)
      } else if (route.startsWith("/file/")) {
        val idx = route.removePrefix("/file/").toIntOrNull()
        val f = idx?.let { files.getOrNull(it)?.second }
        if (f == null) {
          out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
          return
        }
        out.write("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: ${f.length()}\r\nConnection: close\r\n\r\n".toByteArray())
        f.inputStream().use { it.copyTo(out, 1 shl 20) }
      } else {
        out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
      }
      out.flush()
    }
  }

  private fun stopInternal() {
    try { server?.close() } catch (_: Throwable) {}
    server = null
  }

  @ReactMethod
  fun stopServer(promise: Promise) {
    stopInternal()
    promise.resolve(true)
  }

  private fun open(url: String): HttpURLConnection {
    val c = URL(url).openConnection() as HttpURLConnection
    c.connectTimeout = 8000
    c.readTimeout = 60000
    return c
  }

  @ReactMethod
  fun listRemote(host: String, pinCode: String, promise: Promise) {
    Thread {
      try {
        val c = open("http://$host:8787/list?pin=$pinCode")
        if (c.responseCode == 403) throw IllegalStateException("Wrong PIN")
        if (c.responseCode != 200) throw IllegalStateException("Sender not reachable (${c.responseCode})")
        promise.resolve(c.inputStream.bufferedReader().readText())
      } catch (t: Throwable) {
        promise.reject("SRK_SHARE", t.message ?: "Could not connect", t)
      }
    }.start()
  }

  @ReactMethod
  fun download(host: String, pinCode: String, id: Double, destPath: String, promise: Promise) {
    cancelDownload.set(false)
    Thread {
      val dest = File(destPath)
      val tmp = File("$destPath.part")
      try {
        dest.parentFile?.mkdirs()
        val c = open("http://$host:8787/file/${id.toInt()}?pin=$pinCode")
        if (c.responseCode != 200) throw IllegalStateException("Download failed (${c.responseCode})")
        val total = c.contentLengthLong
        var done = 0L
        var lastEmit = 0L
        c.inputStream.use { input ->
          tmp.outputStream().use { output ->
            val buf = ByteArray(1 shl 20)
            while (true) {
              if (cancelDownload.get()) throw InterruptedException("Cancelled")
              val n = input.read(buf)
              if (n < 0) break
              output.write(buf, 0, n)
              done += n
              val now = System.currentTimeMillis()
              if (now - lastEmit > 400) {
                lastEmit = now
                val m = Arguments.createMap()
                m.putDouble("received", done.toDouble())
                m.putDouble("total", total.toDouble())
                emit("SrkShareProgress", m)
              }
            }
          }
        }
        if (total > 0 && done != total) throw IllegalStateException("Transfer incomplete")
        if (dest.exists()) dest.delete()
        if (!tmp.renameTo(dest)) throw IllegalStateException("Could not save file")
        promise.resolve(dest.absolutePath)
      } catch (t: Throwable) {
        tmp.delete()
        promise.reject("SRK_SHARE", t.message ?: "Download failed", t)
      }
    }.start()
  }

  @ReactMethod
  fun cancel(promise: Promise) {
    cancelDownload.set(true)
    promise.resolve(true)
  }

  override fun invalidate() {
    stopInternal()
    super.invalidate()
  }
}
