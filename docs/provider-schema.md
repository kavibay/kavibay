# Provider schema

**Generated — do not edit.** Written by `scripts/providerSchemaDoc.ts` from the
shipping providers under `extensions/*/provider.ts`; `providerSchemaDoc.assert.ts`
fails the build when this file and the code disagree.

What a query returns is the provider's own shape, not the vendor's JSON. That is
the point of the `result` column: a widget — including a generated one — reads
these fields and never learns how the upstream API nests things.

## Google Calendar

`kavibay.calendar/calendar` · `extensions/calendar/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `calendars` | The calendars available in your Google account | none | `list of { id: string, name: string, color: string?, primary: boolean }` | 60 min |
| `events` | Events in one Google Calendar for the visible month | `calendarId: string` (from `calendars`), `rangeStart: string`, `rangeEnd: string` | `list of { id: string, calendarId: string, title: string, start: string, end: string, allDay: boolean, color: string?, meetingUrl: string? }` | 5 min |

Actions: `createEvent` (write).

## Fitbit

`kavibay.fitbit/fitbit` · `extensions/fitbit/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `activityToday` | Today's steps, calories, distance and active minutes on Fitbit, or another day's with `date` | `date?: string` | `{ steps: number, caloriesOut: number, distance: number, floors: number, fairlyActiveMinutes: number, lightlyActiveMinutes: number, sedentaryMinutes: number, veryActiveMinutes: number, stepsGoal: number? }` | 15 min |
| `hrvHistory` | Nightly HRV (RMSSD in ms, overall and in deep sleep) on Fitbit for the last 53 weeks, oldest first; nights without a reading are left out | none | `list of { date: string, rmssd: number, deepRmssd: number? }` | 360 min |
| `nightSeries` | SpO2 (per minute) and HRV (per 5 minutes) through last night on Fitbit, or the night ending on `date` | `date?: string` | `{ spo2: list of { time: string, value: number }, hrv: list of { time: string, value: number }, needsReconnect: boolean }` | 60 min |
| `nightVitals` | Overnight vitals on Fitbit for last night (or the night ending on `date`): HRV, breathing rate (overall and per deep/light/REM stage), resting heart rate and SpO2 | `date?: string` | `{ hrv: number?, deepHrv: number?, breathingRate: number?, breathingDeep: number?, breathingLight: number?, breathingRem: number?, restingHeartRate: number?, spo2Avg: number?, spo2Min: number?, spo2Max: number?, needsReconnect: boolean }` | 60 min |
| `profile` | Your Fitbit profile name, member since date and average steps | none | `{ displayName: string, memberSince: string, avatarUrl: string, averageDailySteps: number }` | 60 min |
| `restingHeartRateHistory` | Daily resting heart rate (bpm) on Fitbit for the last 53 weeks, oldest first; days without a reading are left out | none | `list of { date: string, bpm: number }` | 360 min |
| `sleepHeartRate` | Per-minute heart rate on Fitbit between a sleep's start and end time (pass startTime and endTime from sleepToday) | `start: string`, `end: string` | `list of { time: string, bpm: number }` | 60 min |
| `sleepHistory` | Your nights on Fitbit for the last 53 weeks, oldest first: duration, time in bed, efficiency, bed and wake time, stage minutes; nights without a log are left out | none | `list of { date: string, minutesAsleep: number, timeInBed: number, efficiency: number?, startTime: string?, endTime: string?, deepMinutes: number?, lightMinutes: number?, remMinutes: number?, wakeMinutes: number? }` | 360 min |
| `sleepToday` | Last night's sleep on Fitbit (or the night ending on `date`): total, time in bed, efficiency, fell-asleep and woke-up time, deep/light/REM/wake minutes, and the stage timeline through the night | `date?: string` | `{ minutesAsleep: number, timeInBed: number, efficiency: number?, startTime: string?, endTime: string?, records: number, deepMinutes: number?, lightMinutes: number?, remMinutes: number?, wakeMinutes: number?, timeline: list of { start: string, level: string, minutes: number } }` | 30 min |
| `sleepWeek` | Your last 7 nights on Fitbit, oldest first: duration, time in bed, efficiency, bed and wake time, stage minutes | none | `list of { date: string, minutesAsleep: number, timeInBed: number, efficiency: number?, startTime: string?, endTime: string?, deepMinutes: number?, lightMinutes: number?, remMinutes: number?, wakeMinutes: number? }` | 60 min |
| `spo2History` | Nightly SpO2 average, minimum and maximum on Fitbit for the last 53 weeks, oldest first; nights without a reading are left out | none | `list of { date: string, avg: number, min: number?, max: number? }` | 360 min |

