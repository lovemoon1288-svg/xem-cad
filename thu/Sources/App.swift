import UIKit
// Đo độ dài địa chỉ lớn nhất mà iOS chuyển được sang Safari
@main final class A: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ a: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window = UIWindow(frame: UIScreen.main.bounds); window!.rootViewController = UIViewController(); window!.makeKeyAndVisible()
        let n = UserDefaults.standard.integer(forKey: "n")
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            let s = "http://localhost:8000/t.html?n=\(n)#f=" + String(repeating: "QUJD", count: n / 4)
            guard let u = URL(string: s) else { NSLog("DOURL %d khong tao duoc URL", n); return }
            a.open(u, options: [:]) { NSLog("DOURL %d open=%d", n, $0 ? 1 : 0) }
        }
        return true
    }
}
