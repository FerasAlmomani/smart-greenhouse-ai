# Smart Greenhouse dashboard

React 18 + Vite + Tailwind CSS + Chart.js.

| Route | Page |
|---|---|
| `#/` | Project landing page |
| `#/dashboard` | Live monitoring and pump control |

```bash
npm install
npm start                       # http://localhost:3000, talks to http://localhost:8000
VITE_API_URL=https://api.example.com npm run build
VITE_DEMO=1 npm run build       # static build with in-browser simulated data
```

`src/api/apiClient.js` wraps every backend call. With `VITE_DEMO=1` it uses `src/api/mockApi.js` instead, a browser copy of the backend's demo simulator and rule engine.
