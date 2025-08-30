## Demo Video Automation

This project includes a Playwright script to generate a scrolling + theme-cycle demo video of the landing page.

### Setup
1. Install dependencies (installs Playwright):
	npm install
	npm run install:playwright
2. Serve the site (in another terminal) on port 3000, e.g.:
	npx serve . --port 3000
	(Or set DEMO_URL to your dev server URL.)
3. Record the demo:
	npm run demo:record

Output video (WebM) will appear in `demo-output/`.

Environment variables:
- DEMO_URL=http://localhost:5173  (override default URL)

Adjust timings / scroll behavior inside `scripts/record-demo.mjs` as needed.
