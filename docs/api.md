# API Documentation

Machine-readable contract: [OpenAPI specification](openapi.yaml).

Base path:
- `/api`

Content type:
- PHP responses are JSON. Nginx redirects and errors (including some `413` and `429` responses) may not be JSON.

The API uses separate PHP entrypoints: `/api/auth/*` is handled by the shared
auth app, `/api/quiz/*` by the quiz app, `/api/media/*` by the shared media app,
`/api/musico/*` by Musico, `/api/mdb/*` by MDB,
and `/api/` by the readiness endpoint.
The PHP files are internal to Nginx and are not public API URLs.

## Public files

Signed-in users can upload any nonempty file of up to 24 MiB in **Media → Public
files**. Admins can upload files up to 1 GiB. Each account can store up to
1,000 files; storage is limited to 1 GiB for users and 10 GiB for admins. Upload with
`POST /api/media/files`, sending the raw file bytes and a percent-encoded
filename in `X-File-Name`. The response includes a `url` such as
`/files/0123456789abcdef0123456789abcdef/report.pdf`. Prefix it with the
server origin to share the link. `GET /api/media/files` lists your files, and
`DELETE /api/media/files/{id}` removes one. These management routes require a
browser session. Anyone can use the public URL without signing in; deleting a
file makes its URL unavailable. Images are displayed inline, while other file
types download as attachments.

## MDB databases

MDB uses the shared browser login. `GET /api/mdb/databases` lists databases
created by the signed-in account. `POST /api/mdb/databases` with
`{"name":"My database"}` creates one and returns its ID, name, and creation
time. Names are unique per account without regard to case. MDB stores an
app-local user linked to the shared auth user ID; each created database belongs
to that local user. A created database is a workspace record in the `mdb`
PostgreSQL database. Click it to edit its single table.
`GET /api/mdb/databases/{databaseId}` returns its columns, rows, and cell values.
The owner can rename it with `PATCH /api/mdb/databases/{databaseId}` and
`{"name":"New name"}`. Names stay unique per owner without regard to case.
Add a column with `POST /api/mdb/databases/{databaseId}/columns` and a name
plus `type`: `text`, `number`, `date`, `checkbox`, `select`, `multi_select`,
`relation`, `multi_relation`, or `image`. Select columns also need an `options` array
of unique strings. Relation columns need `relation_database_id` pointing to a
database owned by the same account. Add a row with
`POST /api/mdb/databases/{databaseId}/rows`.
Drag a column header's right edge to resize it. Widths are saved in pixels;
`PATCH /api/mdb/databases/{databaseId}/columns/{columnId}/width` accepts
`{"width":320}` with a range of 96 to 1200.
`GET /api/mdb/databases/{databaseId}?limit=100` returns the first 100 rows.
When `next_after` is a position string, pass it as `after` with `limit` to load
the next batch. A null `next_after` ends the sequence. Omitting `limit` returns
the full table. The editor loads rows in batches and enables row reordering
after all rows have arrived.
Relation and multi-relation columns may set `relation_display_column_id` to a
column ID in that related database. The chosen column supplies each linked
row's label without a row-number prefix. Empty values display as `—`. `null`
keeps automatic labels. Changing the display column does not change the linked
row IDs.
Save a cell with `PUT /api/mdb/databases/{databaseId}/rows/{rowId}/cells/{columnId}`
and `{"value":...}`. Text, number, date, and select values are strings;
checkbox values are booleans, multi-select values are arrays of option strings,
relation values are row IDs or `null`, and multi-relation values are arrays of
unique row IDs from the selected database. Image values are media image IDs or
`null`; only personal images owned by the account and published shared images
can be chosen. The editor shows thumbnails and lets users pick or upload an
image. Empty values clear cells. All routes
require the owner's browser session or an API token with the matching MDB scope.
An API token with `mdb:read` and read access to one of the owner's databases can
propose cell edits, row creations, or row deletions without `mdb:write`:
`POST /api/mdb/databases/{databaseId}/suggestions` with a title and 1–100
proposed items in total. Each cell change supplies `row_id`, `column_id`,
`before` (the current value, or `null` for an empty cell), `value` (the proposed
value), and `reason`. A `row_creations` item supplies `values` keyed by column
ID and a `reason`; at least one value must be non-null. A `row_deletions` item
supplies `row_id`, the current `before` values keyed by column ID, and a
`reason`. Values use the same types as cell writes. An optional
UUID `request_id` makes retries safe. The server rejects stale or invalid
changes and limits each database to 100 pending suggestions; the token cannot
accept its own proposal. In the database editor,
**Suggestions** shows the diff and the token name. The owner can accept or
decline the whole batch. Acceptance checks original cells, row snapshots, and
proposed columns again and applies the whole batch in one transaction, or
returns 409 if stale.
The owner can also use `GET /api/mdb/databases/{databaseId}/suggestions`,
`GET /api/mdb/databases/{databaseId}/suggestions/{suggestionId}`, and
`POST /api/mdb/databases/{databaseId}/suggestions/{suggestionId}/accept` or
`/decline` with a browser session.

```bash
curl -H "Authorization: Bearer $MDB_TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Correct movie title","changes":[{"row_id":42,"column_id":7,"before":"Old title","value":"Correct title","reason":"Corrected spelling"}]}' \
  https://YOUR_HOST/api/mdb/databases/3/suggestions

curl -H "Authorization: Bearer $MDB_TOKEN" -H 'Content-Type: application/json' \
  -d '{"title":"Add missing movie","row_creations":[{"values":{"7":"Movie title","8":"2024"},"reason":"Missing from the list"}]}' \
  https://YOUR_HOST/api/mdb/databases/3/suggestions
```

