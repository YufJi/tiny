import Flutter
import Foundation
import MapKit
import UIKit

/// Native `MKMapView` PlatformView factory registered as `tiny/skyline-map` for
/// same-layer `<map>` rendering inside Skyline's Flutter widget/layer tree.
final class SkylineMapPlatformView: NSObject, FlutterPlatformView {
  private let mapView: MKMapView

  init(frame: CGRect, arguments: Any?) {
    self.mapView = MKMapView(frame: frame)
    super.init()
    if let args = arguments as? [String: Any],
       let lat = args["latitude"] as? Double,
       let lng = args["longitude"] as? Double {
      let center = CLLocationCoordinate2D(latitude: lat, longitude: lng)
      let region = MKCoordinateRegion(
        center: center,
        latitudinalMeters: 1500,
        longitudinalMeters: 1500
      )
      mapView.setRegion(region, animated: false)
    }
  }

  func view() -> UIView {
    mapView
  }
}

final class SkylineMapPlatformViewFactory: NSObject, FlutterPlatformViewFactory {
  func create(
    withFrame frame: CGRect,
    viewIdentifier viewId: Int64,
    arguments args: Any?
  ) -> FlutterPlatformView {
    SkylineMapPlatformView(frame: frame, arguments: args)
  }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol {
    FlutterStandardMessageCodec.sharedInstance()
  }
}
