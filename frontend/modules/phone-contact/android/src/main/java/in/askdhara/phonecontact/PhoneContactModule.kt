package `in`.askdhara.phonecontact

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.ContactsContract.CommonDataKinds.Phone
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val PICK_PHONE = 4711

/**
 * Opens Android's own list of phone numbers. The person taps one, and Android
 * lets DHARA read that one entry only, so no contacts permission is needed.
 */
class PhoneContactModule : Module() {
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("DharaPhoneContact")

    AsyncFunction("pickPhone") { promise: Promise ->
      // A picker that never came back (the phone closed it) must not block the next one.
      pending?.resolve(null)
      pending = null
      val intent = Intent(Intent.ACTION_PICK, Phone.CONTENT_URI)
      appContext.throwingActivity.startActivityForResult(intent, PICK_PHONE)
      pending = promise
    }

    OnActivityResult { _, (requestCode, resultCode, intent) ->
      val promise = pending
      if (requestCode != PICK_PHONE || promise == null) {
        return@OnActivityResult
      }
      pending = null
      val uri = if (resultCode == Activity.RESULT_OK) intent?.data else null
      if (uri == null) {
        promise.resolve(null)
      } else {
        try {
          promise.resolve(read(uri))
        } catch (e: Exception) {
          promise.reject("ERR_PHONE_CONTACT", "Could not read the chosen contact", e)
        }
      }
    }
  }

  private fun read(uri: Uri): Map<String, String>? {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    return context.contentResolver.query(uri, arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER), null, null, null)?.use {
      if (it.moveToFirst()) mapOf("name" to (it.getString(0) ?: ""), "phone" to (it.getString(1) ?: "")) else null
    }
  }
}
