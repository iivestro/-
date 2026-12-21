Pod::Spec.new do |s|
  s.name           = 'HaderVisitMaps'
  s.version        = '1.0.0'
  s.summary        = 'Opens an explicitly selected HADER visit location'
  s.description    = 'A native coordinate-only interface for opening the fixed HTTPS maps destination.'
  s.license        = { :type => 'Proprietary' }
  s.author         = 'Ali mohanad Hussein Alwan'
  s.homepage       = 'https://github.com/iivestro/-'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,mm,swift}'
end
