# Connect FIRSTCHAT to Supabase

The app uses Supabase Auth for email/password accounts and Postgres Realtime for private one-to-one messages.

1. Create a Supabase project at [supabase.com](https://supabase.com/).
2. In **Project Settings → API**, copy the **Project URL** and the **publishable key** (or legacy `anon` key). Never use or publish a `service_role` key.
3. In `supabase-config.js`, set those two public values:

   ```js
   window.FIRSTCHAT_CONFIG = {
     url: "https://YOUR-PROJECT.supabase.co",
     publishableKey: "YOUR-PUBLISHABLE-OR-ANON-KEY"
   };
   ```

4. Open the Supabase **SQL Editor**, paste in all of `supabase-schema.sql`, and run it. The script creates user profiles, direct conversations, message storage, row-level security policies, and the Realtime publication.
5. In **Authentication → URL Configuration**, set the site URL to `https://quintonutete0-netizen.github.io/FIRSTCHAT/` and add that same URL to the allowed redirect URLs.
6. In **Authentication → Providers**, keep Email enabled. Email confirmation is controlled by the Supabase project's email-auth settings.
7. Publish the updated app files to GitHub Pages. People can then create accounts with their email, verify/sign in, find another registered member by display name, and start a private chat.

Only the project URL and publishable/anon key belong in the static app. Database access is restricted by the included row-level security policies; never expose a service-role key.
