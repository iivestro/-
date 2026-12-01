Pod::Spec.new do |s|
  s.name = 'HaderShare'
  s.version = '1.0.0'
  s.summary = 'Shares the public HADER portal link'
  s.homepage = 'https://github.com/iivestro/-'
  s.author = 'HADER'
  s.license = 'Proprietary'
  s.platform = :ios, '15.1'
  s.source = { :git => 'https://github.com/iivestro/-.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.{h,m,swift}'
  s.swift_version = '5.9'
end