No actions — this provider is read-only.

## GitHub

`kavibay.github/github` · `extensions/github/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `repoStatus` | Recent workflow runs and job progress for one repository | `owner: string`, `repo: string` | `{ owner: string, repo: string, spotlight: { id: number, name: string, status: string, conclusion: string?, branch: string, event: string, htmlUrl: string, createdAt: string, updatedAt: string, jobs: list of { id: number, name: string, status: string, conclusion: string?, steps: list of { name: string, status: string, conclusion: string?, number: number } }, jobsError: string? }?, recent: list of { id: number, name: string, status: string, conclusion: string?, branch: string, event: string, htmlUrl: string, createdAt: string, updatedAt: string }, fetchedAt: string }` | 30 s |
| `reviewRequests` | Pull requests waiting for your review | none | `list of { title: string, repository: string, url: string, updatedAt: string }` | 5 min |

No actions — this provider is read-only.

## Gmail

`kavibay.gmail/gmail` · `extensions/gmail/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `counts` | How many messages in the Gmail inbox are unread, how many there are, and how many unread conversations | none | `{ unread: number, total: number, unreadThreads: number }` | 1 min |
| `messages` | Gmail messages, newest first, with sender, subject, snippet and a link. query is a Gmail search (default: is:unread in:inbox; e.g. in:inbox, is:starred, from:boss@example.com). limit defaults to 10, at most 25. | `query?: string`, `limit?: number` | `list of { id: string, threadId: string, fromName: string, fromAddress: string, subject: string, snippet: string, date: string, unread: boolean, starred: boolean, important: boolean, url: string }` | 1 min |

Actions: `markRead` (write), `createReplyDraft` (write).

## Heart Rate (Bluetooth)

`kavibay.heart-rate/heart-rate` · `extensions/heart-rate/provider.ts`

Needs no credential.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `live` | The latest heart rate in bpm from a Bluetooth heart-rate sensor (e.g. a Fitbit Air sharing its heart rate), when it arrived (ms since epoch) and whether a sensor is connected; bpm is null until a sensor is found or while it is off the wrist | none | `{ bpm: number?, at: number?, connected: boolean }` | 1 s |

No actions — this provider is read-only.

## Home Assistant

`kavibay.home-assistant/home-assistant` · `extensions/home-assistant/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `climate` | Home Assistant thermostats and heating zones: mode, what they are doing, current and target temperature and humidity. | none | `list of { id: string, entityId: string, name: string, hvacMode: string, hvacAction: string?, currentTemperature: number?, targetTemperature: number?, currentHumidity: number?, unit: string? }` | 30 s |
| `entities` | Every Home Assistant entity (lights, switches, sensors, …) with its state, sorted by name. domain narrows it to one kind, e.g. light, sensor, switch, binary_sensor, climate, cover, media_player. value is the state as a number for sensors, else null. | `domain?: string` | `list of { id: string, entityId: string, domain: string, name: string, state: string, value: number?, unit: string?, deviceClass: string?, icon: string?, lastChanged: string }` | 15 s |
| `entity` | One Home Assistant entity with its state and every attribute as JSON text (attributesJson) for domain-specific values like brightness or media title. | `entityId: string` (from `entities`) | `{ id: string, entityId: string, domain: string, name: string, state: string, value: number?, unit: string?, deviceClass: string?, icon: string?, lastChanged: string, attributesJson: string }` | 10 s |

Actions: `toggle` (write), `setTemperature` (write), `callService` (write).

## Jira

`kavibay.jira/jira` · `extensions/jira/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `myIssues` | Open Jira issues assigned to you, most recently updated first | none | `list of { id: string, key: string, summary: string, status: string, statusCategory: string, priority: string, issueType: string, assignee: string, projectKey: string, updated: string, dueDate: string, url: string }` | 1 min |
| `projects` | The Jira projects you can see | none | `list of { id: string, key: string, name: string }` | 5 min |
| `search` | Jira issues matching a JQL query, e.g. project = ABC AND statusCategory != Done ORDER BY priority DESC. limit defaults to 25, at most 100. statusCategory is new (to do), indeterminate (in progress) or done. | `jql: string`, `limit?: number` | `list of { id: string, key: string, summary: string, status: string, statusCategory: string, priority: string, issueType: string, assignee: string, projectKey: string, updated: string, dueDate: string, url: string }` | 1 min |

