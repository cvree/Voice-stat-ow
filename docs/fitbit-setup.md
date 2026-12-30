# Switch on "Connect Fitbit"

About 15 minutes, in a browser, signed in to the Google account that will own this.
Google's own page for this: https://developers.google.com/health/setup

1. **Project.** Go to https://console.cloud.google.com, open the project menu, choose New project, name it Voice Stat.
2. **API.** In APIs & Services > Library, search for "Google Health API" and press Enable.
3. **Consent screen.** Open Google Auth Platform and press Get started. App name: Voice Stat. Add your support email and contact email. Audience: **External**. (Internal does not work: Workspace accounts cannot link to Google Health.)
4. **Branding.** Home page: `https://cvree.github.io/Voice-stat-ow/`. Privacy policy: `https://cvree.github.io/Voice-stat-ow/docs/privacy.html`. Google requires a privacy policy that covers the health data, so publish that text first.
5. **Data Access.** Press Add or remove scopes, search "Google Health API", and tick only these two:
   - `https://www.googleapis.com/auth/googlehealth.sleep.readonly`
   - `https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly`
6. **Test users.** On Audience, keep the status on **Testing** and add the personal Google address of each player (the one their Fitbit or Pixel Watch uses). Anyone not on the list is turned away.
7. **Client.** On Clients, press Create client. Type: **Web application**. Authorised JavaScript origins:
   - `https://cvree.github.io`
   - `http://localhost:4173` (only to try it on your own computer; open the preview as `localhost`, not `127.0.0.1`)

   The origin has no path and no slash at the end. Leave redirect URIs empty.
8. **Put the id in the site.** Copy the **client ID** (it ends in `.apps.googleusercontent.com`) into `GOOGLE_CLIENT_ID` in `site/ready/config.js` and publish. The id is public by design. Google also shows a **client secret**: never put it in the site or the repo. The page does not need it.
9. **Try it** with your own account: Ready > Connect > Go to Google. Google warns that the app is not verified. That is normal while testing.

## Limits

- **100 people** at most while the app is not verified. In production without verification it is 100 in total for the life of the project, and that count cannot be reset.
- **Testing mode:** a player's permission ends 7 days after they give it, so they agree again about once a week.
- **Every visit:** the sign-in lasts about an hour and is kept in memory only. Getting new nights later means pressing the button and going through the Google window again. Nights already saved stay.
- **More than 100 people** needs Google's app verification and a yearly outside security check (CASA). Google says about 2 to 6 weeks and roughly $500 to $4,500. Do not start that before the page has proved itself.
- Google's policy also says: tell people what is read right before asking (the page does), never sell the data or use it for ads, delete it when asked, and explain how (the Delete button).
- The 18 or over rule is ours. Google's health policy page does not name an age.

## If it fails

- `origin_mismatch` or `invalid_client`: the origin in step 7 is not exact, or the change is a few minutes old.
- `access_denied` at once: the address is not a test user.
- "Google did not allow this": the API is not enabled, or the account has no Fitbit or Google Health data.
