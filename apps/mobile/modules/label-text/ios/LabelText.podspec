Pod::Spec.new do |s|
  s.name           = 'LabelText'
  s.version        = '0.1.0'
  s.summary        = 'Nutrition label text recognition on the phone (ML Kit, bundled model).'
  s.author         = 'Swole'
  s.homepage       = 'https://github.com/swole'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  # ML Kit text recognition, Latin script; its model ships inside the pod (offline from the first use).
  # https://developers.google.com/ml-kit/vision/text-recognition/v2/ios
  s.dependency 'GoogleMLKit/TextRecognition', '>= 7.0.0'
  s.source_files = '**/*.swift'
end
