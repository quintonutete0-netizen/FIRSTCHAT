# Connect FIRSTCHAT to Supabase

The app uses Supabase Auth for email/password accounts, Postgres Realtime for private one-to-one messages and call signaling, and a Supabase Edge Function for Web Push.

1. Create a Supabase project at [supabase.com](https://supabase.com/).
2. In **Project Settings → API**, copy the **Project URL** and the **publishable key** (or legacy `anon` key). Never use or publish a `service_role` key.
3. In `supabase-config.js`, set those two public values:

   ```js
   window.FIRSTCHAT_CONFIG = {
     url: "https://YOUR-PROJECT.supabase.co",
     publishableKey: "YOUR-PUBLISHABLE-OR-ANON-KEY"
   };
   ```

4. Open the Supabase **SQL Editor**, paste in `supabase-schema.sql`, and run it only if the original chat schema has not already been installed. It creates user profiles, direct conversations, message storage, row-level security policies, and the Realtime publication.
5. In **Authentication → URL Configuration**, set the site URL to `https://firstchat101.github.io/FIRSTCHAT/` and add that same URL to the allowed redirect URLs.
6. In **Authentication → Providers**, keep Email enabled. Email confirmation is controlled by the Supabase project's email-auth settings.
7. Publish the app files to GitHub Pages. People can then create accounts with their email, verify/sign in, find another registered member by display name, and start a private chat.

## Push alerts and calling

These are additive steps. Do not rerun or reset the original chat schema.

1. In the Supabase **SQL Editor**, run `supabase-push-calls.sql`. It adds private push subscription storage, participant-only call sessions/signaling, and Realtime publication entries.
2. Generate a VAPID public/private key pair. Put only the public key in `supabase-config.js` as `vapidPublicKey`. Keep the private key out of the repository and browser.
3. Set both VAPID values as Supabase function secrets, then deploy the sender function:

   ```powershell
   supabase secrets set VAPID_PUBLIC_KEY="YOUR_PUBLIC_KEY" VAPID_PRIVATE_KEY="YOUR_PRIVATE_KEY" --project-ref blnovldsdxymaqthsvmf
   supabase functions deploy send-push --project-ref blnovldsdxymaqthsvmf
   ```

   The function uses Supabase's server-provided URL, anon key, and service-role key. Never copy a service-role key into the static app.
4. Publish the updated static app files. Signed-in users enable alerts with the bell button; FIRSTCHAT uses generic lock-screen text rather than exposing message contents. On iPhone/iPad, first add the site to the Home Screen, open that installed app, then allow notifications.
5. Voice/video uses direct WebRTC with a public STUN endpoint for network discovery; audio/video is peer-to-peer rather than relayed. The STUN service can see connection metadata, not the encrypted call media. Some restrictive Wi-Fi/mobile networks still need a separately configured TURN relay, which this setup does not provide.

The Edge Function currently allows requests only from `https://firstchat101.github.io`. If the app's origin changes, update its CORS origin and app URL in `supabase/functions/send-push/index.ts`.
