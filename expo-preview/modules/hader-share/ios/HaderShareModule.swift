import ExpoModulesCore
import UIKit

public class HaderShareModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HaderShare")
    AsyncFunction("sharePortal") { () throws in
      guard let presenter = self.appContext?.utilities?.currentViewController() else {
        throw NSError(domain: "HaderShare", code: 1)
      }
      let sheet = UIActivityViewController(activityItems: [HaderPublicPortalURL()], applicationActivities: nil)
      sheet.popoverPresentationController?.sourceView = presenter.view
      sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
      presenter.present(sheet, animated: true)
    }.runOnQueue(.main)
  }
}