Drag row or column handles in the editor to change their order. The equivalent
API calls are `PUT /api/mdb/databases/{databaseId}/rows/order` and
`PUT /api/mdb/databases/{databaseId}/columns/order` with
`{"ids":[...all IDs in the desired order...]}`. Reordering preserves cell values.
Use a column header's sort button to cycle through ascending, descending, and
saved row order. Sorting changes only the current view. Row dragging is
available after all rows load and the saved order is shown.
The editor's **Search rows** field filters rows by cell text, choices, numbers,
dates, checkbox values, and displayed relation labels. Search and sorting can
be used together. Clearing the field restores all rows; searching does not
change saved data.
Click a column header to edit its name and settings with
`PATCH /api/mdb/databases/{databaseId}/columns/{columnId}`. Existing values
remain attached to the column ID. A populated column cannot change type or
related database. Options in use cannot be removed. To rename an option while
preserving cell values, send the new `options` array and
`"option_renames":[{"from":"Old","to":"New"}]` in the PATCH body.
Select and multi-select cells use the same option picker. Select cells allow
one choice or **No option**; both pickers let you add options before saving.
Use the edit icon beside an existing option in either picker to rename it.
Saving updates that option in every cell of the column.
Delete a column with `DELETE /api/mdb/databases/{databaseId}/columns/{columnId}`
or a row with `DELETE /api/mdb/databases/{databaseId}/rows/{rowId}`. Deletion
removes that item's cells and closes the gap in its position numbers. Deleting
a row clears single relations to it and removes it from multi-relations. If a
deleted column supplied relation labels, those relations use automatic labels.
Before deleting a row, `GET /api/mdb/databases/{databaseId}/rows/{rowId}/usage`
returns every relation cell in the account that references it, with the
database name, row position, and column name. The editor shows these locations
in its deletion confirmation dialog.
Relation and multi-relation cells use the same related-row picker. A relation
allows one row or **No row**; a multi-relation allows several rows. Both include
an add-row placeholder. Enter values to create rows in the related database
and select them. The app uses the relation's display column when it is text,
number, date, or select;
otherwise it uses the first suitable column or offers blank rows. The API
creates up to 100 rows atomically with
`POST /api/mdb/databases/{databaseId}/rows/batch` and
`{"column_id":123,"values":["First","Second"]}`. Use a null `column_id`
and null values for blank rows.
To import CSV into an open database, use the **Import CSV** button. The first
row supplies column names. Existing columns match by name without regard to
case; missing columns are created. Number, date, and checkbox types are
suggested when unambiguous. The app lets you review types for new columns.
**Export CSV** downloads all rows in saved order, regardless of the current
search or sort. Relation cells use their displayed labels. CSV is a flat data
export; it does not carry MDB column types, relation IDs, or select settings.
Importing that CSV may require choosing column types and relation lookup
columns again. Image IDs in exported CSV are informational; CSV import does not
restore image cells.
`POST /api/mdb/databases/{databaseId}/import/preview` accepts a multipart
`file` and returns column suggestions without changing data. Then
`POST /api/mdb/databases/{databaseId}/import` accepts the same file and a
`types` form field containing a JSON object of chosen types keyed by column
name. For each relation or multi-relation column, also send a `relations` JSON
object keyed by CSV column name with `database_id` and `lookup_column_id`.
Existing relations keep their related database; new relations use the selected
one and show values from the lookup column. Import searches for an exact value
in that column. If none exists, it creates a related row with that value. If
multiple related rows match, the import fails so it cannot choose the wrong
row. Multi-relation CSV cells contain comma-separated values. Lookup columns
may be text, number, date, or select. Import adds new select options, appends
rows not already present by their imported values, and rolls back the whole
import if any value is invalid.
Multi-select cells use comma-separated option names. CSV files may use comma,
semicolon, or tab separators; the file limit is 8 MiB, 100 columns, and
10,000 nonempty rows, with at most 100,000 cells.

## Mobile login

Android clients can call `POST /api/auth/mobile/login` with `email`,
`password`, and optional `device_name`. A verified, approved account receives
an access token (`mat_...`, valid for 15 minutes) and refresh token (`mrt_...`,
valid for 30 days). The response also contains the user and durations in
seconds. Store the refresh token in Android's protected credential storage;
send only the access token as `Authorization: Bearer <access_token>` to
`/api/musico/*`, `GET /api/auth/me`, or image reads. To upload album artwork,
`POST /api/media/images` with the image bytes as `application/octet-stream`
and a percent-encoded filename in `X-Image-Name`. The response returns an
image `id`; send it as `art_image_id` in a versioned Musico track edit.
Mobile tokens cannot publish or manage shared media.

Call `POST /api/auth/mobile/refresh` with `{"refresh_token":"mrt_..."}`
before access expiry or after a 401. It returns a new access token **and** a
new refresh token. Replace both stored tokens together; the previous pair
stops working for normal requests immediately. If the response is lost, retry
the same old refresh token within 60 seconds: the server returns the same new
pair with its remaining lifetimes. A later successful refresh or logout closes
that retry window. If refresh returns 401, prompt for login again.
Call `POST /api/auth/mobile/logout` with the current refresh token to revoke
that device's session, even if its access token expired. Logout is repeatable.
Password changes, account deletion, and account deactivation invalidate both
tokens. These endpoints do not use browser cookies.

`PUT /api/musico/me` requires an approved session. It creates the app-local
Musico user on first use and returns `{ "id": ..., "auth_user_id": ... }`.
Musico stores its users in its own database, linked by `auth_user_id` to the
shared auth account. Repeated requests return the same Musico user ID.

## Musico library

Musico routes require an approved browser session, mobile access token, or API
token with the matching Musico scope. Audio files live
in the shared `media` database and appear under **Media → Audio**. A Musico song
stores its own metadata and the `media_audio_id` of its audio file. Filename,
format, size, and SHA-256 are read from Media when returning a song. Playlists
reference songs, so a song can belong to several playlists. Deleting a song
removes its playlist memberships but keeps its Media audio file. A Media audio
file can be deleted once no Musico song references it.

- `GET /api/media/audio` lists the account's audio files and storage usage.
  Each listed file includes `musico_song_ids`, which is empty when it can be deleted.
  `POST /api/media/audio` accepts raw audio bytes with `X-Audio-Name` set to the
  URL-encoded filename. `GET /api/media/audio/{audioId}` streams the file and
  supports byte ranges. `DELETE` returns `409` if a Musico song uses the file.
  Identical bytes are stored once per account.
- `POST /api/musico/tracks/from-media` with `{ "media_audio_id": 123 }` creates
  a song from an already uploaded Media file, or returns the existing song.

- `GET /api/musico/tracks` lists your tracks. `POST /api/musico/tracks` accepts
  `multipart/form-data` with a `file` field and optional title, artist, album,
  genre, year, and track number. The web uploader reads embedded tags where
  available and sends them with the file.
  Accepted formats are MP3, Ogg, WAV, FLAC, and M4A. The maximum is 24 MiB per
  file and 6 GiB per account.
- Each track returns `content_sha256`, the SHA-256 hash of the uploaded audio
  bytes. Clients can compute the same hash for a local file to match it to a
  server track. Uploading the same bytes again for the same account returns
  `200` with the existing track ID and leaves its metadata unchanged; a new
  file returns `201`. The hash identifies identical files, while `id` remains
  the identifier for playlists and track API routes.
