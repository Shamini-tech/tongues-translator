# 谷 Tongues - Full-Stack Translation Web App

A real-time language translator built with React, Express and MongoDB, with user accounts, cloud-saved translations and automatic fallback between translation providers.

**Live demo:** https://tongues-translator.vercel.app/

![Tongues translator](docs/translator.png)

## Features

- Translation across 40+ languages with automatic language detection
- Fallback chain (Google, LibreTranslate, Lingva, MyMemory) if a provider is unavailable
- Speech-to-text input and text-to-speech output
- Email and password accounts with hashed passwords (bcrypt) and JWT sessions
- Optional Google sign-in, verified on the server
- Saved translations stored per account in MongoDB; guests keep them in the browser
- CSV export of saved translations
- Rate limiting and input length limits on the API
- In-memory caching of recent translations

## Screenshots

| Login | Saved translations |
| --- | --- |
| ![Login page](docs/login.png) | ![Saved translations](docs/saved.png) |

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React, Vite, CSS |
| Backend | Node.js, Express |
| Database | MongoDB with Mongoose |
| Authentication | JWT, bcrypt, Google OAuth |

## Run locally

Requires Node.js 22 or later and a running MongoDB server.

```bash
# Terminal 1
cd backend
cp .env.example .env      # then fill in the values
npm install
npm start

# Terminal 2
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open http://localhost:5173

## Environment variables

| File | Name | Purpose |
| --- | --- | --- |
| backend/.env | `MONGODB_URI` | MongoDB connection string |
| backend/.env | `JWT_SECRET` | Long random string used to sign sessions |
| backend/.env | `GOOGLE_CLIENT_ID` | Optional, for Google sign-in |
| backend/.env | `CORS_ORIGIN` | Optional, allowed frontend address |
| frontend/.env | `VITE_API_URL` | Backend address |
| frontend/.env | `VITE_GOOGLE_CLIENT_ID` | Optional, shows the Google button |

## API

| Method | Route | Login needed |
| --- | --- | --- |
| POST | `/api/translate` | No |
| POST | `/api/auth/register`, `/login`, `/google` | No |
| GET | `/api/auth/me` | Yes |
| GET, POST, DELETE | `/api/history` | Yes |
| DELETE | `/api/history/:id` | Yes |
| GET | `/api/health` | No |

## Author

Shamini S
