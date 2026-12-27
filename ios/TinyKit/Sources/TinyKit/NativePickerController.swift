import UIKit

/// Native host picker shared by both WebView and Skyline `<picker>` through
/// `tree.hostRequest`. Neither renderer draws its own overlay sheet on iOS.
@MainActor
final class NativePickerController: UIViewController, UIPickerViewDataSource, UIPickerViewDelegate {
  typealias Completion = ([String: Any]) -> Void

  private static let regionTree: [(String, [(String, [String])])] = [
    ("北京市", [("北京市", ["东城区", "西城区", "朝阳区", "海淀区", "丰台区"])]),
    ("上海市", [("上海市", ["黄浦区", "徐汇区", "长宁区", "静安区", "浦东新区"])]),
    ("广东省", [
      ("广州市", ["越秀区", "天河区", "海珠区", "白云区"]),
      ("深圳市", ["福田区", "罗湖区", "南山区", "宝安区"]),
    ]),
    ("浙江省", [
      ("杭州市", ["上城区", "西湖区", "滨江区", "余杭区"]),
      ("宁波市", ["海曙区", "江北区", "鄞州区"]),
    ]),
  ]

  private var payload: [String: Any]
  private let completion: Completion
  private let mode: String
  private let rangeKey: String?
  private let fields: String
  private var columns: [[String]] = []
  private var selected: [Int] = []
  private var yearStart: Int = 1970
  private var finished = false
  var onColumnChange: ((Int, Int) -> Void)?
  var pickerView: UIPickerView?
  var datePicker: UIDatePicker?
  private let overlay = UIView()
  private let panel = UIView()
  private let header = UIView()
  private let divider = UIView()
  private let titleLabel = UILabel()
  private let cancelButton = UIButton(type: .system)
  private let confirmButton = UIButton(type: .system)

  private var usesDatePicker: Bool {
    mode == "time" || (mode == "date" && fields != "year" && fields != "month")
  }

  init(payload: [String: Any], completion: @escaping Completion) {
    self.payload = payload
    self.completion = completion
    self.mode = payload["mode"] as? String ?? "selector"
    let rawKey = payload["rangeKey"] as? String
    self.rangeKey = (rawKey?.isEmpty == false) ? rawKey : nil
    self.fields = payload["fields"] as? String ?? "day"
    super.init(nibName: nil, bundle: nil)
    modalPresentationStyle = .overFullScreen
    modalTransitionStyle = .crossDissolve
    buildColumns()
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func loadView() {
    let root = UIView()
    root.backgroundColor = .clear
    view = root

    overlay.backgroundColor = UIColor.black.withAlphaComponent(0.5)
    overlay.translatesAutoresizingMaskIntoConstraints = false
    overlay.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(cancel)))
    root.addSubview(overlay)