- For retryable uploads, send `Idempotency-Key: <UUID>` with `POST /api/musico/tracks`.
  Generate one UUID per intended upload and reuse it with the same file,
  filename, and metadata after a timeout or lost response. A repeated request
  returns `200` with the existing track, even if its metadata was edited later.
  Reusing a key for different input returns `409`; retrying after that track
  was deleted also returns `409`. Keys are scoped to the account and retained
  for 30 days. Uploads without a key still deduplicate identical audio bytes.
- The track list also returns `usage.bytes` and `limits.bytes` /
  `limits.per_file_bytes` for the web storage meter. Usage counts Media audio
  files, including files not currently attached to a Musico song. Tracks include album,
  genre, year, track number, rating, play count, listening time, and saved
  `analysis` (or `null` before a song is analyzed).
- Track and playlist responses include a `version` for edits. Track responses
  also include `stats_version` for listening totals. To edit or delete a track,
  save analysis, rename or delete a playlist, or change playlist membership,
  send the latest version as `If-Match: "v3"` (using its actual number). To
  restore listening totals, send `If-Match: "s3"` using `stats_version`.
  Missing headers return `428`; stale versions return `412` with
  `current_version`. Fetch the current track or playlist and resolve the
  conflict before retrying. A successful edit increments its version.
  Recording a listen increments only `stats_version`, so playback does not
  conflict with metadata edits. Deleting a track also increments the version
  of every playlist it leaves.
- `PATCH /api/musico/tracks/{trackId}` updates title, artist, album, genre,
  year, track number, rating, and an optional `art_image_id` from the user's
  media library or shared media. Image usage checks include Musico album art.
  `POST /api/musico/tracks/{trackId}/listen`
  records a play (`started: true`) or up to 60 seconds of listening time
  (`milliseconds`). `POST /api/musico/tracks/{trackId}/restore-stats` restores
  exported play and listening totals. Both statistic routes require a fresh
  `Idempotency-Key: <UUID>` for each intended update. Reuse the same key,
  body, track ID, and `If-Match` (for restore) when retrying. A replay returns
  the original totals without applying the update again. Reusing a key for a
  different statistic request returns `409`; missing keys return `428`.
  Statistic request receipts are kept until the account is deleted, so a
  delayed offline retry cannot add listening time twice. All three routes
  require ownership.
- `PUT /api/musico/tracks/{trackId}/analysis` saves measured duration (ms),
  bit rate (bps), sample rate (Hz), bit depth, channels, codec, estimated BPM
  and key, and peak, average, and dynamic-range levels (dB). It replaces the
  full analysis; any unavailable value is sent as `null`. The web song-details
  view saves these values when Analyze audio is pressed and shows them on later
  visits without reprocessing the file. Each measurement is stored in its own
  column in the Musico `track` table.
- `GET /api/musico/tracks/{trackId}/file` streams audio and accepts a single
  byte range in the `Range` header. `DELETE /api/musico/tracks/{trackId}` deletes
  the track and removes its playlist memberships.
- `GET /api/musico/playlists` lists playlists; `POST` with `{ "name": "Favorites" }`
  creates one. Send a new UUID in `Idempotency-Key` and reuse it when retrying
  a lost response. The retry returns HTTP 200 and the original playlist ID;
  reusing the key with a different name or after deleting the playlist returns
  HTTP 409. `GET /api/musico/playlists/{playlistId}` returns the playlist
  and its ordered tracks. `PATCH` with a `name` renames it; `DELETE` removes it.
- `POST /api/musico/playlists/{playlistId}/tracks` with `{ "track_id": 123 }`
  adds an owned track. The same track can appear in multiple playlists, once
  per playlist. `DELETE /api/musico/playlists/{playlistId}/tracks/{trackId}`
  removes it from that playlist only. `PUT /api/musico/playlists/{playlistId}/tracks`
  with `{ "track_ids": [123, 456] }` replaces the ordered membership in one
  transaction. Send the current playlist version in `If-Match`. If a response
  is lost, fetch the playlist before retrying; matching membership means the
  replacement already succeeded.

### Musico change feed

`GET /api/musico/changes` returns a consistent initial snapshot:
`{ "cursor": "42.550e8400-e29b-41d4-a716-446655440000", "tracks": [...], "playlists": [...] }`. Each playlist has
`track_ids` in playback order. Save the cursor after applying the snapshot.
Audio bytes are not in the snapshot; download them from each track's `/file`
route when needed.

Afterwards call `GET /api/musico/changes?after=<saved-cursor>&limit=100`.
The response is `{ "changes": [...], "next_cursor": "57.550e8400-e29b-41d4-a716-446655440001", "has_more": false }`. Each change
contains its own `cursor`, `resource` (`track` or `playlist`), `id`, `action`
(`upsert` or `delete`), and `created`. Fetch an upserted track with
`GET /api/musico/tracks/{trackId}` or an upserted playlist with
`GET /api/musico/playlists/{playlistId}`. Delete entries are tombstones. A
track deletion also emits playlist upserts for playlists from which it was
removed. If an upserted object returns `404` while processing the feed, a later
change deleted it; remove that local object and continue. Apply a page before
saving `next_cursor`; repeat while `has_more` is true. The default page size is
100, and the maximum is 200. A duplicate audio
upload emits no change because it leaves the library unchanged.
Treat cursors as opaque strings; an empty history uses `"0"`. If an incremental
request returns `409` with `reset_required: true`, the saved cursor no longer
matches the server's change history (for example, after a database restore).
Fetch a new snapshot, reconcile it with local state, and save its cursor only
after that reconciliation succeeds. Do not advance or reuse the rejected cursor.

The web Stats page exports and imports version 1 JSON containing metadata,
listening statistics, and playlist membership. Audio bytes are not included;
upload matching audio files before importing.

## API tokens

Every signed-in user can create and revoke API tokens from **Home → API tokens**
or through `GET`/`POST /api/auth/tokens` and `DELETE /api/auth/tokens/{tokenId}`
using a browser session. Each token creates a separate service account named
after the token. The token secret is returned once; the server stores its SHA-256
hash. A token has a 1–365 day expiry or no expiry, and one or more scopes:

| Scope | Allowed requests |
| --- | --- |
| `quiz:read` | GET requests under `/api/quiz/`, except image aliases |
| `quiz:write` | Mutating requests under `/api/quiz/`, except image aliases |
| `musico:read` | GET requests under `/api/musico/` |
| `musico:write` | Mutating requests under `/api/musico/` |
| `mdb:read` | GET requests under `/api/mdb/` |
| `mdb:write` | Mutating requests under `/api/mdb/` |
| `media:read` | GET requests under `/api/media/` and `/api/quiz/images`, plus POST `/api/media/thumbnails` and `/api/media/images/usage` |
| `media:write` | Mutating requests under `/api/media/` and `/api/quiz/images` |

