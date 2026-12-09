# حاضر برو

Production-only native React Native/Expo application. The application uses authenticated Django API endpoints and has no local demo sign-in or QA distribution profile. Expo Go cannot select the backend.

See [mobile production build instructions](../README.md) and [device acceptance](../../docs/mobile-device-acceptance.md). Deploy the independent backend first. Use the actual HTTPS origin and valid current/backup TLS public-key pins, separate app signing identities and the production EAS profile. Signed device tests and store approval are still required. No public patient/provider website is needed for normal native operation.
