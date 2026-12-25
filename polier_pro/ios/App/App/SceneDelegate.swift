import UIKit
import WebKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = PolarisBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// Eigener Bridge-Controller: meldet die Darstellungs-Erweiterung an und schaltet
// den Rand-Effekt von iOS 26 (Weichzeichnung unter Statusleiste und Home-Balken)
// ab, weil die App ihre Kopf- und Fußleiste selbst zeichnet. Sonst scheint dort
// je nach Inhalt ein grauer Verlauf durch.
class PolarisBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PolarisDarstellung())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        if #available(iOS 26.0, *) {
            webView?.scrollView.topEdgeEffect.isHidden = true
            webView?.scrollView.bottomEdgeEffect.isHidden = true
        }
    }
}

// Die Web-App meldet bei jedem Themewechsel ihre Hintergrundfarbe und ob sie
// dunkel ist. Damit passen nativer Hintergrund (sichtbar beim Überscrollen und
// hinter der Statusleiste) und die Schriftfarbe der Statusleiste immer zur App,
// auch wenn das iPhone selbst im anderen Modus läuft.
@objc(PolarisDarstellung)
public class PolarisDarstellung: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PolarisDarstellung"
    public let jsName = "PolarisDarstellung"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setzen", returnType: CAPPluginReturnPromise)
    ]

    @objc func setzen(_ call: CAPPluginCall) {
        let dunkel = call.getBool("dunkel") ?? false
        let farbe = PolarisDarstellung.farbe(call.getString("farbe") ?? "") ?? (dunkel ? UIColor(red: 0.07, green: 0.075, blue: 0.08, alpha: 1) : UIColor(red: 0.96, green: 0.96, blue: 0.95, alpha: 1))
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController as? CAPBridgeViewController else { call.resolve(); return }
            vc.overrideUserInterfaceStyle = dunkel ? .dark : .light
            vc.view.backgroundColor = farbe
            if let web = self.bridge?.webView {
                web.backgroundColor = farbe
                web.scrollView.backgroundColor = farbe
                if #available(iOS 15.0, *) { web.underPageBackgroundColor = farbe }
            }
            vc.statusBarStyle = dunkel ? .lightContent : .darkContent
            vc.setNeedsStatusBarAppearanceUpdate()
            call.resolve()
        }
    }

    static func farbe(_ hex: String) -> UIColor? {
        var h = hex.trimmingCharacters(in: .whitespaces)
        if h.hasPrefix("#") { h.removeFirst() }
        guard h.count == 6, let wert = UInt32(h, radix: 16) else { return nil }
        return UIColor(red: CGFloat((wert >> 16) & 0xFF) / 255, green: CGFloat((wert >> 8) & 0xFF) / 255, blue: CGFloat(wert & 0xFF) / 255, alpha: 1)
    }
}
