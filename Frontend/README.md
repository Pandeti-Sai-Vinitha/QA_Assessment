
# Survey Response Website Layout

This is a code bundle for Survey Response Website Layout. The original project is available at https://www.figma.com/design/M7tsRnymrvj5pGanY764bx/Survey-Response-Website-Layout.

## Running locally

Start the API from the `Backend` directory:

```sh
python -m uvicorn main:app --reload
```

In `Frontend`, install dependencies with `npm i`, then run `npm run dev`. The Vite
development server proxies API requests to `http://localhost:8000`.

## Accounts and hosted storage

Respondents create an account or sign in with their Employee ID, email, and a
password (at least 8 characters). Passwords are stored as salted hashes. Survey
answers and authentication sessions are stored in CSV files under
`Backend/data/`; no browser storage is used for survey progress. Signing in again
restores the account's in-progress or completed submission.

For hosting, mount a persistent VM disk and set `SURVEY_DATA_DIR` on the API
host to its mounted path (the default is `Backend/data/`); run a single API
process. If the frontend and API are on different origins, set
`VITE_API_BASE_URL` to the API's HTTPS base URL at frontend build time. CSV files
are not suitable for multiple API workers or ephemeral disks.

The reporting endpoints (`/answers`, `/submissions`, and `/analytics/counts`)
require the `X-Reporting-Key` header. Set `REPORTING_API_KEY` on the API host;
reporting is disabled if it is unset.



uvicorn main:app --reload -> backend run

Admin login
Use Sign in with:

Employee ID: 1
Email: admin@hexaware.com
Password: admin@hexaware.com
  