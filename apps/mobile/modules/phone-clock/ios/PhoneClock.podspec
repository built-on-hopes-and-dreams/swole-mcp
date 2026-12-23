Pod::Spec.new do |s|
  s.name           = 'PhoneClock'
  s.version        = '0.1.0'
  s.summary        = "The phone's 12- or 24-hour clock setting."
  s.author         = 'Swole'
  s.homepage       = 'https://github.com/swole'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
