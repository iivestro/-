package iq.hader.share

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues

class HaderShareModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("HaderShare")
        AsyncFunction("sharePortal") {
            val activity = requireNotNull(appContext.currentActivity)
            activity.startActivity(PortalShare.chooser())
        }.runOnQueue(Queues.MAIN)
    }
}