Send the token as `Authorization: Bearer sat_...`. A valid token can also read
`GET /api/auth/me`, which returns the service account name and token ID. Token
actions are recorded under that service account; the last 100 successful
requests, including image reads, can be viewed in Home → API tokens or with
`GET /api/auth/tokens/{tokenId}/activity`. Tokens cannot access auth management,
backups, or admin-only media actions. A malformed or revoked bearer token is
rejected even when the request also carries a valid session cookie. Deleting
the human owner blocks and removes its service accounts and tokens.

By default, a service account sees only its own resources and public quizzes.
Use the same `access` format for Quiz quizzes, Musico playlists, and MDB
databases. Each app accepts `{"all":"read","resources":[]}` or
`{"all":"edit","resources":[]}` for every current and future resource. For
individual resources, use
`{"all":"none","resources":[{"id":123,"permission":"read"},{"id":456,"permission":"edit"}]}`.
Selected IDs must belong to the token creator. A read grant automatically adds
the app's `:read` scope; an edit grant adds both `:read` and `:write`. Omit an app
from `access` to give it no creator-data grant. `GET /api/auth/token-capabilities`
returns the available apps, scopes, and selectable resource IDs. Change grants
with `PATCH /api/auth/tokens/{tokenId}/access`; newly required scopes are added
to the token, while existing scopes remain available for its service account.
Set `expires_in_days` to
`null` for no expiry.

Selected Musico playlists also expose their songs. Editing a song changes it
in every playlist that contains it. A token cannot add an ungranted song to a
selected playlist. The Musico change feed requires an all-playlist grant;
use the list endpoints for selected playlists. Musico audio requests under
`/api/media/audio` follow the playlist grant and require the matching media
scope. To upload an image into the creator's media library, use
`POST /api/media/images?for=musico&resource_id=123` for a selected playlist
or `?for=mdb&resource_id=456` for a selected database, with edit and
`media:write` access. Omit `resource_id` for an all-resource edit grant.
Images referenced by an accessible song or MDB cell can be fetched with
`media:read`. A token cannot attach an unrelated personal image by guessing
its ID. Quiz edit grants cannot delete creator-owned quizzes.

Example for a signed-in user whose session is saved in a cookie jar:

```bash
curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"name":"Quiz automation","access":{"quiz":{"all":"read","resources":[]}},"expires_in_days":30}' \
  https://YOUR_HOST/api/auth/tokens
```

Keep the returned token in a secret store. Use a separate token for each bot so
it can be revoked without affecting others.

## Quiz library

Quiz app routes use `/api/quiz/`; shared account routes use `/api/auth/`.

These routes require the `softerr_session` cookie from a successful login or an
API token with the matching scope. The quiz app sends its cookie automatically
on same-origin requests. Account identities
live in the shared `auth` database. The `quiz` database has its own `user`
table, whose `auth_user_id` maps to the shared account. Each quiz has a foreign
key to its local user. The API creates the local user on the first quiz create.

- `GET /api/quiz/quizzes` returns `{ "quizzes": [...] }`, newest first. Each quiz has
  `id`, `name`, `description`, `created`, `is_public`, and `play_count` fields. `play_count`
  counts attempts started, including an unfinished attempt; resuming it does
  not add another play. Plays by all users count.
- `GET /api/quiz/explore` returns up to 50 public quizzes, newest first, with
  `next_before` for the next page. Pass `?before=<id>` to continue.
- `GET /api/quiz/quizzes/{quizId}` returns an owned or public quiz. Players can
  also load a quiz they attempted before it became private. Inaccessible quizzes return `404`.
- `POST /api/quiz/quizzes` with `{ "name": "Geography" }` creates a quiz and returns
  the quiz with HTTP `201`. The name is trimmed and must be 1–100 bytes. Optional
  `description` is trimmed and limited to 1000 bytes. The request body must be
  at most 4096 bytes. An account may have 100 quizzes; further creation returns `409`.
  Optional `time_limit_seconds` sets a whole quiz limit from 1 to 86400 seconds;
  `null` means no limit. The clock starts when the attempt is created.
  `allow_go_back` defaults to `true`; set it to `false` to prevent returning to
  earlier questions during an attempt. The setting is copied into each attempt.
  `is_public` defaults to `false`. Set it to `true` to show the quiz in Explore
  and let other signed-in users play it.
  `randomize_answers` defaults to `false`. When enabled, each attempt shuffles
  choice options, match keyword rows, and category labels. The order is stable
  when an attempt is resumed. Match definitions, ordering items, category items,
  and blank image choices are always shuffled to avoid exposing their answers.
- `POST /api/quiz/quizzes/import` accepts version 1 quiz JSON or ZIP and creates
  a new quiz with its questions in order. The request is limited to 48 MiB and
  100 questions. Send JSON as `application/json` or ZIP bytes as
  `application/octet-stream` (also accepts `application/zip`). The import
  validates questions and images before writing, and a failed quiz commit
  removes newly imported personal images. An interrupted import is recorded
  durably and recovered by the server timer; images already in a personal or
  shared library are never removed by recovery. It returns the new quiz with
  HTTP `201`; a full library returns `409`.
- `GET /api/quiz/quizzes/{quizId}/export.zip` downloads an owned quiz as ZIP.
  The archive contains `quiz.json` and used images under `images/{imageId}/`
  with their original filenames.
- `PATCH /api/quiz/quizzes/{quizId}` updates an owned quiz and returns it. `name`
  is required; omitted optional fields, including `is_public`, retain their values. A
  missing or other account's quiz returns `404`.
- `DELETE /api/quiz/quizzes/{quizId}` deletes an owned quiz and returns `204` with
  no body. Its questions are deleted too. A missing or other account's quiz returns `404`.
- `GET /api/quiz/quizzes/{quizId}/questions` returns the editor’s `questions` in saved order
  and `answer_banks` for this quiz. JSON and ZIP exports include both.
- `PUT /api/quiz/quizzes/{quizId}/answer-banks/{bankId}` creates or replaces a
  bank with a `name` (up to 100 bytes) and 2–100 text answers, such as
  `{"name":"Colors","answers":[{"id":"r","text":"Red"},{"id":"b","text":"Blue"}]}`.
  Bank and answer IDs are stable strings of 1–64 letters, digits, underscores,
  or hyphens. Each answer allows 150 bytes. A quiz can hold up to 100 banks.
- One-choice and multiple-choice questions can use
  `{"answer_bank_id":"colors","correct_answer_ids":["r"]}` as their config.
  Add `"incorrect_answer_ids":["b"]` to show only those incorrect answers.
  Omitting this field includes every incorrect answer, including future additions
  to the bank. Correct and incorrect IDs must be distinct and the question must
  display at least two options. The editor’s random picker saves an explicit
  selection for that question.
  Bank edits update the choices for every linked question. Existing attempts keep
  their original choices. Removing an answer marked correct by a linked question
  returns `409`.
