Pod::Spec.new do |s|
  s.name           = 'NoiseDetector'
  s.version        = '1.0.0'
  s.summary        = 'Background noise detector with on-device sound classification'
  s.description    = 'Listens with AVAudioEngine, classifies with SoundAnalysis and raises an alarm.'
  s.author         = 'Amin Noura'
  s.homepage       = 'https://github.com/aminnoura/noise-alarm'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'SoundAnalysis', 'AudioToolbox', 'UserNotifications'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
  s.resource_bundles = {
    'NoiseDetectorSounds' => ['sounds/*.wav']
  }
end
