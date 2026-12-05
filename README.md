# Photo / Ink

A public, browser-local edition of the PhotoExplorer notebook. Static HTML, CSS, and JavaScript live in `dist/`. No application server, database, accounts, or image uploads are used.

Run a local preview with `python3 -m http.server 8765 --directory dist` and visit `http://localhost:8765`.

The browser worker loads [Pyodide 0.27.7](https://pyodide.org/en/0.27.7/usage/webworker.html), NumPy, SciPy, Pillow, and Matplotlib from its pinned official distribution on jsDelivr. The first visit downloads the runtime; subsequent requests can use the browser's HTTP cache. A working connection to that CDN is required to initialize the tools.

`dist/photoplot.py` is the notebook's drawing engine. `dist/browser_bridge.py` adapts its functions to image buffers, settings, SVG results, and PNG/ZIP exports. `dist/methods.json` contains the notebook's slider definitions and presets. Keep these copies synchronized when changing the notebook engine. The web app never starts or connects to a physical plotter.

The Paper bloom sample and initial SVG are newly generated demonstration artwork. No personal photographs, notebook outputs, local filesystem paths, or credentials are bundled for publication.

The Site identity and static deployment directory are tracked in `.openai/hosting.json`. Publish through the Sites source and deployment workflow.

Validation: `python -m unittest -v test_browser_bridge` in the same Python environment as the notebook, plus `node --check dist/app.js` and `node --check dist/engine.js`. Browser interaction and responsive visual QA require an available browser tool.
