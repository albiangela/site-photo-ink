"""Check every public web style and its downloadable files against the engine."""
import base64
import io
import json
from pathlib import Path
import sys
import unittest
import xml.etree.ElementTree as ET
import zipfile

sys.path.insert(0, str(Path(__file__).parent / "dist"))
import browser_bridge as app
from PIL import Image, ImageDraw

DIST = Path(__file__).parent / "dist"


class BrowserBridgeTests(unittest.TestCase):
    def setUp(self):
        image = Image.new('RGB', (160, 160), 'white')
        draw = ImageDraw.Draw(image)
        draw.ellipse((18, 12, 142, 148), fill=(20, 100, 130))
        draw.ellipse((45, 35, 115, 125), fill=(120, 180, 160))
        draw.line((15, 135, 145, 25), fill=(20, 30, 40), width=7)
        buffer = io.BytesIO()
        image.save(buffer, format='PNG')
        self.source_bytes = buffer.getvalue()
        app.load_source(io.BytesIO(self.source_bytes))
        self.config = json.loads((DIST / 'methods.json').read_text())

    def request(self, method):
        return dict(method=method, parameters={k:v[1] for k,v in self.config[method]['params'].items()},
                    adjustments=dict(brightness=1, contrast=1, invert=False), working_size=320,
                    tracing=dict(feature='auto', layout='auto', direction='auto'), source_name='Test pattern',
                    colors=dict(mode='bands', source='auto', n_layers=4),
                    page=dict(paper='A4', orientation='landscape', margin=15, stroke_mm=.45))

    def test_all_nine_styles_render_colored_svg(self):
        for method in self.config:
            with self.subTest(method=method):
                result = json.loads(app.render_request(json.dumps(self.request(method))))
                self.assertGreater(result['marks'], 0)
                self.assertEqual(result['settings']['method'], method)
                self.assertEqual(len(result['layers']), 4)
                ET.fromstring(result['svg'])

    def test_downloads_contain_exact_preview_and_registered_layers(self):
        request = self.request('points')
        result = json.loads(app.render_request(json.dumps(request)))
        png = base64.b64decode(app.export_request('png'))
        self.assertEqual(Image.open(io.BytesIO(png)).format, 'PNG')
        archive = zipfile.ZipFile(io.BytesIO(base64.b64decode(app.export_request('zip'))))
        self.assertEqual(archive.read('drawing.svg').decode(), result['svg'])
        self.assertEqual(archive.read('drawing.png'), png)
        settings = json.loads(archive.read('settings.json'))
        self.assertIsNone(settings['source'])
        self.assertEqual(settings['page']['stroke_mm'], .45)
        layers = [name for name in archive.namelist() if name.startswith('layers/')]
        self.assertGreater(len(layers), 1)
        for name in layers:
            svg = ET.fromstring(archive.read(name))
            self.assertEqual(svg.attrib['width'], '297mm')
            self.assertEqual(svg.attrib['height'], '210mm')

    def test_recolor_reuses_geometry_and_photo_changes_invalidate_it(self):
        request = self.request('terrain3d')
        app.render_request(json.dumps(request))
        base = app._base
        request['colors']['mode'] = 'subject'
        app.render_request(json.dumps(request))
        self.assertIs(app._base, base)
        request['parameters']['azimuth'] = -45
        app.render_request(json.dumps(request))
        self.assertIsNot(app._base, base)
        app.load_source(io.BytesIO(self.source_bytes))
        self.assertIsNone(app._base)

    def test_hidden_layers_disable_empty_export(self):
        request = self.request('points')
        request['colors']['visible'] = [False]*4
        result = json.loads(app.render_request(json.dumps(request)))
        self.assertEqual(result['marks'], 0)
        with self.assertRaises(ValueError):
            app.export_request('png')

    def test_voronoi_settings_and_dot_layers_survive_zip_export(self):
        request = self.request('voronoi')
        request['parameters'].update(n_points=600, iterations=8, seed=13)
        result = json.loads(app.render_request(json.dumps(request)))
        self.assertEqual(result['marks'], 600)
        svg = ET.fromstring(result['svg'])
        self.assertEqual(len(svg.findall('.//{http://www.w3.org/2000/svg}circle')), 600)
        self.assertFalse(svg.findall('.//{http://www.w3.org/2000/svg}polyline'))
        archive = zipfile.ZipFile(io.BytesIO(base64.b64decode(app.export_request('zip'))))
        settings = json.loads(archive.read('settings.json'))
        self.assertEqual(settings['method'], 'voronoi')
        self.assertEqual(settings['parameters']['iterations'], 8)
        self.assertEqual(settings['parameters']['seed'], 13)
        layers = [name for name in archive.namelist() if name.startswith('layers/')]
        self.assertEqual(sum(len(ET.fromstring(archive.read(name)).findall('.//{http://www.w3.org/2000/svg}circle'))
                             for name in layers), 600)


if __name__ == '__main__':
    unittest.main()