Actions: `moveIssue` (write), `addComment` (write).

## Linear

`kavibay.linear/linear` · `extensions/linear/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `assignedIssues` | Open issues assigned to you in Linear | none | `list of { id: string, identifier: string, title: string, url: string, updatedAt: string, state: string, stateType: string, team: string, teamKey: string }` | 1 min |
| `teamIssues` | Open issues in one Linear team | `teamId: string` (from `teams`) | `list of { id: string, identifier: string, title: string, url: string, updatedAt: string, state: string, stateType: string, team: string, teamKey: string }` | 1 min |
| `teams` | The teams in your Linear workspace | none | `list of { id: string, name: string, key: string }` | 5 min |

Actions: `createIssue` (write), `updateIssue` (write).

## n8n

`kavibay.n8n/n8n` · `extensions/n8n/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `executionProgress` | Which step one n8n execution is on: currentNode (null when unknown or finished), lastNode (last finished), totalNodes and every node that has run with its status and timing. executionId comes from executions. n8n writes this during a run only when the workflow setting Save execution progress (or EXECUTIONS_DATA_SAVE_ON_PROGRESS) is on; otherwise nodes stays empty until the run ends, so show the execution status then, not an error. | `executionId: string` (from `executions`) | `{ id: string, status: string, lastNode: string?, currentNode: string?, waitTill: string?, totalNodes: number, nodes: list of { name: string, status: string, startedAt: string, durationMs: number } }` | 5 s |
| `executions` | Running n8n executions first, then the most recent finished ones. Without workflowId this is the newest across every workflow — one request for a status board instead of one per workflow; group by workflowId. status is running, success, error, canceled, waiting or crashed. | `workflowId?: string` (from `workflows`) | `list of { id: string, workflowId: string, status: string, mode: string, startedAt: string, stoppedAt: string? }` | 5 s |
| `workflows` | The workflows on your n8n instance | none | `list of { id: string, name: string, active: boolean, updatedAt: string }` | 5 min |

Actions: `triggerWebhook` (write).

## Notion

