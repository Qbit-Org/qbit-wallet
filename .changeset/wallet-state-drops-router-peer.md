---
'@qbit/wallet-state': patch
---

Drop the `react-router-dom` peer dependency. Nothing in the package imports the router: its navigation context leaves routing to the page that provides it. The extension moves `react-router-dom` to 7.18.7 for GHSA-x8j4-g9rr-8j87, and a peer range of `^6.3.0` would have been a false requirement.