- `DELETE /api/quiz/quizzes/{quizId}/answer-banks/{bankId}` removes an unused
  bank. A linked bank returns `409`. Both bank operations return `answer_banks`
  on success.
- `POST /api/quiz/quizzes/{quizId}/questions` adds a question and returns it with
  HTTP `201`. Each quiz may have 100 questions; further creation returns `409`.
- `PATCH /api/quiz/quizzes/{quizId}/questions/{questionId}` replaces a question's
  prompt, template, and config and returns the updated question.
  Optional `time_limit_seconds` sets a question limit from 1 to 86400 seconds;
  `null` removes it. The clock starts on first opening and keeps running after a reload.
- `POST /api/quiz/quizzes/{quizId}/attempts/{attemptId}/questions/{questionId}/start`
  starts that appearance's question clock once and returns the attempt with its
  deadline. A second call keeps the same deadline. Late answer writes return `409`.
  The attempt's `deadline_ms` and each question's `deadline_ms` are Unix milliseconds;
  `server_time_ms` helps clients display accurate countdowns. A whole quiz timeout
  completes the attempt and preserves answers already saved.
  When `allow_go_back` is false, start each question before saving its answer.
  Reopening an earlier question or replacing its answer after moving forward returns `409`.
- `PUT /api/quiz/quizzes/{quizId}/attempts/{attemptId}/questions/{questionId}/time`
  with `{ "time_spent_ms": 12500 }` saves cumulative time spent viewing a reached
  question appearance. Older or repeated values cannot reduce the stored time.
  Each attempt question includes `time_spent_ms`, including in the review response.
  The web app counts time while its tab is visible and focused, sends periodic
  updates, and flushes on navigation. This client-reported value is informational.
- `POST /api/quiz/quizzes/{quizId}/attempts` starts or resumes an attempt. Active
  responses include only reached questions. `question_count` gives the fixed
  total, and `score` is `null` until completion. Question `config` contains
  only play data, with answer keys removed and match, ordering, and category
  items shuffled by the server. A completed attempt includes a server-calculated
  `score`. Full answer configurations appear as `solution` only if the quiz's
  `show_correct_answers` setting allows them.
- `POST /api/quiz/quizzes/{quizId}/attempts/{attemptId}/next` with
  `{ "after": questionId }` reveals the next question. In Until finish mode it
  also creates the next appearance. Retrying the same request is safe.
- `POST /api/quiz/quizzes/{quizId}/attempts/{attemptId}/questions/{questionId}/reveal`
  returns the answer for a reached Show answer question and records the reveal.
- `PUT /api/quiz/quizzes/{quizId}/questions/order` accepts
  `{ "question_ids": [3, 2, 1] }` and returns the same object. Include every
  question ID exactly once. Unknown, missing, or stale IDs return `409`.
- `DELETE /api/quiz/quizzes/{quizId}/questions/{questionId}` returns `204` with no body.
  Question endpoints return `404` for quizzes or questions owned by another account.
- `GET /api/media/images` lists reusable shared and personal images by filename
  (case-insensitive) within each group. `scope` is `shared` or `personal`.
  `is_album_art` identifies Musico artwork. On uploads and Commons imports,
  `?kind=album_art` marks a new personal image as artwork. Musico mobile and
  `for=musico` uploads are marked automatically. Older personal images with
  unknown origin count as artwork when linked to one of the user's tracks.
  Image metadata includes pixel `width` and `height` and stored `size_bytes`.
  Usage (`count` and `bytes`) and limits (`count`, `bytes`, and
  `per_image_bytes`) apply to personal images only.
- `GET /api/media/my-images` lists only the signed-in user's personal images.
  Published images appear in the shared library instead of My uploads.
- `GET /api/media/shared-images` lists every shared image, including its
  `group_id` (`null` for ungrouped images). The Home Media page shows groups as
  folders and opens a folder to show its images.
- Admins can upload images directly into the ungrouped shared library with
  `POST /api/media/shared-images`, or into a folder with
  `POST /api/media/groups/{groupId}/images`. Use the same raw image body and
  `X-Image-Name` header as personal uploads. Shared uploads do not use personal
  storage. Reuploading identical bytes to the same destination returns the
  existing image with HTTP `200`; an existing shared image in another folder
  returns `409` so the upload cannot move it unexpectedly.
- `GET /api/media/groups` lists shared folders with image counts and a cover
  image ID. Any authenticated user can browse them.
- Admins can create a folder with `POST /api/media/groups` and
  `{ "name": "Nature" }`, rename it with `PATCH /api/media/groups/{groupId}`
  and the same body, or delete it with `DELETE /api/media/groups/{groupId}`.
  Names are unique without regard to case and limited to 100 UTF-8 bytes.
  Deleting a folder leaves its images in the ungrouped area.
- Admins can move any shared image with
  `PATCH /api/media/images/{imageId}/group` and
  `{ "group_id": 12 }`. Send `null` to ungroup it. Image IDs and quiz references
  do not change when images move.
- `POST /api/media/images` accepts raw PNG, JPEG, WebP, AVIF, GIF, or SVG bytes and returns image
  metadata with HTTP `201`. Each image is limited to 6 MiB and 4096 pixels per
  side. Send the original filename in the required `X-Image-Name` header, encoded
  with `encodeURIComponent` or equivalent. Names may be up to 255 UTF-8 bytes and
  cannot contain path separators or control characters. Personal storage is limited
  to 1024 images and 256 MiB across apps. Uploading identical bytes again returns
  an existing personal or shared image ID and its first uploaded name. A shared
  match does not consume personal storage.
  SVG uploads retain their original bytes and MIME type, including when served as thumbnails.
  An SVG `viewBox` describes scalable coordinates, so its values do not count as pixel dimensions.
- `POST /api/media/images/{imageId}/publish` requires an admin session and an
  image in that admin's personal library. It makes the image available to all
  authenticated users while keeping its ID and original uploader. The image
  stops counting toward personal storage. It returns `409` if its bytes are
  already shared.
- `GET /api/media/images/{imageId}` returns original bytes to the owner or any
  authenticated user for a shared image.
- `GET /api/media/images/{imageId}/thumbnail` uses the same access rules and
  returns a preview of at most 320 pixels per side. Small images may be served
  unchanged. The preview is generated when uploaded; existing images receive
  one on their first thumbnail request.
