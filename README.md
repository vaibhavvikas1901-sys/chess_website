# Checkmate website

A responsive browser frontend for the existing Socket.IO chess backend:
`https://checkmate-g1fb.onrender.com`

## Run locally
Open `index.html` in a modern browser, or run a local static server from this folder:
```bash
python -m http.server 8000
```
Then visit http://localhost:8000.

## Deploy
Deploy this folder as a static site on Render, Netlify, or GitHub Pages. No database migration is required. The website uses the existing backend and Supabase database.

## Included
- Existing username/email + password registration and login
- Persistent browser session token
- Player rating/profile and recent match history
- Create private room / join by six-character code
- Rated matchmaking
- Live chessboard, move history, promotion, draw offer, resign, leave
- Mobile responsive layout

## Important implementation notes
- The backend remains authoritative for move legality and ELO changes.
- The website displays legal-move hints locally, but submits UCI moves to the server for validation.
- This first website version does not include a leaderboard because the current server code does not expose a leaderboard event.
- Matchmaking is supported by the existing `find_match` event.
- The backend's current `game_state` payload does not include opponent rating for private rooms, so private-room opponent rating is not shown.
- Session token is stored in browser localStorage. For a public production launch, consider moving to secure, HttpOnly cookie-based sessions and adding rate limiting, email verification, password reset, and stricter CORS/origin settings.
