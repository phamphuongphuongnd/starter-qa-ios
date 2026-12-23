Pod::Spec.new do |s|
  s.name           = 'StarterCrypto'
  s.version        = '0.1.0'
  s.summary        = 'Starter backup crypto: PBKDF2, raw DEFLATE, AES-GCM, SHA-256'
  s.description    = 'Starter backup crypto: PBKDF2, raw DEFLATE, AES-GCM, SHA-256'
  s.author         = ''
  s.homepage       = 'https://github.com/phamphuongphuongnd/starter-qa-ios'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CryptoKit'
  s.libraries = 'compression'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,swift}'
end
