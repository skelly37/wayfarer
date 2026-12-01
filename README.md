# Wayfarer
A web application to read Google Health data with additional gym-related functionality

## Architecture
- Backend server (Go)
  - Proxy, communicating with Google & Database
  - Restructures outputs into expected formats (e.g. daily summary) instead of blindly forwarding data
  - Manages Google tokens & browser sessions
  - Caches Google requests in the DB if it makes sense
- Frontend (Vite+React+TypeScript)
  - Login via Google
  - Home (one day view, by default today) – a customizable dashboard of tiles with e.g. sleep or steps
  - Summaries – the same as Home, except showing 7d/30d/weekly/monthly summaries
  - Activity view – general stats, associated heart rate, and, if applicable, map and elevation or associated gym training
  - Trainings – gym app, filterable, progress is viewable, trainings can be linked to Google activities for more data
  - Rankings – e.g. the longest hike this year
  - Settings – Locale preferences, as well as goals (respect effective dates) and gym dictionaries (exercise templates etc.)
  - User's Google profile picture is available on the navbar
- Database (PostgreSQL, details in [erd.md](doc/erd.md))
  - User data: sessions & preferences
  - Gym data: presets & training history
  - Google response cache
- Infrastructure (Docker Compose + nginx)
  - Multi-stage Docker build bundling the frontend and backend into a single app container (managed via `supervisord`) alongside a PostgreSQL container
  - `nginx` serves the built React SPA and reverse-proxies `/api` requests to the Go backend (same-origin, no CORS issues)

## Usage
### Prerequisites
#### Google app
1. Go to the [Google Cloud Console](https://console.cloud.google.com).
2. Create a project, e.g. "Wayfarer"
3. Go to the [APIs Dashboard](https://console.cloud.google.com/apis/dashboard) of your project and enable Google Health API
4. Go to the [APIs Credentials](https://console.cloud.google.com/apis/credentials) and create OAuth 2.0 credentials.
   - Set the Redirect URL to the same value as `GOOGLE_REDIRECT_URI` in the `.env` file (by default it is `http://localhost/api/v1/auth/callback`)
   - Other fields are irrelevant to Wayfarer and can be filled with anything
5. Put the Client ID and Secret obtained from Google into the `.env` file

#### Environment
Create `.env` out of [the sample](doc/.env.sample)

#### System configuration
Tested and supported only on Linux (Ubuntu), the only prerequisite is `docker`.

### Run

```shell
docker compose up -d --build
```

When the containers are running, you can access the app in your browser under `http://localhost`.

### Notes
You can explore Google API calls using the [HTTP file](doc/google-api.http).

## Roadmap
Disclaimer: history will not be kept, finished items will be removed

- Backend
  - Summary placeholder
  - Ranking placeholder
  - Handle Google throttling/rate-limiting
  - Stabilize the error handling

- Frontend
  - Polish all tiles and their modals
    - Home
    - Summaries
  - Get rid of the AI's emoji plague
  - Stabilize the calendar exploration
  - Polish the color palette (esp. popups on hover)
  - Obtain a logo
  - Polish Heart Rate display globally
    - Unify the zones display and their text (it's good on the tile)
    - Remove the 0-30 zone (add to light)
    - Print cutoff values, not just the average
  - All averages should be up to 2-digit precision
  - Reorganize sleep
    - HR first, then hypnogram and stages in the end
    - Hypnogram should not be a line, but like in the mobile app
  - When linking a training, list only Strength Training
  - Export TCX visualizer as a separate component that accepts both our format and actual TCX. Can be a separate repo, but also make it available without logging in
  - Add an option to export training data, to e.g. csv
  - Test mobile responsiveness
  - Add a view to combine multiple mapped activities on one leaflet. So the user can generate e.g. "All my trips in Tatry"
  - Add polish translation
- General
  - Add tests
  - Use the tests to prepare a demo without my personal data
  - Actually host it 24/7
  - Get Google-approved with my app
  - Calculate weekly cardio & daily readiness like the official mobile app (?)
  - Sleep restlessness (?)

## License
This project is released under the [MIT License](LICENSE)