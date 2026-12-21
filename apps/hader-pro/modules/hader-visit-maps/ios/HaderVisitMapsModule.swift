import ExpoModulesCore
import UIKit

// No arbitrary URI is accepted across the native bridge.
public final class HaderVisitMapsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HaderVisitMaps")

    AsyncFunction("openVisit") { (latitude: Double, longitude: Double, promise: Promise) in
      guard latitude.isFinite, longitude.isFinite,
            (-90.0...90.0).contains(latitude), (-180.0...180.0).contains(longitude) else {
        promise.reject("ERR_VISIT_LOCATION", "Invalid visit coordinates")
        return
      }
      var destination = URLComponents()
      destination.scheme = "https"
      destination.host = "www.google.com"
      destination.path = "/maps/search/"
      destination.queryItems = [
        URLQueryItem(name: "api", value: "1"),
        URLQueryItem(name: "query", value: "\(latitude),\(longitude)")
      ]
      guard let url = destination.url else {
        promise.reject("ERR_VISIT_MAP", "Invalid map destination")
        return
      }
      DispatchQueue.main.async {
        guard UIApplication.shared.applicationState == .active else {
          promise.reject("ERR_VISIT_MAP", "No active visit screen")
          return
        }
        UIApplication.shared.open(url, options: [:]) { success in
          if success {
            promise.resolve(nil)
          } else {
            promise.reject("ERR_VISIT_MAP", "Unable to open visit map")
          }
        }
      }
    }

    AsyncFunction("openVisitWaze") { (latitude: Double, longitude: Double, promise: Promise) in
      guard latitude.isFinite, longitude.isFinite,
            (-90.0...90.0).contains(latitude), (-180.0...180.0).contains(longitude) else {
        promise.reject("ERR_VISIT_LOCATION", "Invalid visit coordinates")
        return
      }
      var destination = URLComponents()
      destination.scheme = "https"
      destination.host = "waze.com"
      destination.path = "/ul"
      destination.queryItems = [
        URLQueryItem(name: "ll", value: "\(latitude),\(longitude)"),
        URLQueryItem(name: "navigate", value: "yes"),
        URLQueryItem(name: "utm_source", value: "hader")
      ]
      guard let url = destination.url else {
        promise.reject("ERR_VISIT_MAP", "Invalid map destination")
        return
      }
      DispatchQueue.main.async {
        guard UIApplication.shared.applicationState == .active else {
          promise.reject("ERR_VISIT_MAP", "No active visit screen")
          return
        }
        UIApplication.shared.open(url, options: [:]) { success in
          if success {
            promise.resolve(nil)
          } else {
            promise.reject("ERR_VISIT_MAP", "Unable to open visit map")
          }
        }
      }
    }
  }
}
