package com.pocketpal.srk

import android.net.Uri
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