`kavibay.notion/notion` · `extensions/notion/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `databasePages` | The pages in one Notion database; `properties` lists every column — find one by `name` | `databaseId: string` (from `databases`) | `list of { id: string, title: string, url: string, lastEdited: string, status: string?, properties: list of { name: string, type: string, value: string? } }` | 1 min |
| `databases` | Databases shared with your Notion integration | none | `list of { id: string, title: string, url: string, lastEdited: string }` | 5 min |
| `pages` | Pages shared with your Notion integration, most recently edited first | none | `list of { id: string, title: string, url: string, lastEdited: string, status: string?, properties: list of { name: string, type: string, value: string? } }` | 1 min |

Actions: `setProperty` (write).

## Spotify

`kavibay.spotify/spotify` · `extensions/spotify/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `currentlyPlaying` | What is playing on your Spotify account right now | none | `{ isPlaying: boolean, progressMs: number, durationMs: number, title: string, artist: string, album: string, albumImageUrl: string?, trackUrl: string, trackId: string }?` | 20 s |
| `devices` | The Spotify Connect devices this account can play on right now: name, type, isActive, isRestricted. A device only appears while its Spotify app is open. Pass one id as deviceId to play or playTrack to start there instead of on the active device. | none | `list of { id: string, name: string, type: string, isActive: boolean, isRestricted: boolean, volumePercent: number }` | 10 s |
| `me` | Your Spotify profile name, plan and avatar | none | `{ id: string, displayName: string, product: string, imageUrl: string?, url: string }` | 60 min |
| `playlists` | The playlists on your Spotify account: name, owner, trackCount, imageUrl. To start one on the active device, call play with that playlist's id. | none | `list of { id: string, name: string, url: string, imageUrl: string?, trackCount: number, owner: string }` | 5 min |
| `playlistTracks` | The tracks on one Spotify playlist. Spotify 403s some playlists that still appear in playlists (Spotify-owned mixes, or an app in Development Mode reading a playlist it does not own); a list widget that also subscribes to this query will error the whole card. For a plain count use trackCount from playlists — it needs no extra request and no extra access. | `playlistId: string` (from `playlists`) | `list of { id: string, title: string, artist: string, album: string, durationMs: number, url: string, addedAt: string }` | 1 min |
| `recentlyPlayed` | Tracks you played recently on Spotify | none | `list of { id: string, title: string, artist: string, album: string, durationMs: number, url: string, playedAt: string }` | 1 min |
| `savedTracks` | Liked songs on your Spotify account | none | `list of { id: string, title: string, artist: string, album: string, durationMs: number, url: string, addedAt: string }` | 5 min |
| `topArtists` | Your top artists on Spotify over the last six months | none | `list of { id: string, name: string, url: string, imageUrl: string?, genres: string }` | 60 min |
| `topTracks` | Your top tracks on Spotify over the last six months | none | `list of { id: string, title: string, artist: string, album: string, durationMs: number, url: string }` | 60 min |

Actions: `play` (write), `pause` (write), `next` (write), `previous` (write), `playTrack` (write).

## tado°

