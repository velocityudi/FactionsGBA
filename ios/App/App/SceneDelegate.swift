import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private weak var gbaVC: GBAViewController?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let vc = GBAViewController()
        self.gbaVC = vc

        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = vc
        window.backgroundColor = UIColor(red: 197/255, green: 203/255, blue: 189/255, alpha: 1)
        window.makeKeyAndVisible()
        self.window = window

        if let urlContext = connectionOptions.urlContexts.first {
            vc.queueRomURL(urlContext.url)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let url = URLContexts.first?.url else { return }
        gbaVC?.queueRomURL(url)
    }
}
