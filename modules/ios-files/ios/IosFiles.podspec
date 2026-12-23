Pod::Spec.new do |s|
  s.name           = 'IosFiles'
  s.version        = '0.1.0'
  s.summary        = 'Starter iOS file helpers (backup exclusion, folder bookmarks)'
  s.description    = 'Starter iOS file helpers (backup exclusion, folder bookmarks)'
  s.author         = ''
  s.homepage       = 'https://github.com/phamphuongphuongnd/starter-qa-ios'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.{h,m,swift}'
end
