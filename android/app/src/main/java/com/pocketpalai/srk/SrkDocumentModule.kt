package com.pocketpal.srk

import android.content.Intent
import android.net.Uri
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.os.Build
import android.provider.OpenableColumns
import com.googlecode.tesseract.android.TessBaseAPI
import com.facebook.react.bridge.Arguments
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import java.io.File
import java.io.InputStream
import java.util.zip.ZipInputStream

/**
 * SRK Local AI: extracts plain text from PDF, DOCX and text files fully offline
 * so the user can ask the on-device model questions about their documents.
 */
class SrkDocumentModule(private val ctx: ReactApplicationContext) :
  ReactContextBaseJavaModule(ctx) {

  override fun getName() = "SrkDocument"

  private fun open(uri: String): InputStream {
    val u = Uri.parse(uri)
    return if (u.scheme == null || u.scheme == "file") {
      File(u.path ?: uri).inputStream()
    } else {
      ctx.contentResolver.openInputStream(u)
        ?: throw IllegalStateException("Cannot open file")
    }
  }

  @ReactMethod
  fun extractText(uri: String, name: String, startPage: Double, endPage: Double, promise: Promise) {
    Thread {
      try {
        val lower = name.lowercase()
        val text = when {
          lower.endsWith(".pdf") -> {
            PDFBoxResourceLoader.init(ctx.applicationContext)
            open(uri).use { input ->
              PDDocument.load(input).use { doc ->
                val stripper = PDFTextStripper()
                val total = doc.numberOfPages
                val s = if (startPage >= 1) startPage.toInt() else 1
                val e = if (endPage >= 1) minOf(endPage.toInt(), total) else total
                stripper.startPage = s
                stripper.endPage = e
                "[[pages:$s-$e of $total]]\n" + stripper.getText(doc)
              }
            }
          }
          lower.endsWith(".docx") -> open(uri).use { readDocx(it) }
          else -> open(uri).use { it.readBytes().toString(Charsets.UTF_8) }
        }
        promise.resolve(text)
      } catch (t: Throwable) {
        promise.reject("SRK_DOC_ERROR", t.message ?: "Could not read document", t)
      }
    }.start()
  }

  /** Offline OCR (ML Kit, bundled): English + Hindi/Devanagari. */
  @ReactMethod
  fun recognizeImage(uri: String, promise: Promise) {
    Thread {
      try {
        val image = InputImage.fromFilePath(ctx, Uri.parse(uri))
        val latin = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        val latinText = try { Tasks.await(latin.process(image)).text } finally { latin.close() }
        var best = latinText
        val deva = TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
        try {
          val devaText = Tasks.await(deva.process(image)).text
          if (devaText.count { it in '\u0900'..'\u097F' } > 20) best = devaText
        } catch (_: Throwable) {
        } finally {
          deva.close()
        }
        promise.resolve(best)
      } catch (t: Throwable) {
        promise.reject("SRK_OCR_ERROR", t.message ?: "Could not read the photo", t)
      }
    }.start()
  }


  // ---------------- Tamil OCR (Tesseract, offline) ----------------
  private fun tessDataDir(): File {
    val base = File(ctx.filesDir, "tesseract")
    val dir = File(base, "tessdata")
    dir.mkdirs()
    for (lang in listOf("tam", "eng")) {
      val out = File(dir, "$lang.traineddata")
      if (!out.exists() || out.length() == 0L) {
        ctx.assets.open("tessdata/$lang.traineddata").use { input ->
          out.outputStream().use { input.copyTo(it) }
        }
      }
    }
    return base
  }

  private fun loadBitmap(uri: String): Bitmap {
    val u = Uri.parse(uri)
    val bmp = if (Build.VERSION.SDK_INT >= 28) {
      // ImageDecoder applies the camera's EXIF rotation automatically.
      ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, u)) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val max = maxOf(info.size.width, info.size.height)
        if (max > 3000) {
          val f = 3000f / max
          d.setTargetSize((info.size.width * f).toInt(), (info.size.height * f).toInt())
        }
      }
    } else {
      open(uri).use { BitmapFactory.decodeStream(it) }
        ?: throw IllegalStateException("Could not open the photo")
    }
    return if (bmp.config == Bitmap.Config.ARGB_8888) bmp else bmp.copy(Bitmap.Config.ARGB_8888, false)
  }

  /** Offline OCR for Tamil (with English words) using Tesseract. */
  @ReactMethod
  fun recognizeTamil(uri: String, promise: Promise) {
    Thread {
      val tess = TessBaseAPI()
      try {
        val dataPath = tessDataDir().absolutePath
        if (!tess.init(dataPath, "tam+eng")) throw IllegalStateException("Tamil OCR data missing")
        tess.pageSegMode = TessBaseAPI.PageSegMode.PSM_AUTO
        tess.setImage(loadBitmap(uri))
        promise.resolve(tess.getUTF8Text() ?: "")
      } catch (t: Throwable) {
        promise.reject("SRK_OCR_ERROR", t.message ?: "Could not read the photo", t)
      } finally {
        try { tess.recycle() } catch (_: Throwable) {}
      }
    }.start()
  }

  private fun displayName(uri: Uri): String {
    try {
      ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) return c.getString(0) ?: "shared"
      }
    } catch (_: Throwable) {}
    return uri.lastPathSegment ?: "shared"
  }

  /** Returns content shared to SRK Local AI from another app (once), or null. */
  @ReactMethod
  fun getSharedContent(promise: Promise) {
    val activity = ctx.currentActivity
    val intent = activity?.intent
    if (intent == null || intent.action != Intent.ACTION_SEND) {
      promise.resolve(null)
      return
    }
    val res = Arguments.createMap()
    res.putString("mimeType", intent.type ?: "")
    intent.getStringExtra(Intent.EXTRA_TEXT)?.let { res.putString("text", it) }
    intent.getStringExtra(Intent.EXTRA_SUBJECT)?.let { res.putString("subject", it) }
    @Suppress("DEPRECATION")
    val stream = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
    if (stream != null) {
      res.putString("uri", stream.toString())
      res.putString("name", displayName(stream))
    }
    // Consume it so it is not handled twice.
    activity.intent = Intent(Intent.ACTION_MAIN)
    promise.resolve(res)
  }

  private fun readDocx(input: InputStream): String {
    ZipInputStream(input).use { zip ->
      var entry = zip.nextEntry
      while (entry != null) {
        if (entry.name == "word/document.xml") {
          val xml = zip.readBytes().toString(Charsets.UTF_8)
          return xml
            .replace(Regex("</w:p>"), "\n")
            .replace(Regex("<w:tab/>"), "\t")
            .replace(Regex("<[^>]+>"), "")
            .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
            .replace("&quot;", "\"").replace("&apos;", "'")
        }
        entry = zip.nextEntry
      }
    }
    throw IllegalStateException("Not a valid .docx file")
  }
}
