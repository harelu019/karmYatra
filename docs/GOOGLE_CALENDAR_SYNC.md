# Google Calendar connection

Karmyatra reads events from the connected Google account's primary calendar. It requests the `calendar.events.owned.readonly` scope, stores events for offline viewing, and uses Google's incremental sync token to fetch changes efficiently. It does not create, edit, or delete Google Calendar events.

## Google Cloud and Firebase setup

1. Enable the Google Calendar API in the Google Cloud project used by this Firebase app.
2. In the Google OAuth consent configuration, add `https://www.googleapis.com/auth/calendar.events.owned.readonly` and complete any verification Google requires for the app's audience.
3. In Firebase Authentication, enable the Google provider and add each web origin to Authorized domains.
4. Make sure the OAuth consent screen is published or the test Google accounts are listed as test users.

Desktop apps open the default browser using the Desktop OAuth client described in
`TAURI_DESKTOP.md`; web apps use a Firebase popup. The Calendar identity remains
isolated from the main workspace account.

The app asks for Calendar access only when the user presses **Connect Google Calendar**. Users who signed into Karmyatra with email and password may be asked to link their Google account to their Karmyatra account. Local workspace users use a temporary Google sign-in only to obtain the short-lived access token.

## Sync behavior and privacy

- The current integration reads the primary calendar only. Calendar events are cached with the user's Karmyatra data, and the sync checkpoint is stored without the OAuth access token.
- While the Schedule page is open and the access token is valid, the app polls for changes every five minutes and syncs when the app returns online or to the foreground.
- Google access tokens remain in memory and are never written to local storage or Firestore. After a restart or token expiry, the user reconnects to refresh.
- Disconnecting removes the connection record and cached Google events. To revoke the app's Google permission completely, the user can also remove Karmyatra from their Google Account's third-party connections.
- This is foreground polling, not Google's push notification service. Push updates while the app is closed would need a trusted server endpoint to receive Google notifications.

Google OAuth consent, API enablement, and OAuth app verification are deployment configuration steps; they cannot be completed from this repository.