- `POST /api/media/thumbnails` with `{ "image_ids": [12, 13] }` returns up to 32
  personal or shared thumbnails as base64 data in one response. IDs outside
  the caller's media library are omitted.
- `POST /api/media/images/usage` with `{ "image_ids": [12, 13] }` lists every
  current question and saved attempt that references the selected images.
- `DELETE /api/media/images/{imageId}` deletes an owned personal image or, for
  admins, a shared image. It returns `204` if unused, or `409` if any current
  question, saved attempt, song, or MDB image cell still references it. After reviewing the usage,
  `DELETE /api/media/images/{imageId}?force=1` deletes it even when referenced.
  Those quizzes and attempts retain the image ID and show a missing-image icon.

The legacy `/api/quiz/images` routes continue to serve the same media library
for clients deployed before this change. New clients should use `/api/media/images`.

The quiz editor's **Export JSON** button downloads the saved quiz as a portable
document with `format: "softerr-quiz"`, `version: 1`, `name`, `description`, and
an ordered `questions` array. Each question contains `template`, `prompt`, and
`config`. Used images appear once in the `images` array with their original name
and base64 data and are
relinked to the importing account or matched to a published shared image by
content. **Export ZIP** stores the same quiz data in
`quiz.json`, with each used image in a separate file referenced by the
manifest's `images` array. Its `name` field preserves the original filename;
image IDs keep archive paths unique. Save pending edits before exporting. The library's
**Import JSON/ZIP** button creates a new quiz; it does not replace an existing
quiz. Only version 1 exports are accepted.

Import accepts up to 4096 image entries within the 48 MiB request limit.
Published shared matches do not use personal image count or storage quota;
unmatched images are added to the user's personal library and do use it.

Question create and update bodies require `template`, `prompt`, and `config`.
The prompt is trimmed and limited to 500 bytes. Text inside `config` is trimmed.
Question create and update JSON requests are limited to 32768 bytes. Lists have
no fixed maximum row count; the request size and the 500-byte prompt bound them.
Each returned question has
`id`, `quiz_id`, `template`, `prompt`, `config`, and `created`.

| Template | `config` | Rule |
| --- | --- | --- |
| `multiple_choice` | `{"options":[{"text":"A","correct":true},{"text":"B","correct":false}]}` | At least 2 options; at least one correct. Users may select multiple answers. |
| `one_choice` | Same shape as `multiple_choice` | At least 2 options; exactly one correct. |
| `number` | `{"answer":"42.5"}` | Decimal number as a string, up to 64 bytes. |
| `short_answer` | `{"answer":"Paris"}` | Nonempty answer, up to 500 bytes. |
| `open` | `{"sample_answer":"Explain..."}` | Optional sample answer, up to 1000 bytes; free-form response. |
| `true_false` | `{"answer":true}` | Boolean answer. |
| `yes_no` | `{"answer":false}` | Boolean answer. |
| `show_answer` | `{"answer":"The answer"}` | Nonempty answer to reveal, up to 1000 bytes. |
| `no_answer` | `{}` | Question only. |
| `wheel` | `{"options":["Red","Blue","Green"]}` | At least 2 distinct text options, each up to 80 bytes. Players spin, keep the result, or eliminate it and spin again. The result is not graded. |
| `crossword` | `{"entries":[{"answer":"CAT","clue":"A small feline","row":0,"col":0,"direction":"across"},{"answer":"TAR","clue":"Dark road material","row":0,"col":2,"direction":"down"}]}` | 2 to 20 distinct answers of 2 to 20 Latin letters, each with a clue up to 200 bytes. The editor builds the grid automatically. API clients provide zero-based row and column positions with `across` or `down`; crossing letters must agree and the grid must fit within 60 by 60 cells. Players fill the cells and the question is automatically graded. |
| `match` | `{"pairs":[{"keyword":"France","definition":"Paris"},{"keyword":"Italy","definition":"Rome"}]}` | At least 2 pairs. |
| `labeled_diagram` | `{"diagram_image_id":12,"labels":[{"text":"Heart","x":42.5,"y":30},{"text":"Lung","x":65,"y":45}]}` | Diagram image and 2 to 30 distinct labels; point coordinates are percentages from 0 to 100. |
| `ordering` | `{"items":[{"text":"Wash"},{"text":"Cut"},{"text":"Cook"}]}` | At least 2 distinct items, listed in the correct order. |
| `fill_blanks` | `{"answers":[{"text":"Paris"},{"text":"Rome"}]}` | Put `{{1}}`, `{{2}}`, etc. in `prompt`, each exactly once. The answer array follows marker order; at least 1 blank. |
| `categorize` | `{"categories":[{"name":"Mammals","items":[{"text":"Dog"}]},{"name":"Birds","items":[{"text":"Eagle"}]}]}` | At least 2 distinct categories, each with at least 1 item; all items must be distinct. |

Any question may include `image_id` for the prompt and `answer_image_id` for
the answer in `config`. Choice options may include their own `image_id`.
Match pairs may include `keyword_image_id` and `definition_image_id`, categories
may include `name_image_id`, and labeled diagrams require `diagram_image_id`.
Ordering items, blank answers, and
category items are objects such as
`{"text":"Dog","image_id":12}`. A field with its own image may have empty
text. Image IDs must belong to the current account; the same ID may be used
in multiple fields and questions.
Crossword answers are saved as uppercase A–Z letters without spaces or punctuation.
The play presentation includes clue positions and answer lengths, but omits answer letters.
Crossword attempts save a `cells` object keyed by `"row,col"`, with one letter per filled cell.

Choice option text is limited to 150 bytes; match keywords and definitions
are limited to 150 bytes each and require text or an image. Ordering items
and blank answers are also limited to 150 bytes;
category names are limited to 100 bytes and category items to 150 bytes. The
order of choice options, match pairs, and ordering items follows their array
order in editor `config`. The play API uses a separate presentation that hides
answers until completion and permitted review.

Run **Setup PostgreSQL On Server** so the media image tables and grants exist,
then **Setup Nginx On Server** to install PHP ZIP support. Run **Deploy Apps On
Server** with `all` to publish the API and quiz app.

## 1. Health check

Endpoint:
- `GET /api/` (`/api` redirects to `/api/` through Nginx)

Success response:

```json
{
  "status": "ok",
  "message": "API is ready"
}
```

Errors:
- `405` with `{"error":"Method not allowed"}` for non-`GET` methods.
- `503` with `status: "unavailable"` when the verification URL, PostgreSQL connection, or required database schema is unavailable. Email transport delivery is handled by the background worker and is not checked here.

## 2. Signup

Endpoint:
- `POST /api/auth/signup`

Request body:

```json
{
  "username": "john",
  "password": "secret123",
  "email": "john@example.com"
}
```