    panel.backgroundColor = .white
    panel.layer.cornerRadius = 12
    panel.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner]
    panel.clipsToBounds = true
    panel.translatesAutoresizingMaskIntoConstraints = false
    root.addSubview(panel)

    header.backgroundColor = .white
    header.translatesAutoresizingMaskIntoConstraints = false
    panel.addSubview(header)

    divider.backgroundColor = UIColor.black.withAlphaComponent(0.08)
    divider.translatesAutoresizingMaskIntoConstraints = false
    panel.addSubview(divider)

    let customHeader = (payload["headerText"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    titleLabel.text = customHeader
    titleLabel.font = .systemFont(ofSize: 16, weight: .semibold)
    titleLabel.textColor = UIColor.black.withAlphaComponent(0.9)
    titleLabel.textAlignment = .center
    titleLabel.translatesAutoresizingMaskIntoConstraints = false
    header.addSubview(titleLabel)

    cancelButton.setTitle("取消", for: .normal)
    cancelButton.setTitleColor(UIColor.black.withAlphaComponent(0.55), for: .normal)
    cancelButton.titleLabel?.font = .systemFont(ofSize: 17)
    cancelButton.addTarget(self, action: #selector(cancel), for: .touchUpInside)
    cancelButton.translatesAutoresizingMaskIntoConstraints = false
    header.addSubview(cancelButton)

    confirmButton.setTitle("确定", for: .normal)
    confirmButton.setTitleColor(UIColor(red: 0.03, green: 0.76, blue: 0.38, alpha: 1), for: .normal)
    confirmButton.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
    confirmButton.addTarget(self, action: #selector(confirm), for: .touchUpInside)
    confirmButton.translatesAutoresizingMaskIntoConstraints = false
    header.addSubview(confirmButton)

    if usesDatePicker {
      let picker = UIDatePicker()
      picker.datePickerMode = mode == "date" ? .date : .time
      picker.preferredDatePickerStyle = .wheels
      picker.locale = Locale(identifier: "zh_CN")
      applyDateValue(picker)
      picker.translatesAutoresizingMaskIntoConstraints = false
      panel.addSubview(picker)
      datePicker = picker
    } else {
      let picker = UIPickerView()
      picker.dataSource = self
      picker.delegate = self
      picker.translatesAutoresizingMaskIntoConstraints = false
      panel.addSubview(picker)
      pickerView = picker
    }

    NSLayoutConstraint.activate([
      overlay.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      overlay.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      overlay.topAnchor.constraint(equalTo: root.topAnchor),
      overlay.bottomAnchor.constraint(equalTo: root.bottomAnchor),
      panel.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      panel.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      panel.bottomAnchor.constraint(equalTo: root.bottomAnchor),
      header.leadingAnchor.constraint(equalTo: panel.leadingAnchor),
      header.trailingAnchor.constraint(equalTo: panel.trailingAnchor),
      header.topAnchor.constraint(equalTo: panel.topAnchor),
      header.heightAnchor.constraint(equalToConstant: 56),
      divider.leadingAnchor.constraint(equalTo: panel.leadingAnchor),
      divider.trailingAnchor.constraint(equalTo: panel.trailingAnchor),
      divider.topAnchor.constraint(equalTo: header.bottomAnchor),
      divider.heightAnchor.constraint(equalToConstant: 0.5),
      cancelButton.leadingAnchor.constraint(equalTo: header.leadingAnchor, constant: 20),
      cancelButton.centerYAnchor.constraint(equalTo: header.centerYAnchor),
      confirmButton.trailingAnchor.constraint(equalTo: header.trailingAnchor, constant: -20),
      confirmButton.centerYAnchor.constraint(equalTo: header.centerYAnchor),
      titleLabel.centerXAnchor.constraint(equalTo: header.centerXAnchor),
      titleLabel.centerYAnchor.constraint(equalTo: header.centerYAnchor),
    ])

    if let picker = pickerView {
      NSLayoutConstraint.activate([
        picker.leadingAnchor.constraint(equalTo: panel.leadingAnchor),
        picker.trailingAnchor.constraint(equalTo: panel.trailingAnchor),
        picker.topAnchor.constraint(equalTo: divider.bottomAnchor),
        picker.heightAnchor.constraint(equalToConstant: 216),
        picker.bottomAnchor.constraint(equalTo: panel.safeAreaLayoutGuide.bottomAnchor, constant: -8),
      ])
      for (component, index) in selected.enumerated() where component < picker.numberOfComponents {
        picker.selectRow(index, inComponent: component, animated: false)
      }
    }
    if let picker = datePicker {
      NSLayoutConstraint.activate([
        picker.leadingAnchor.constraint(equalTo: panel.leadingAnchor, constant: 8),
        picker.trailingAnchor.constraint(equalTo: panel.trailingAnchor, constant: -8),
        picker.topAnchor.constraint(equalTo: divider.bottomAnchor),
        picker.heightAnchor.constraint(equalToConstant: 216),
        picker.bottomAnchor.constraint(equalTo: panel.safeAreaLayoutGuide.bottomAnchor, constant: -8),
      ])
    }
  }

  /// Apply a live value/range update while this picker is open.
  func applyUpdate(_ update: [String: Any]) {
    if let nextMode = update["mode"] as? String, nextMode != mode { return }
    for (key, value) in update where key != "mode" {
      payload[key] = value
    }
    if let datePicker {
      applyDateValue(datePicker)
      return
    }
    buildColumns()
    pickerView?.reloadAllComponents()
    guard let pickerView else { return }
    for (component, row) in selected.enumerated() where component < pickerView.numberOfComponents {
      pickerView.selectRow(row, inComponent: component, animated: true)
    }
  }

  private func parseYearMonth(_ raw: String?, fallbackY: Int, fallbackM: Int) -> (Int, Int) {
    guard let raw, !raw.isEmpty else { return (fallbackY, fallbackM) }
    let parts = raw.split(separator: "-").compactMap { Int($0) }
    let y = (parts.first ?? fallbackY)
    let m = parts.count >= 2 ? max(1, min(12, parts[1])) : fallbackM
    return (y > 1000 ? y : fallbackY, m)
  }

  private func buildColumns() {
    if mode == "date" && !usesDatePicker {
      let (startY, _) = parseYearMonth(payload["start"] as? String, fallbackY: 1970, fallbackM: 1)
      let (endY, _) = parseYearMonth(payload["end"] as? String, fallbackY: 2050, fallbackM: 12)
      let minY = min(startY, endY)
      let maxY = max(startY, endY)
      yearStart = minY
      let years = (minY...maxY).map { "\($0)年" }
      let nowComps = Calendar.current.dateComponents([.year, .month], from: Date())
      let (curY, curM) = parseYearMonth(
        payload["value"] as? String,
        fallbackY: nowComps.year ?? 2026,
        fallbackM: nowComps.month ?? 1
      )
      let yIdx = max(0, min(years.count - 1, curY - minY))
      if fields == "year" {
        columns = [years]
        selected = [yIdx]
      } else {
        let months = (1...12).map { String(format: "%02d月", $0) }
        columns = [years, months]
        selected = [yIdx, max(0, min(11, curM - 1))]
      }
      return
    }

    if mode == "region" {
      let valNames = payload["value"] as? [String] ?? []
      let pIdx = max(0, Self.regionTree.firstIndex(where: { $0.0 == valNames.first }) ?? 0)
      let cities = Self.regionTree[pIdx].1
      let cName = valNames.count >= 2 ? valNames[1] : ""
      let cIdx = max(0, cities.firstIndex(where: { $0.0 == cName }) ?? 0)
      let districts = cities[cIdx].1
      let dName = valNames.count >= 3 ? valNames[2] : ""
      let dIdx = max(0, districts.firstIndex(of: dName) ?? 0)
      columns = [
        Self.regionTree.map(\.0),
        cities.map(\.0),
        districts,
      ]
      selected = [pIdx, cIdx, dIdx]
      return
    }

    let range = payload["range"] as? [Any] ?? []
    if mode == "multiSelector" {
      columns = range.map { item in
        (item as? [Any] ?? []).map(label)
      }
    } else {
      columns = [range.map(label)]
    }
    let raw = payload["value"]
    if mode == "multiSelector" {
      let values = raw as? [Any] ?? []
      selected = columns.enumerated().map { index, column in
        let number = values.indices.contains(index) ? (values[index] as? NSNumber)?.intValue ?? Int(String(describing: values[index])) ?? 0 : 0
        return max(0, min(max(0, column.count - 1), number))
      }
    } else {
      let number = (raw as? NSNumber)?.intValue ?? Int(String(describing: raw ?? "0")) ?? 0
      selected = [max(0, min(max(0, (columns.first?.count ?? 1) - 1), number))]
    }
  }

  private func label(_ item: Any) -> String {
    if let key = rangeKey, !key.isEmpty, let dictionary = item as? [String: Any] {
      return String(describing: dictionary[key] ?? "")
    }
    return String(describing: item)
  }

  private func parseDateString(_ raw: String?) -> Date? {
    guard let raw, !raw.isEmpty else { return nil }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    for fmt in ["yyyy-MM-dd", "yyyy-MM", "yyyy"] {
      formatter.dateFormat = fmt
      if let d = formatter.date(from: raw) { return d }
    }
    return nil
  }

  private func parseTimeString(_ raw: String?, on baseDay: Date) -> Date? {
    guard let raw, !raw.isEmpty else { return nil }
    let parts = raw.split(separator: ":")
    guard parts.count >= 2, let hour = Int(parts[0]), let minute = Int(parts[1]) else { return nil }
    return Calendar.current.date(
      bySettingHour: max(0, min(23, hour)),
      minute: max(0, min(59, minute)),
      second: 0,
      of: baseDay
    )
  }

  private func applyDateValue(_ picker: UIDatePicker) {
    let baseDay = Date()
    if mode == "date" {
      if let minD = parseDateString(payload["start"] as? String) { picker.minimumDate = minD }
      if let maxD = parseDateString(payload["end"] as? String) { picker.maximumDate = maxD }
      if let date = parseDateString(payload["value"] as? String) {
        picker.date = date
      }
    } else if mode == "time" {
      if let minT = parseTimeString(payload["start"] as? String, on: baseDay) { picker.minimumDate = minT }
      if let maxT = parseTimeString(payload["end"] as? String, on: baseDay) { picker.maximumDate = maxT }
      if let time = parseTimeString(payload["value"] as? String, on: baseDay) {
        picker.date = time
      }
    }
  }

  func numberOfComponents(in pickerView: UIPickerView) -> Int {
    columns.count
  }

  func pickerView(_ pickerView: UIPickerView, numberOfRowsInComponent component: Int) -> Int {
    columns.indices.contains(component) ? columns[component].count : 0
  }

  func pickerView(_ pickerView: UIPickerView, titleForRow row: Int, forComponent component: Int) -> String? {
    guard columns.indices.contains(component), columns[component].indices.contains(row) else { return nil }
    return columns[component][row]
  }

  func pickerView(_ pickerView: UIPickerView, didSelectRow row: Int, inComponent component: Int) {
    guard selected.indices.contains(component) else { return }
    selected[component] = row
    if mode == "region" {
      let pIdx = max(0, min(Self.regionTree.count - 1, selected[0]))
      let cities = Self.regionTree[pIdx].1
      if component == 0 {
        selected[1] = 0
        selected[2] = 0
        columns[1] = cities.map(\.0)
        columns[2] = cities[0].1
        pickerView.reloadComponent(1)
        pickerView.reloadComponent(2)
        pickerView.selectRow(0, inComponent: 1, animated: false)
        pickerView.selectRow(0, inComponent: 2, animated: false)
      } else if component == 1 {
        let cIdx = max(0, min(cities.count - 1, selected[1]))
        selected[2] = 0
        columns[2] = cities[cIdx].1
        pickerView.reloadComponent(2)
        pickerView.selectRow(0, inComponent: 2, animated: false)
      }
      return
    }
    if mode == "multiSelector" {
      onColumnChange?(component, row)
    }
  }

  @objc func cancel() {
    finish(["status": "cancel"])
  }

  @objc func confirm() {
    if let picker = pickerView {
      for component in 0..<picker.numberOfComponents {
        selected[component] = picker.selectedRow(inComponent: component)
      }
    }
    switch mode {
    case "selector":
      finish(["status": "ok", "value": String(selected.first ?? 0)])
    case "multiSelector":
      finish(["status": "ok", "value": selected])
    case "date":
      finish(["status": "ok", "value": formatDate()])
    case "time":
      finish(["status": "ok", "value": formatTime()])
    case "region":
      let value = columns.enumerated().map { idx, col in
        let row = selected.indices.contains(idx) ? selected[idx] : 0
        return col.indices.contains(row) ? col[row] : ""
      }
      finish(["status": "ok", "value": value])
    default:
      finish(["status": "error", "errMsg": "showPickerView:fail unsupported picker mode \(mode)"])
    }
  }

  private func formatDate() -> String {
    if !usesDatePicker {
      let y = yearStart + (selected.first ?? 0)
      if fields == "year" { return String(format: "%04d", y) }
      let m = (selected.count >= 2 ? selected[1] : 0) + 1
      return String(format: "%04d-%02d", y, m)
    }
    guard let picker = datePicker else { return "" }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    switch fields {
    case "year": formatter.dateFormat = "yyyy"
    case "month": formatter.dateFormat = "yyyy-MM"
    default: formatter.dateFormat = "yyyy-MM-dd"
    }
    return formatter.string(from: picker.date)
  }

  private func formatTime() -> String {
    guard let picker = datePicker else { return "" }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = .current
    formatter.dateFormat = "HH:mm"
    return formatter.string(from: picker.date)
  }

  private func finish(_ result: [String: Any]) {
    guard !finished else { return }
    finished = true
    let completion = self.completion
    if let presenter = presentingViewController, view.window?.windowScene != nil {
      presenter.dismiss(animated: true) {
        completion(result)
      }
    } else {
      presentingViewController?.dismiss(animated: false)
      completion(result)
    }
  }
}
