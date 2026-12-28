import ExpoModulesCore
import UIKit

// No arbitrary URI is accepted across the native bridge.
public final class HaderVisitMapsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HaderVisitMaps")

    AsyncFunction("dialPatient") { (phone: String, promise: Promise) in
      let digits = Array(phone.utf8)
      guard digits.count == 11,
            digits[0] == 48, digits[1] == 55,
            digits.allSatisfy({ $0 >= 48 && $0 <= 57 }) else {
        promise.reject("ERR_PHONE", "Invalid patient phone")
        return
      }

      self.openDialer(phone, promise: promise)
    }

    AsyncFunction("dialAmbulance") { (phone: String, promise: Promise) in
      let bytes = Array(phone.utf8)
      let digits = bytes.first == 43 ? Array(bytes.dropFirst()) : bytes
      guard (1...15).contains(digits.count),
            digits.allSatisfy({ $0 >= 48 && $0 <= 57 }) else {
        promise.reject("ERR_PHONE", "Invalid ambulance phone")
        return
      }
      self.openDialer(phone, promise: promise)
    }


    AsyncFunction("openVisit") { (latitude: Double, longitude: Double, promise: Promise) in
      self.openDestination(latitude, longitude, provider: .visit, promise: promise)
    }

    AsyncFunction("openVisitWaze") { (latitude: Double, longitude: Double, promise: Promise) in
      self.openDestination(latitude, longitude, provider: .waze, promise: promise)
    }
    AsyncFunction("openClinic") { (latitude: Double, longitude: Double, promise: Promise) in
      self.openDestination(latitude, longitude, provider: .clinic, promise: promise)
    }
  }

  private func openDialer(_ phone: String, promise: Promise) {
    var destination = URLComponents()
    destination.scheme = "tel"
    destination.path = phone

    guard let url = destination.url else {
      promise.reject("ERR_PHONE", "Invalid phone destination")
      return
    }

    DispatchQueue.main.async {
      guard UIApplication.shared.applicationState == .active else {
        promise.reject("ERR_PHONE", "No active visit screen")
        return
      }

      UIApplication.shared.open(url, options: [:]) { success in
        if success {
          promise.resolve(nil)
        } else {
          promise.reject("ERR_PHONE", "Unable to open phone dialer")
        }
      }
    }
  }

  private enum Destination { case visit, clinic, waze }

  private func openDestination(_ latitude: Double, _ longitude: Double, provider: Destination, promise: Promise) {
    guard latitude.isFinite, longitude.isFinite,
          (-90.0...90.0).contains(latitude), (-180.0...180.0).contains(longitude) else {
      promise.reject("ERR_VISIT_LOCATION", "Invalid visit coordinates")
      return
    }
    let point = "\(latitude),\(longitude)"
    var destination = URLComponents()
    destination.scheme = "https"
    if provider == .waze {
      destination.host = "waze.com"
      destination.path = "/ul"
      destination.queryItems = [
        URLQueryItem(name: "ll", value: point),
        URLQueryItem(name: "navigate", value: "yes"),
        URLQueryItem(name: "utm_source", value: "hader")
      ]
    } else if provider == .clinic {
      destination.host = "www.google.com"
      destination.path = "/maps/dir/"
      destination.queryItems = [
        URLQueryItem(name: "api", value: "1"),
        URLQueryItem(name: "destination", value: point),
        URLQueryItem(name: "dir_action", value: "navigate")
      ]
    } else {
      destination.host = "www.google.com"
      destination.path = "/maps/search/"
      destination.queryItems = [
        URLQueryItem(name: "api", value: "1"),
        URLQueryItem(name: "query", value: point)
      ]
    }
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