Validation rules:
- `username`, `password`, `email` are required.
- `username` max length is `100` bytes after trimming.
- `password` max length is `1024` bytes.
- `email` must be a valid email format.
- `email` max length is `255` bytes after trimming and lowercasing.
- The signup request body must be at most `4096` bytes.
- Public signup requests are limited per client IP to 20 per minute, with a burst allowance of 20.
- `verified` is always controlled by backend (not accepted from user).

Timezone for verification email expiry is resolved automatically in this order:
1. `X-Timezone` request header (recommended, IANA timezone like `Europe/Vilnius`)
2. `Timezone` request header
3. `timezone` cookie
4. `timezone` field in request body (optional fallback)

If no client timezone is provided, email uses the token timestamp timezone as-is.

Success:
- `201 Created`

Example response:

```json
{
  "id": 1,
  "username": "john",
  "email": "john@example.com",
  "role": "user",
  "verified": false,
  "approved": false,
  "created": "2026-05-17 14:30:00",
  "verification_email_queued": true
}
```

`role` is assigned by the server. Signup always creates a `user`; the other
available roles are `mod` and `admin`. Clients cannot choose a role at signup.
`created` is a database timestamp without timezone information; clients should not treat it as UTC without an agreed timezone.

Side effects:
- Stores user in `public."user"`.
- Stores verification token in `public.user_token` (`type='verify'`).
- Queues a verification email in `public.verification_email_outbox` in the same transaction as the account and token.
- A background worker sends the email containing `/api/auth/verify?token=...&view=html`.

Common errors:
- `400 {"error":"Invalid JSON body"}`
- `400 {"error":"username, password and email are required"}`
- `400 {"error":"username must be at most 100 characters"}`
- `400 {"error":"password must be at most 1024 bytes"}`
- `400 {"error":"email must be at most 255 characters"}`
- `400 {"error":"email is invalid"}`
- `413` when the request body exceeds `4096` bytes
- `429` when the signup rate limit is exceeded
- `409 {"error":"username or email already exists"}`
- `500 {"error":"Database connection failed"}`
- `500 {"error":"DB_PASSWORD is not configured"}`
- `503 {"error":"Verification email is not configured"}` when `APP_BASE_URL` is missing or invalid

## 3. Resend verification email

Endpoint:
- `POST /api/auth/resend-verification`

Request body:

```json
{"email":"john@example.com"}
```

The email must be at most 255 bytes after trimming and lowercasing, and the request body must be at most 4096 bytes. Public resend requests are limited per client IP to 10 per minute, with a burst allowance of 10. Oversized email values return `400`, oversized bodies return `413`, and requests over the rate limit return `429`.

Returns `202 Accepted` with the same message whether the account exists, is already verified, or is eligible for another email. For an unverified account, a new request is allowed after one minute. A token with less than ten minutes remaining is replaced before queuing. The optional timezone inputs follow the signup rules above.
If `APP_BASE_URL` is missing or invalid, the endpoint returns `503` before accessing the database.

## 4. Verify account

Endpoint:
- `GET /api/auth/verify?token=<token>`

Token format:
- 64 hex characters.

Success:
- `200 OK`

Opening the email link shows an HTML page stating whether
verification succeeded or failed, with a link back to the home app. API clients
receive the JSON responses below; send `Accept: application/json` explicitly
when requesting JSON without the email link's `view=html` parameter. Both
formats use the same HTTP status codes, and the verification response is not
cached.

Example response:

```json
{
  "id": 1,
  "username": "john",
  "email": "john@example.com",
  "role": "user",
  "verified": true,
  "approved": false,
  "created": "2026-05-17 14:30:00"
}
```

Behavior:
- Validates token from `public.user_token`.
- Token must still be unexpired when the account lock is acquired.
- Locks the account, rechecks the token, then marks the user as verified and deletes all verification tokens in one transaction. A token removed by a concurrent resend or another verification request is rejected.
- Queues one approval notice for each active admin in the same transaction. The email worker delivers these notices; verification does not wait for SMTP.

Common errors:
- `400 {"error":"Invalid verification token"}`
- `400 {"error":"Verification token is invalid or expired"}`
- `500 {"error":"Failed to validate verification token"}`
- `500 {"error":"Failed to lock account for verification"}`
- `500 {"error":"Failed to verify account"}`
- `500 {"error":"Failed to finalize verification"}`

## 5. Login and sessions

`POST /api/auth/login` accepts JSON with `email` and `password`. Email is
trimmed and lowercased. Both fields must be strings and nonempty; email must
be valid and at most 255 bytes, password at most 1024 bytes, and the body at
most 4096 bytes. The account must have a verified email and admin approval. The endpoint returns
`200` with the same user fields as verification and sets a `softerr_session`
cookie. Wrong email or password returns `401` with the same error message;
correct credentials for an unverified or unapproved account return `403`. Invalid input
returns `400`. Nginx returns `429` when the per-IP limit of 10 requests per
minute plus a burst of 10 is exceeded.

The session cookie is `HttpOnly`, `SameSite=Strict`, scoped to `/api/`, and
`Secure` on HTTPS. It is a browser-session cookie; the server expires the
session after two hours of inactivity. Web clients on the same origin send
it automatically. `GET /api/auth/me` returns the verified account and its current role for the
current session or `401` if unauthenticated. `POST /api/auth/logout` ends the
session and returns `200` even when no session exists. Native clients must
store and resend the cookie. Quiz endpoints require the same session cookie.

### List users (admin)

`GET /api/auth/users` requires a verified session with the current `admin`
role. It returns `{ "users": [...] }`, ordered by ID. Each entry has the same
public fields as `/api/auth/me`: `id`, `username`, `email`, `role`, `verified`, `approved`,
and `created`, plus `deleting` to identify a blocked account awaiting cleanup.
Unverified accounts are included; passwords and tokens are not.
The response uses `Cache-Control: no-store`. A missing session returns `401`,
and a `user` or `mod` session returns `403`. Other methods return `405`.

`PATCH /api/auth/users/{userId}/role` accepts `{ "role": "mod" }` and returns
the updated user. The role must be `admin`, `mod`, or `user`. It requires an
admin session, and admins cannot change their own role (`409`). Invalid input
returns `400`, a missing target returns `404`, and a missing or non-admin
session returns `401` or `403`. Role changes take effect on the target user's
next authenticated request. Role changes require an approved, verified target.
The home Users table provides this control.

`POST /api/auth/users/{userId}/approve` approves a verified account and returns
the updated user. An unverified, already approved, or deleting account returns
`409`; a missing account returns `404`. Only an approved admin can call it.
The Users table shows an Approve button for verified accounts awaiting approval.

