import UIKit

/// Per-page host container that owns a single page's optional native navigation bar
/// alongside its render surface (`NativeRenderSurface` or `SkylineRenderSurface`).
///
/// Keeping navigation chrome per-page inside a fixed full-screen host viewport prevents
/// the outgoing page from jumping upward/downward when transitioning between
/// `navigationStyle: "default"` and `navigationStyle: "custom"` pages.
@MainActor
final class TinyPageContainerView: UIView {
  let contentView: UIView
  private let fallbackSafeAreaTop: CGFloat
  private var nav: NavState
  private var title: String
  private var canBack: Bool
  private let onBack: () -> Void

  private let navBarView = UIView()
  private let hairlineView = UIView()
  private let titleLabel = UILabel()
  private let backButton = UIButton(type: .system)

  init(
    contentView: UIView,
    safeAreaTop: CGFloat,
    nav: NavState,
    title: String,
    canBack: Bool,
    onBack: @escaping () -> Void
  ) {
    self.contentView = contentView
    self.fallbackSafeAreaTop = safeAreaTop
    self.nav = nav
    self.title = title
    self.canBack = canBack
    self.onBack = onBack
    super.init(frame: .zero)

    backgroundColor = .white
    clipsToBounds = true

    contentView.autoresizingMask = []
    addSubview(contentView)

    navBarView.clipsToBounds = true
    addSubview(navBarView)

    hairlineView.backgroundColor = UIColor(white: 0.5, alpha: 0.13)
    navBarView.addSubview(hairlineView)

    titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    titleLabel.textAlignment = .center
    titleLabel.lineBreakMode = .byTruncatingTail
    navBarView.addSubview(titleLabel)

    let symbolConfig = UIImage.SymbolConfiguration(pointSize: 21, weight: .semibold)
    backButton.setImage(UIImage(systemName: "chevron.left", withConfiguration: symbolConfig), for: .normal)
    backButton.addTarget(self, action: #selector(handleBackTap), for: .touchUpInside)
    navBarView.addSubview(backButton)

    applyNavAppearance()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  var isCustomNavigation: Bool { nav.custom }

  func updateNav(nav: NavState, title: String, canBack: Bool) {
    let layoutChanged = self.nav.custom != nav.custom
    self.nav = nav
    self.title = title
    self.canBack = canBack
    applyNavAppearance()
    if layoutChanged {
      setNeedsLayout()
      layoutIfNeeded()
    }
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = bounds.width
    let height = bounds.height
    guard width > 0, height > 0 else { return }

    if nav.custom {
      navBarView.isHidden = true
      contentView.frame = bounds
      return
    }

    let topInset = max(safeAreaInsets.top, fallbackSafeAreaTop)
    let barHeight: CGFloat = 44
    let navTotalHeight = topInset + barHeight

    navBarView.isHidden = false
    navBarView.frame = CGRect(x: 0, y: 0, width: width, height: navTotalHeight)
    hairlineView.frame = CGRect(x: 0, y: navTotalHeight - 0.5, width: width, height: 0.5)

    backButton.frame = CGRect(x: 8, y: topInset + (barHeight - 34) * 0.5, width: 34, height: 34)
    let titleWidth = max(0, width - 216)
    titleLabel.frame = CGRect(x: 108, y: topInset, width: titleWidth, height: barHeight)

    contentView.frame = CGRect(
      x: 0,
      y: navTotalHeight,
      width: width,
      height: max(0, height - navTotalHeight)
    )
    bringSubviewToFront(navBarView)
  }

  private func applyNavAppearance() {
    let foreground: UIColor = nav.textStyle == "white" ? .white : .black
    navBarView.backgroundColor = Self.color(fromHex: nav.backgroundColor)
    titleLabel.text = title
    titleLabel.textColor = foreground
    backButton.tintColor = foreground
    backButton.isHidden = !canBack
    navBarView.isHidden = nav.custom
  }

  @objc private func handleBackTap() {
    onBack()
  }

  private static func color(fromHex raw: String) -> UIColor {
    let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "#", with: "")
    var value: UInt64 = 0
    guard Scanner(string: cleaned).scanHexInt64(&value) else { return .white }
    switch cleaned.count {
    case 3:
      let r = CGFloat((value >> 8) & 0xF) / 15.0
      let g = CGFloat((value >> 4) & 0xF) / 15.0
      let b = CGFloat(value & 0xF) / 15.0
      return UIColor(red: r, green: g, blue: b, alpha: 1)
    case 6:
      let r = CGFloat((value >> 16) & 0xFF) / 255.0
      let g = CGFloat((value >> 8) & 0xFF) / 255.0
      let b = CGFloat(value & 0xFF) / 255.0
      return UIColor(red: r, green: g, blue: b, alpha: 1)
    case 8:
      let a = CGFloat((value >> 24) & 0xFF) / 255.0
      let r = CGFloat((value >> 16) & 0xFF) / 255.0
      let g = CGFloat((value >> 8) & 0xFF) / 255.0
      let b = CGFloat(value & 0xFF) / 255.0
      return UIColor(red: r, green: g, blue: b, alpha: a)
    default:
      return .white
    }
  }
}
