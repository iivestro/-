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

    AsyncFunction("openVisit") { latitude: Double, longitude: Double ->
      require(latitude.isFinite() && latitude in -90.0..90.0 &&
        longitude.isFinite() && longitude in -180.0..180.0) { "Invalid visit coordinates" }
      val activity = appContext.currentActivity
        ?: throw IllegalStateException("No active visit screen")
      check(!activity.isFinishing && !activity.isDestroyed && activity.hasWindowFocus()) {
        "No active visit screen"
      }
      val destination = Uri.Builder()
        .scheme("https")
        .authority("www.google.com")
        .path("/maps/search/")
        .appendQueryParameter("api", "1")
        .appendQueryParameter("query", "$latitude,$longitude")
        .build()
      activity.startActivity(Intent(Intent.ACTION_VIEW, destination).addCategory(Intent.CATEGORY_BROWSABLE))
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("openVisitWaze") { latitude: Double, longitude: Double ->
      require(latitude.isFinite() && latitude in -90.0..90.0 &&
        longitude.isFinite() && longitude in -180.0..180.0) { "Invalid visit coordinates" }
      val activity = appContext.currentActivity
        ?: throw IllegalStateException("No active visit screen")
      check(!activity.isFinishing && !activity.isDestroyed && activity.hasWindowFocus()) {
        "No active visit screen"
      }
      val destination = Uri.Builder()
        .scheme("https")
        .authority("waze.com")
        .path("/ul")
        .appendQueryParameter("ll", "$latitude,$longitude")
        .appendQueryParameter("navigate", "yes")
        .appendQueryParameter("utm_source", "hader")
        .build()
      activity.startActivity(Intent(Intent.ACTION_VIEW, destination).addCategory(Intent.CATEGORY_BROWSABLE))
      Unit
    }.runOnQueue(Queues.MAIN)
  }
}