`DELETE /api/auth/users/{userId}` permanently removes another account, its
verification and reset tokens, and its quiz library. It requires an admin
session; admins cannot delete themselves (`409`). A missing target returns
`404`, and a missing or non-admin session returns `401` or `403`. Success
returns `204` with no body. The Users table asks for confirmation before
deleting. If quiz cleanup fails, the account remains blocked and visible to
admins; retry the same deletion to finish cleanup.

## 6. Password reset

`POST /api/auth/password-reset/request` accepts `{"email":"john@example.com"}`
and returns `202` with the same message for existing, unknown, unverified, and
recently requested accounts. A verified account can queue a reset email once
per ten minutes. Nginx also limits requests to 5 per minute per IP, plus a burst
of 5. The worker creates a 32-byte random token, stores only its SHA-256
digest, and emails a home app link valid for 30 minutes. A retry creates a new
token and invalidates the previous link.

`POST /api/auth/password-reset/confirm` accepts a JSON object with a 64-character
hex `token` and a new `password`. The password must be nonempty and at most
1024 bytes, matching signup. The endpoint returns `200` after changing the
password, consuming all reset tokens, and queuing a change notification in
one transaction. Invalid, expired, and used links return `400`. Nginx limits
requests to 10 per minute per IP, plus a burst of 10. Existing login sessions
become invalid because each session is tied to the password hash from login.
The user must log in again; confirmation does not create a session.

Both request bodies are limited to 4096 bytes. Home and quiz have a forgot-password
form and a reset form opened by the emailed link. The link carries its token
in the URL fragment so the initial page request does not send it to Nginx.

## 7. Email delivery behavior

The `verification_email_queued` response field confirms that the job was committed to PostgreSQL. It does not mean the mail transport accepted or delivered the message. The systemd email worker checks the outbox every minute. It claims each job for 15 minutes, then sends without holding a database transaction open. The delivery schedule and claim are stored separately, so a resend during an active delivery leaves that claim intact; the in-flight delivery can satisfy the resend. Failed deliveries remain queued and are retried after two minutes while the token is valid. If the worker stops during delivery, the claim expires and the job becomes available again. Delivery may happen more than once if the worker stops after SMTP accepts a message but before it deletes the outbox row.

The worker uses SMTP when `SMTP_HOST` is configured and PHP `mail()` otherwise. An SMTP failure does not fall back to `mail()`. Verification or token expiry removes obsolete queued jobs. The client can request another attempt with `POST /api/auth/resend-verification` after the one-minute cooldown.

Successful verification queues one approval notice per active admin in `public.approval_email_outbox`. The same worker sends those notices and retries failures after two minutes. Approval removes notices that have not yet been sent. The worker discards queued notices for recipients who are no longer active admins when it processes them.

Both PHP-FPM and the systemd email worker receive these runtime env vars:

- `DB_HOST` (default `127.0.0.1`)
- `DB_PORT` (default `5432`)
- `DB_NAME` (default `auth`)
- `DB_USER` (default `auth_api`)
- `DB_PASSWORD` (required)
- `APP_BASE_URL` (required HTTPS origin for verification links; loopback HTTP is allowed for local tests)

PHP-FPM also connects to the `quiz` and `media` databases with the same server,
role, and password. The email worker uses only `auth`.

Only the email worker receives the mail transport settings:

- `MAIL_FROM` (default `no-reply@localhost`)
- `SMTP_HOST` (optional, enables SMTP path)
- `SMTP_PORT` (optional, default `587`)
- `SMTP_ENCRYPTION` (optional: `tls`, `ssl`, `none`; default `tls`)
- `SMTP_USERNAME` (optional)
- `SMTP_PASSWORD` (required if `SMTP_USERNAME` is set)

## 8. Not found and method handling

Any unknown route under `/api`:
- `404 {"error":"Not found"}`

Known routes with wrong HTTP method:
- `405 {"error":"Method not allowed"}`

## 9. Automated endpoint tests

Check live responses against the OpenAPI specification from the host after
starting a local QEMU VM configured to send test mail to Mailpit:

```bash
bash scripts/qemu.sh start
bash scripts/test_openapi.sh
```

The public contract check covers readiness and logout. It avoids protected
routes, which would otherwise return only authentication errors, and email
routes, which can queue messages. The authenticated contract check creates
its test account directly in the local database, so it also queues no email.
Run the endpoint tests below with Mailpit for the full email flows. If the VM
uses a different HTTP port, set `API_TEST_BASE_URL` to its local origin.
Both contract checks require their selected operations to reach useful
responses; the endpoint tests cover token, email, and other stateful flows.
Set `OPENAPI_TEST_SEED` to replay a reported Schemathesis seed.

The runner workflow also runs `scripts/test_openapi_authenticated.sh`. It creates
an approved disposable admin account with a quiz attempt and image, verifies
that 21 protected operations return HTTP 200, then checks their responses with
Schemathesis. The fixture is removed when the check ends. To run this check
manually, use a provisioned local test server with Schemathesis, Python, `psql`,
and passwordless `sudo -u postgres` access; it should not be run against production.

Run against local QEMU VM:

```bash
bash scripts/qemu.sh test-api
```

Local/server run:

```bash
sudo API_TEST_BASE_URL='http://127.0.0.1' bash scripts/test_api.sh
```

Optional test env vars:
- `API_TEST_BASE_URL` (default `http://127.0.0.1`)
- `API_TEST_DB_NAME` (default `auth`)
- `API_TEST_DB_SUPERUSER` (default `postgres`)
- `API_TEST_REQUIRE_DB` (`1` or `0`, default `1`)
- `API_TEST_REQUIRE_EMAIL` (`1` or `0`, default `1` in both `qemu.sh test-api` and `scripts/test_api.sh`)
- `API_TEST_MAILPIT_URL` (Mailpit origin; required for the full password reset email and session test)

The test runner needs database access to `auth`, `quiz`, and `media`. It removes the accounts, quiz data, and media images created by each run when the tests finish, including after a test failure.

GitHub workflow:
- `.github/workflows/test-api-runner.yml` (`Test API On Runner`) runs the OpenAPI contract check and endpoint tests for API, spec, and test-script changes.
- `.github/workflows/test-api-qemu.yml` (`Test API In QEMU`) runs the endpoint tests in a VM when dispatched.

How to add a new endpoint test:
1. Add a new case file in `tests/api/cases/` (for example `40-account-profile.sh`).
2. Define one or more `test_*` functions using helpers from `tests/api/lib.sh`.
3. Register each test with `register_test_case test_function_name`.
4. Workflow/local runner will auto-discover and execute it.
