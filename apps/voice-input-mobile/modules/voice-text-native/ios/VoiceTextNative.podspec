Pod::Spec.new do |s|
  s.name = 'VoiceTextNative'
  s.version = '0.1.0'
  s.summary = 'Local credential vault and one-shot text trial transport'
  s.description = s.summary
  s.homepage = 'https://github.com/shopable-ai/voice-input'
  s.license = { :type => 'UNLICENSED' }
  s.author = 'Voice Input'
  s.platforms = { :ios => '16.4' }
  s.source = { :git => 'https://github.com/shopable-ai/voice-input.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
  s.swift_version = '5.9'
end
