# Server change for the Boring360 community server (api.boring360.com)

File: `server-update.patch`. It replaces the earlier `server-email-and-visibility.patch`, which was
made on a commit that exists only in our copy. This one starts from the code Arwind sent on
17 December 2026 and changes only the `server/` folder.

## What it does

1. **Sign-in accepts only verified email addresses** (`POST /v1/auth/google`).
   The server matches accounts by email. Without this check, once email/password sign-in is on in
   Firebase, anyone could register another person's address and get into their account.
   Google accounts are always verified, so nothing changes for them.
2. **Public or private profiles.**
   - New column `users.profile_visibility`, `public` by default.
   - New route `PUT /v1/account/visibility` with `{"visibility": "public" | "private"}`.
   - `GET /v1/auth/me` returns `profile_visibility`.
   - Posts of a private profile are hidden from everyone but their author: feed, single post,
     comments, likes, share page `/p/:id` and its image. (Share images already opened can stay in a
     browser's cache for up to a day.)
3. **Pro requests from inside the app.**
   - New table `pro_requests`; its rows are deleted with the user's account.
   - New route `POST /v1/pro-requests` for signed-in users.
   - New route `GET /v1/admin/pro-requests` for the team, with the header `x-admin-token`.
     It stays off (404) until `ADMIN_TOKEN` (24 characters or more) is set in the server's `.env`.

## How to install it

Take a database backup first. Run these in the repository, then deploy the server the usual way:

```
git apply --check server-update.patch
git apply server-update.patch
cd server
npm ci
npm test
npm run migrate
npm run build
```

If the first command reports errors, the server code has changed since 17 December. Stop there and
send us the current `server/` folder (without `.env`); we will make a new patch.

Run the migration **before** starting the new version: the new feed query needs the new column.
The old version keeps working after the migration.

Set `ADMIN_TOKEN` in the server's `.env` to a long random value to read the Pro requests. Please do
not send it over chat.

## Order

1. Install this server change.
2. Only then turn on Email/Password in Firebase (project `boring360`, Authentication > Sign-in method).