`kavibay.tado/tado` · `extensions/tado/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `roomHistory` | Temperature and humidity in one room between two local times (a reading every 15 minutes, at most 48 hours), plus when it heated (level 1–3) and when a window was open. A sleep's startTime and endTime fit as they are | `zoneId: string` (from `zones`), `start: string`, `end: string` | `{ readings: list of { time: string, temperature: number?, humidity: number? }, heating: list of { from: string, to: string, level: number }, windowOpen: list of { from: string, to: string } }` | 60 min |
| `zones` | The names of your heating zones | none | `list of { id: string, name: string }` | 360 min |
| `zoneStates` | Current temperature, humidity, target temperature and whether a window is open in every room | none | `list of { id: string, temperature: number?, humidity: number?, target: number?, windowOpen: boolean }` | 16 min |

Actions: `setTemperature` (write), `turnOff` (write).

## TMDB

`kavibay.tmdb/tmdb` · `extensions/tmdb/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `discoverStreaming` | Discover movies with optional filters, up to 20 per page. With providerIds: movies included in these streaming subscriptions in one country, e.g. an 'in my subscriptions' discovery view; ids come from streamingServices or watchProviders, separated by | (1-20, a movie on any of them matches; omit the argument rather than passing an empty one). Only subscription, free and with-ads offers count, not rent or buy. Without providerIds: all movies, e.g. a best-of list with a year filter. country is a two-letter code for the streaming filter, default DE. yearFrom and yearTo (whole years 1870-2100) limit the primary release year; one range only. genres are genre names in the request language separated by | (any of them matches, as shown in a result's genres); an unknown name is an error. sortBy is popularity (default), rating (community average; at least 200 votes, 50 with a year filter, 10 when yearFrom is this or last year) or releaseDate (newest first). page is 1-500, default 1. language defaults to de-DE. Results use the same fields as trendingMovies: id, title, releaseDate, posterUrl, rating, voteCount, url, genres. Streaming availability comes from JustWatch; with providerIds, credit both TMDB and JustWatch when displaying it. | `providerIds?: string`, `country?: string`, `sortBy?: string`, `page?: number`, `language?: string`, `yearFrom?: number`, `yearTo?: number`, `genres?: string` | `list of { id: string, title: string, releaseDate: string?, posterUrl: string?, rating: number?, voteCount: number, url: string, genres: list of string }` | 60 min |
| `searchMovies` | Search movies by title: one page of up to 20 results; pass page (1-500, default 1) for more. language defaults to de-DE; use e.g. en-US for English. posterUrl is nullable; rating is the TMDB community average out of 10, null without votes. genres lists genre names in the requested language (may be empty). Credit TMDB when displaying its data and images (developer.themoviedb.org/docs/faq). | `query: string`, `language?: string`, `page?: number` | `list of { id: string, title: string, releaseDate: string?, posterUrl: string?, rating: number?, voteCount: number, url: string, genres: list of string }` | 5 min |
| `streamingServices` | List all streaming services TMDB knows in one country, with logos, e.g. for a 'my subscriptions' picker. country is a two-letter code, default DE. Returns id, name and nullable logoUrl, ordered by TMDB's display priority for that country. ids match watchProviders offer ids. Streaming data comes from JustWatch; credit TMDB and JustWatch when displaying it. | `country?: string` | `list of { id: string, name: string, logoUrl: string? }` | 1440 min |
| `topRatedMovies` | TMDB's top rated movies of all time by community rating, one page of up to 20; pass page (1-500, default 1) for more. Not IMDb's Top 250; TMDB has no IMDb ratings. language defaults to de-DE; use e.g. en-US for English. Results use the same fields as trendingMovies: id, title, releaseDate, posterUrl, rating, voteCount, url, genres. Credit TMDB when displaying its data and images (developer.themoviedb.org/docs/faq). | `language?: string`, `page?: number` | `list of { id: string, title: string, releaseDate: string?, posterUrl: string?, rating: number?, voteCount: number, url: string, genres: list of string }` | 360 min |
| `trendingMovies` | Get trending movies on TMDB for a discovery/start view without a search term: one page of up to 20 results in TMDB ranking order; pass page (1-500, default 1) for more. timeWindow is day (default) or week. language defaults to de-DE; use e.g. en-US for English. Language localizes titles; the trending ranking is not country-specific and does not indicate streaming availability. Results use the same fields as searchMovies: id, title, releaseDate, posterUrl, rating, voteCount, url, genres. posterUrl and releaseDate are nullable; rating is the community average out of 10, null without votes; genres are names in the requested language. Pass a movie id to watchProviders for streaming offers. Credit TMDB when displaying its data and images (developer.themoviedb.org/docs/faq). | `timeWindow?: string`, `language?: string`, `page?: number` | `list of { id: string, title: string, releaseDate: string?, posterUrl: string?, rating: number?, voteCount: number, url: string, genres: list of string }` | 15 min |
| `watchProviders` | Get a movie's streaming, rental and purchase offers for one country. Pass movieId from searchMovies.id; country is a two-letter code, default DE. offers contain provider id, name, nullable logoUrl and type: subscription (included in a subscription), free, ads (with ads), rent or buy. A provider can occur in multiple types; use id + type as the row key. Empty offers mean TMDB has no availability data for this country, not proof that the movie is unavailable. watchUrl is a nullable TMDB watch-page link, not a streaming-service deep link. Display the returned JustWatch attribution with the availability data; credit TMDB for its data/images too. | `movieId: string`, `country?: string` | `{ movieId: string, country: string, watchUrl: string?, offers: list of { id: string, name: string, logoUrl: string?, type: string }, attribution: string }` | 60 min |

No actions — this provider is read-only.

## Todoist

`kavibay.todoist/todoist` · `extensions/todoist/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `projects` | Your Todoist projects | none | `list of { id: string, name: string, color: string, inbox: boolean, favorite: boolean }` | 5 min |
| `tasks` | Open Todoist tasks, due first, then by priority (1 = P1 urgent … 4 = none). filter is a Todoist filter such as today, overdue | today, 7 days, #Work or p1; without it, every open task (or one project's, with projectId). | `filter?: string`, `projectId?: string` (from `projects`) | `list of { id: string, content: string, description: string, projectId: string, priority: number, dueDate: string, dueDateTime: string?, dueText: string, recurring: boolean, labels: list of string, url: string }` | 1 min |

Actions: `completeTask` (write), `createTask` (write).

## Weather (Open-Meteo)

`kavibay.weather/weather` · `extensions/weather/provider.ts`

Needs no credential.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `airQuality` | The current European air quality index (AQI) for a place | `location: string` (from `places`) | `{ place: string, aqi: number?, level: string }` | 10 min |
| `airQualityHours` | Hourly European AQI and PM2.5 for a place between two local times (at most 48 hours; past or present, Europe back to 2013). A sleep's startTime and endTime fit as they are | `location: string` (from `places`), `start: string`, `end: string` | `list of { time: string, aqi: number?, pm25: number? }` | 60 min |
| `current` | The current outdoor temperature and conditions for a place | `location: string` (from `places`) | `{ place: string, temperature: number?, apparentTemperature: number?, humidity: number?, windSpeed: number?, condition: string }` | 10 min |
| `forecast` | Current conditions plus the next hours and days for a place, as the Weather widget shows them | `location: string` (from `places`) | `{ location: string, temperature_c: number, condition: string, icon: string, apparent_c: number, humidity_pct: number, wind_kmh: number, hourly: list of { time: string, temperature_c: number, icon: string, condition: string }, daily: list of { date: string, temperature_min_c: number, temperature_max_c: number, icon: string, condition: string } }` | 3 min |
| `places` | Places matching a name, so a widget can offer a list to pick from | `name: string` | `list of { id: string, name: string }` | 1440 min |
| `sun` | Today's sunrise, sunset, moonrise and moonset for a place, in that place's local time, plus the daylight length and the moon phase (0 and 1 new moon, 0.5 full moon) | `location: string` (from `places`) | `{ place: string, sunrise: string?, sunset: string?, daylightMinutes: number?, moonrise: string?, moonset: string?, moonPhase: number? }` | 60 min |
| `temperatureHours` | Hourly outdoor temperature (°C) and surface air pressure (hPa) for a place between two local times (at most 48 hours, within the last 92 days). A sleep's startTime and endTime fit as they are | `location: string` (from `places`), `start: string`, `end: string` | `list of { time: string, temperature: number?, pressure: number? }` | 60 min |

No actions — this provider is read-only.

## Web source (JSON / RSS)

`kavibay.web-source/web-source` · `extensions/web-source/provider.ts`

Needs a connected account. The widget gate shows a connect prompt until then.

| Query | Reads | Arguments | Returns | Refresh |
|---|---|---|---|---|
| `feed` | Reads an RSS or Atom feed from the connected address (path appended, empty = the address itself). Newest first as the feed orders them; limit defaults to 20. summary is plain text, at most 1000 characters. link is the item's web page. | `path?: string`, `limit?: number` | `list of { id: string, title: string, link: string, summary: string, published: string, author: string }` | 5 min |
| `json` | Reads JSON from the connected address. path is appended to the address (empty = the address itself, may carry ?query). pointer picks a value inside, as a dot path (main.temp, items.0.name) or a JSON pointer (/main/temp). Returns the value as JSON text, as text/number when it is a scalar, and every scalar leaf below it as path/value pairs. | `path?: string`, `pointer?: string` | `{ json: string, kind: string, text: string?, number: number?, entries: list of { path: string, value: string?, number: number? } }` | 1 min |
| `jsonList` | Reads a JSON list from the connected address (path and pointer as in json; pointer must select a list). Each item comes back with its index, a best-guess label (title, name, label, id) and the item as JSON text, at most 200. | `path?: string`, `pointer?: string` | `list of { index: number, label: string, json: string }` | 1 min |

No actions — this provider is read-only.
