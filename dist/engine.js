/* The photo and Python runtime live only inside this visitor's browser worker. */
const INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let python;
let queue = Promise.resolve();

async function initialize() {
  try {
    postMessage({type: 'loading', message: 'Preparing your drawing tools…'});
    importScripts(INDEX_URL + 'pyodide.js');
    python = await loadPyodide({indexURL: INDEX_URL});
    postMessage({type: 'loading', message: 'Downloading drawing tools. The first visit takes a little longer…'});
    await python.loadPackage(['numpy', 'scipy', 'pillow', 'matplotlib']);
    for (const file of ['photoplot.py', 'browser_bridge.py']) {
      const response = await fetch('./' + file);
      if (!response.ok) throw new Error('Could not load the drawing engine. Please retry.');
      python.FS.writeFile('/home/pyodide/' + file, await response.text());
    }
    await python.runPythonAsync('import browser_bridge as studio');
    postMessage({type: 'ready'});
  } catch (error) {
    postMessage({type: 'fatal', message: 'The drawing tools could not load. Check your connection and retry.', detail: String(error)});
  }
}

self.onmessage = ({data}) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'render') {
        if (data.image) {
          python.FS.writeFile('/tmp/photo.png', new Uint8Array(data.image));
          python.runPython("studio.load_source('/tmp/photo.png')");
        }
        python.globals.set('request_json', JSON.stringify(data.settings));
        const result = await python.runPythonAsync('studio.render_request(request_json)');
        postMessage({type: 'result', id: data.id, result: JSON.parse(result)});
      } else if (data.type === 'export') {
        python.globals.set('export_kind', data.kind);
        const content = await python.runPythonAsync('studio.export_request(export_kind)');
        postMessage({type: 'exported', id: data.id, kind: data.kind, content});
      }
    } catch (error) {
      postMessage({type: 'error', id: data.id, message: String(error).split('\n').filter(Boolean).slice(-1)[0]});
    }
  });
};
initialize();
