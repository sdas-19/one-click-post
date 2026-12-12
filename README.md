# one-click-post

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-1vlyfysi)

## Edge Function configuration

Set these Supabase Edge Function secrets:

- Meta (Facebook and Instagram): `META_APP_ID`, `META_APP_SECRET`
- YouTube: `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`
- Shared by the functions: `APP_URL` (the deployed frontend URL)

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided by Supabase in the
Edge Function environment. The frontend also needs `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` in its root `.env` file. Set `VITE_SUPABASE_URL` to
the project root URL (for example, `https://<project-ref>.supabase.co`), not
the REST endpoint ending in `/rest/v1`.

Add these callback URLs to the Meta app's valid OAuth redirect URI list:

- `https://<project-ref>.supabase.co/functions/v1/facebook-callback`
- `https://<project-ref>.supabase.co/functions/v1/instagram-callback`

The Meta app needs `pages_show_list`, `pages_read_engagement`, and
`pages_manage_posts` for Facebook Page posting, plus `instagram_basic` and
`instagram_content_publish` for Instagram.

Add `https://<project-ref>.supabase.co/functions/v1/youtube-callback` as a
redirect URI in the Google OAuth client.
