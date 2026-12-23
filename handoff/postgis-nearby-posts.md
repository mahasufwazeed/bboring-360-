# Server plan: exact post locations and "360°s near here" (PostGIS)

For whoever looks after the community server (api.boring360.com). **This is a plan, not a tested
patch:** the server code is not in this repository.

## Why

A post stores only the place text its author typed. Each phone looks that text up again to put the
post on the map, and "near me" only knows the posts that phone has already loaded. Storing the
position once, on the server, gives everyone the same pin and lets the server search all posts.

## 1. Database

Take a backup first. PostGIS must be available on the database server (Amazon RDS has it).

```sql
CREATE EXTENSION IF NOT EXISTS postgis;

ALTER TABLE community_posts
  ADD COLUMN IF NOT EXISTS location geography(Point, 4326),
  ADD COLUMN IF NOT EXISTS location_exact boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS community_posts_location_idx
  ON community_posts USING GIST (location);
```

`community_posts` is a guess at the table's name: check it in `server/src/schema.sql`.

## 2. Creating a post

`POST /v1/community/posts` accepts three optional fields next to `locationName`:

| Field | Meaning |
|---|---|
| `latitude`, `longitude` | Where the typed place is. Send both or neither; -90 to 90 and -180 to 180 |
| `locationExact` | `true` for a named spot, `false` when only the city is known |

Store them with `ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography`. Longitude comes first.

These describe **the place the author typed**, never the phone's own position.

## 3. Reading posts

- Add `latitude`, `longitude` and `location_exact` to every post in the feed (`null` for older posts):
  `ST_Y(location::geometry)` and `ST_X(location::geometry)`.
- New route `GET /v1/community/nearby?lat=&lon=&radius_km=&limit=`:

```sql
SELECT p.*, ST_Distance(p.location, here.point) AS metres
FROM community_posts p,
     (SELECT ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography AS point) here  -- $1 longitude, $2 latitude
WHERE ST_DWithin(p.location, here.point, $3)                                    -- $3 metres
ORDER BY p.location <-> here.point
LIMIT $4;
```

Limit `radius_km` to 500 and `limit` to 100. **Hide posts of private profiles here too**, with the same
rule as the feed.

## 4. Privacy

- The request carries where the user is or is looking. Do not store it, and keep `lat` and `lon` out of
  the request logs. The app should round them to two decimals (about 1 km).
- The privacy policy must mention locations before this goes live.

## 5. The app, after the server is live

1. `publishPanorama()` sends the position the publish sheet has already found (`usePlaceCheck`).
2. `groupPosts()` uses a post's own coordinates, and looks up the text only for older posts.
3. "Near me" asks the new route instead of sorting the loaded posts.
