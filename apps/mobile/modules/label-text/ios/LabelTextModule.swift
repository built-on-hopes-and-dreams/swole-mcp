import ExpoModulesCore
import MLKitTextRecognition
import MLKitVision

/**
 * Reads the text of a nutrition label photo on the phone (lifestyle D-4, 2.5 Label) with ML Kit's
 * Latin text recognizer. Returns every line with its box, in image points; the JS side puts the
 * lines back into the label's rows and the shared parser reads them. Nothing leaves the phone.
 */
public class LabelTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LabelText")

    AsyncFunction("recognize") { (uri: URL, promise: Promise) in
      guard let data = try? Data(contentsOf: uri), let image = UIImage(data: data) else {
        promise.reject("ERR_IMAGE", "Couldn't open the photo")
        return
      }
      let vision = VisionImage(image: image)
      vision.orientation = image.imageOrientation
      let recognizer = TextRecognizer.textRecognizer(options: TextRecognizerOptions())
      recognizer.process(vision) { result, error in
        guard let result = result, error == nil else {
          promise.reject("ERR_RECOGNIZE", "Couldn't read the label: \(error?.localizedDescription ?? "no result")")
          return
        }
        var lines: [[String: Any]] = []
        for block in result.blocks {
          for line in block.lines {
            let f = line.frame
            lines.append(["text": line.text, "left": f.minX, "top": f.minY, "right": f.maxX, "bottom": f.maxY])
          }
        }
        promise.resolve(lines)
      }
    }
  }
}
