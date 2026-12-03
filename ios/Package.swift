// swift-tools-version: 6.0
import PackageDescription
let package = Package(
    name: "LightFlow",
    platforms: [.iOS(.v17)],
    products: [.library(name: "LightFlow", targets: ["LightFlow"]),
               .library(name: "LightFlowWidgets", targets: ["LightFlowWidgets"])],
    targets: [.target(name: "ScheduleCore"),
              .target(name: "LightFlow", dependencies: ["ScheduleCore"]),
              .target(name: "LightFlowWidgets", dependencies: ["ScheduleCore"])],
    swiftLanguageModes: [.v5]
)
