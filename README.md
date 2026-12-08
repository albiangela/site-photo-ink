# Photo / Ink

A public, browser-local edition of the PhotoExplorer notebook. Static HTML, CSS, and JavaScript live in `dist/`. No application server, database, accounts, or image uploads are used.

For the current app and USB plotting, use the [easy setup instructions](../pen-plotter-app/README.md#start-here). Keep the extracted folder name: **`pen-plotter-app-main`** for the GitHub ZIP, or **`pen-plotter-app`** for the Windows package or Git.

To preview this separate, earlier website, open Terminal in **`site-photo-ink`** (the folder containing this README), run `python3 -m http.server 8765 --directory dist`, and visit <http://localhost:8765>. Keep Terminal open; press **Ctrl+C** to stop it.

The browser worker loads [Pyodide 0.27.7](https://pyodide.org/en/0.27.7/usage/webworker.html), NumPy, SciPy, Pillow, and Matplotlib from its pinned official distribution on jsDelivr. The first visit downloads the runtime; subsequent requests can use the browser's HTTP cache. A working connection to that CDN is required to initialize the tools.

`dist/photoplot.py` is the notebook's drawing engine. `dist/browser_bridge.py` adapts its functions to image buffers, settings, SVG results, and PNG/ZIP exports. `dist/methods.json` contains the notebook's slider definitions and presets. Keep these copies synchronized when changing the notebook engine. The web app never starts or connects to a physical plotter.

No images are bundled. Visitors choose their own photos; the studio starts with an empty canvas. All nine methods, including tone-weighted Voronoi stippling, run on the visitor’s device.

The Site identity and static deployment directory are tracked in `.openai/hosting.json`. Publish through the Sites source and deployment workflow.

Validation: `python -m unittest -v test_browser_bridge` in the same Python environment as the notebook, plus `node --check dist/app.js` and `node --check dist/engine.js`. Browser interaction and responsive visual QA require an available browser tool.
