# Campus Pulse

https://dzambrano-dev.github.io/campus-pulse/

Campus Pulse is a location-based mobile application designed to provide students at university campuses with real-time updates into events, incidents, and activities around their campus.

The application combines a personalized feed, a real-time map, and a chat that allows users to communicate with each other about what's going on.

It's hosted through GitHub Pages and uses Cloudflare Workers as its backend.

---

## Features

- Personalized event feed
- Interactive map interface
- Location-based markers
- User-reported campus events
- Secure Microsoft authentication
- Chat system

---

## Project Goals

- Provide campus-wide situational awareness
- Encourage responsible community engagement
- Maintain secure student-only access
- Deliver a clean and intuitive user experience

---

## Disclaimer

Campus Pulse is a student-developed academic project created for educational purposes.

Event data displayed within the application is user-generated and does not always represent official university alerts or safety communications.

## Set up verified sign-in and event discussions

### Microsoft Entra

1. In tenant `d175679b-acd3-4644-be82-af041982977a`, register **Campus Pulse API** for accounts in that organizational directory only. The API registration needs no redirect URI or client secret.
2. Under **Expose an API**, set the Application ID URI to `api://<API_APP_ID>` and add the enabled delegated scope `access_as_user`. Set the API registration manifest property `api.requestedAccessTokenVersion` to `2`. [Microsoft Entra setup](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-configure-app-expose-web-apis) · [Access token versions](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens)
3. Open the existing SPA registration `7f6e2f9e-9c4a-4aab-88d0-e95ce724e9dc`. Under **API permissions**, add **Campus Pulse API → Delegated permissions → access_as_user** and grant consent as required by the tenant. Keep the existing delegated Microsoft Graph `User.Read` permission for profile photos. Under **Authentication → Single-page application**, retain `https://dzambrano-dev.github.io/campus-pulse/` and add `http://localhost:8788/` for the local demo.
4. Set `microsoftApiClientId` in `docs/js/login.js` and `MICROSOFT_API_CLIENT_ID` in `campus-pulse-worker/wrangler.jsonc` to the API registration's **Application (client) ID**.

### Local Worker and browser demo

From `campus-pulse-worker`, run the following with Node.js installed. Local Wrangler state starts empty. Use two accounts from the configured tenant and complete onboarding in separate browser profiles.

```sh
npm ci
npm test -- --run
npx wrangler d1 migrations apply DISCUSSIONS --local
npx wrangler dev --port 8787 --var FRONTEND_ORIGIN:http://localhost:8788
```

In another terminal from the same directory, serve the static files with `npx serve ../docs -l 8788`. Open `http://localhost:8788/` in both profiles. Using the same host name on both ports keeps the local session cookie same-site.

For a quick local demo, create two event records in local KV. These PowerShell commands write temporary seed files. Adjust the dates if needed.

```powershell
$firstEvent = Join-Path $env:TEMP 'campus-pulse-demo-first.json'
$secondEvent = Join-Path $env:TEMP 'campus-pulse-demo-second.json'
'{"title":"Campus Garden Tour","type":"social","datetime":"2027-02-12T17:00:00Z","location":"Campus Garden","description":"Meet at the entrance.","createdByUsername":"demohost"}' | Set-Content $firstEvent
'{"title":"Study Meetup","type":"academic","datetime":"2027-02-13T18:00:00Z","location":"Library","description":"Bring a topic to review.","createdByUsername":"demohost"}' | Set-Content $secondEvent
npx wrangler kv key put demo-first --binding EVENTS --local --path $firstEvent
npx wrangler kv key put demo-second --binding EVENTS --local --path $secondEvent
```

Open `http://localhost:8788/app.html#event/demo-first` and `http://localhost:8788/app.html#event/demo-second` after signing in.

### Cloudflare and existing profiles

1. When preparing the production rollout, run `npx wrangler d1 create campus-pulse-discussions` from `campus-pulse-worker`. Replace the placeholder `database_id` under the `DISCUSSIONS` binding in `wrangler.jsonc` with the returned ID. Run `npx wrangler d1 migrations apply DISCUSSIONS --remote` before deploying. [Wrangler D1 commands](https://developers.cloudflare.com/d1/wrangler-commands/)
2. Before rollout, have a tenant administrator verify the owner of each existing Campus Pulse profile and look up their Entra **Object ID** in the configured tenant. Look up the existing Campus Pulse user ID in the Worker `EMAILS` KV namespace using the legacy profile's normalized sign-in address. Confirm that the ID points to the intended profile in `USERS`. Insert the verified pair into D1, one row per existing profile.

   ```sql
   INSERT INTO legacy_microsoft_profiles (subject, user_id)
   VALUES ('<TENANT_ID>:<ENTRA_OBJECT_ID>', '<EXISTING_CAMPUS_PULSE_USER_ID>');
   ```

   Use lowercase Entra GUIDs. For a file containing reviewed rows, run `npx wrangler d1 execute DISCUSSIONS --remote --file ./profile-links.sql`. Use `--local` instead for local seed data. Keep that file out of source control. The link retains the original Campus Pulse ID, profile, role, interests and events. An unlinked sign-in that matches a legacy address receives a message to contact the administrator. Entra sign-in names can change or be reassigned, so the Worker uses the tenant and object IDs for account ownership. [Microsoft claims validation](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation)
3. Coordinate the Worker and GitHub Pages releases so the API ID and scope match. Old Campus Pulse sessions, including in-progress onboarding, require a fresh Microsoft sign-in.

### Demo walkthrough

1. Sign in with account A, open an event, and post a question from its Discussion section.
2. Open the same event in account B's browser profile and click **Refresh**. Show the username, timestamp, and message. Open the other event to show its separate discussion.
3. In a fresh minute, post five quick messages with one account and attempt a sixth. Show the limit message and retained draft. Use a separate signed-out browser profile to demonstrate that event access requires sign-in.

Check MFA separately in Entra. Ask the tenant administrator to review enabled Conditional Access policies and exclusions for the demo users and Campus Pulse API. Confirm the applicable policy and MFA result in the **Conditional Access** and **Authentication Details** tabs of a fresh sign-in log entry. [Microsoft Entra MFA reporting](https://learn.microsoft.com/en-us/entra/identity/authentication/howto-mfa-reporting)
