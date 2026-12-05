"""Browser adapter for the unchanged photoplot drawing engine."""
import base64
import io
import json
import time
import zipfile

import matplotlib
matplotlib.use("Agg")
import numpy as np
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.collections import LineCollection
from matplotlib.figure import Figure
from PIL import Image, ImageEnhance, ImageOps
import photoplot as pp

METHODS = {
    "topo": pp.topo_contours, "channels": pp.channel_lines,
    "ridges": pp.ridgelines, "terrain3d": pp.terrain_3d,
    "hatch": pp.crosshatch, "points": pp.point_art, "voronoi": pp.voronoi_stipple,
    "circles": pp.circle_halftone, "scribble": pp.circle_scribble,
}
_source = None
_signature = None
_base = None
_photo = None
_drawing = None
_settings = None


def load_source(path):
    global _source, _signature, _base, _drawing
    with Image.open(path) as opened:
        _source = ImageOps.exif_transpose(opened).convert("RGB")
    if min(_source.size) < 2:
        raise ValueError("Please choose an image at least 2 × 2 pixels.")
    _signature = _base = _drawing = None


def render_request(payload):
    global _signature, _base, _photo, _drawing, _settings
    request = json.loads(payload)
    if _source is None:
        raise ValueError("Choose a photo first.")
    method = request["method"]
    if method not in METHODS:
        raise ValueError("Choose one of the nine drawing styles.")
    started = time.perf_counter()
    signature = json.dumps({k: request[k] for k in ("method", "parameters", "adjustments", "working_size", "tracing")}, sort_keys=True)
    if signature != _signature:
        image = _source.copy()
        size = min(1800, max(120, int(request["working_size"])))
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        image = ImageEnhance.Brightness(image).enhance(request["adjustments"]["brightness"])
        image = ImageEnhance.Contrast(image).enhance(request["adjustments"]["contrast"])
        if request["adjustments"]["invert"]:
            image = ImageOps.invert(image)
        _photo = pp.Photo(image, name="photo", verbose=False, **request["tracing"])
        _photo.bw = image.convert("L")
        params = dict(request["parameters"])
        if method in ("topo", "channels"):
            params["optimize"] = False
        _base = METHODS[method](_photo, **params)
        _signature = signature
    _drawing = pp.color_layers(_base, _photo, **request["colors"])
    _settings = dict(request, version=2, source=None, working_dimensions=[_photo.W, _photo.H])
    svg = _drawing.to_svg(**request["page"])
    pw, ph, scale, ox, oy = _drawing.page_layout(**{k: v for k, v in request["page"].items() if k != "stroke_mm"})
    return json.dumps({
        "svg": svg, "marks": len(_drawing), "points": _drawing.n_points,
        "ink_m": float(_drawing.pen_down * scale / 1000),
        "seconds": round(time.perf_counter() - started, 2),
        "layers": [{"name": name, "color": color, "count": _drawing.path_layers.count(name)}
                   for name, color in _drawing.layer_colors.items()],
        "width_mm": pw, "height_mm": ph, "settings": _settings,
        "working_dimensions": [_photo.W, _photo.H],
    })


def export_request(kind):
    if _drawing is None or not len(_drawing):
        raise ValueError("Update the drawing before downloading.")
    png = drawing_png(_drawing, **_settings["page"], dpi=180)
    if kind == "png":
        return base64.b64encode(png).decode("ascii")
    if kind != "zip":
        raise ValueError("Unsupported download format.")
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as files:
        files.writestr("drawing.svg", _drawing.to_svg(**_settings["page"]))
        files.writestr("drawing.png", png)
        files.writestr("settings.json", json.dumps(_settings, indent=2))
        if _settings["colors"]["mode"] != "single":
            for index, name in enumerate(_drawing.layer_colors, 1):
                layer = _drawing.select_layers([name])
                if len(layer):
                    files.writestr(f"layers/{index:02d}_{name.lower().replace(' ', '_')}.svg", layer.to_svg(**_settings["page"]))
    return base64.b64encode(archive.getvalue()).decode("ascii")


def drawing_png(drawing, *, paper="A4", margin=15, orientation="auto", stroke_mm=0.3,
                background=None, opacity=0, dpi=100, zoom=1, pan_x=0.5, pan_y=0.5):
    """Render the page or a zoomed viewport, keeping the raster size constant.

    zoom >= 1; pan_x/pan_y in [0, 1] move from the left/top to right/bottom.
    Stroke width scales with zoom so the viewport enlarges the actual drawing.
    Export callers use the default zoom=1 for the complete page.
    """
    if not np.isfinite([zoom, pan_x, pan_y]).all() or zoom < 1 or not 0 <= pan_x <= 1 or not 0 <= pan_y <= 1:
        raise ValueError("Use zoom >= 1 and pan_x/pan_y between 0 and 1.")
    pw, ph, scale, ox, oy = drawing.page_layout(paper, margin, orientation)
    fig = Figure(figsize=(pw / 25.4, ph / 25.4), dpi=dpi, facecolor="white")
    FigureCanvasAgg(fig)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.axis("off")
    if background is not None and opacity > 0:
        ax.imshow(background, extent=(ox, ox + drawing.width * scale,
                                     oy + drawing.height * scale, oy), alpha=opacity)
    strokes = [(p, color) for p, color in zip(drawing.paths, drawing.colors) if len(p) > 1]
    paths = [p * scale + [ox, oy] for p, _ in strokes]
    ax.add_collection(LineCollection(paths, colors=[color for _, color in strokes] or "black", linewidths=stroke_mm * 72 / 25.4 * zoom,
                                    capstyle="round", joinstyle="round"))
    dots = [(p[0], color) for p, color in zip(drawing.paths, drawing.colors) if len(p) == 1]
    if dots:
        centers = np.asarray([p for p, _ in dots]) * scale + [ox, oy]
        ax.scatter(centers[:, 0], centers[:, 1], s=(stroke_mm * 72 / 25.4 * zoom) ** 2,
                   c=[color for _, color in dots], marker="o", linewidths=0)
    view_w, view_h = pw / zoom, ph / zoom
    left, top = (pw - view_w) * pan_x, (ph - view_h) * pan_y
    ax.set_xlim(left, left + view_w)
    ax.set_ylim(top + view_h, top)
    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", dpi=dpi, facecolor="white")
    return buffer.getvalue()
