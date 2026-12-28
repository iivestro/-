package com.hader.visitmaps

import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Accept only coordinates; neither JS nor the backend can choose a URL or scheme.
class HaderVisitMapsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HaderVisitMaps")

    AsyncFunction("dialPatient") { phone: String ->
      require(Regex("07[0-9]{9}").matches(phone)) {
        "Invalid patient phone"
      }
      openDialer(phone)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("dialAmbulance") { phone: String ->
      require(Regex("[+]?[0-9]{1,15}").matches(phone)) {
        "Invalid ambulance phone"
      }
      openDialer(phone)
    }.runOnQueue(Queues.MAIN)


    AsyncFunction("openVisit") { latitude: Double, longitude: Double ->
      openDestination(latitude, longitude, "visit")
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openVisitWaze") { latitude: Double, longitude: Double ->
      openDestination(latitude, longitude, "waze")
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("openClinic") { latitude: Double, longitude: Double ->
      openDestination(latitude, longitude, "clinic")
    }.runOnQueue(Queues.MAIN)
  }

  private fun openDialer(phone: String) {
    val activity = appContext.currentActivity
      ?: throw IllegalStateException("No active visit screen")
    check(!activity.isFinishing && !activity.isDestroyed && activity.hasWindowFocus()) {
      "No active visit screen"
    }
    val destination = Uri.fromParts("tel", phone, null)
    activity.startActivity(Intent(Intent.ACTION_DIAL, destination))
  }

  private fun openDestination(latitude: Double, longitude: Double, provider: String) {
    require(latitude.isFinite() && latitude in -90.0..90.0 &&
      longitude.isFinite() && longitude in -180.0..180.0) { "Invalid visit coordinates" }
    val activity = appContext.currentActivity
      ?: throw IllegalStateException("No active visit screen")
    check(!activity.isFinishing && !activity.isDestroyed && activity.hasWindowFocus()) {
      "No active visit screen"
    }
    val point = "$latitude,$longitude"
    val builder = Uri.Builder().scheme("https")
    val destination = if (provider == "waze") {
      builder.authority("waze.com").path("/ul")
        .appendQueryParameter("ll", point)
        .appendQueryParameter("navigate", "yes")
        .appendQueryParameter("utm_source", "hader")
        .build()
    } else if (provider == "clinic") {
      builder.authority("www.google.com").path("/maps/dir/")
        .appendQueryParameter("api", "1")
        .appendQueryParameter("destination", point)
        .appendQueryParameter("dir_action", "navigate")
        .build()
    } else {
      builder.authority("www.google.com").path("/maps/search/")
        .appendQueryParameter("api", "1")
        .appendQueryParameter("query", point)
        .build()
    }
    activity.startActivity(Intent(Intent.ACTION_VIEW, destination).addCategory(Intent.CATEGORY_BROWSABLE))
  }
}
