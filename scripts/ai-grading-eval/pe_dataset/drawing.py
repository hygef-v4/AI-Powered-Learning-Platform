"""Draw.io output for the PE eval mocks: COMET engine specs, crow's-foot ERD XML, small XML edits."""

import json
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape

ENGINE_DIR: Path | None = None  # COMET skill scripts folder, set by build_pe_dataset.py

CROW_ENDS = {"1": "ERmandOne", "0..1": "ERzeroToOne", "0..*": "ERzeroToMany", "1..*": "ERoneToMany"}


def neutralize_ids(spec: dict) -> dict:
    """Element ids reach the AI in the diagram summary, so they must not hint at the variant."""
    mapping = {element["id"]: f"n{index}" for index, element in enumerate(spec["elements"], 1)}
    spec = json.loads(json.dumps(spec))
    for element in spec["elements"]:
        element["id"] = mapping[element["id"]]
        if "in" in element:
            element["in"] = mapping[element["in"]]
    for relation in spec.get("relations", []):
        relation["from"] = mapping[relation["from"]]
        relation["to"] = mapping[relation["to"]]
    for message in spec.get("messages", []):
        message["from"] = mapping[message["from"]]
        message["to"] = mapping[message["to"]]
    return spec


def render_spec(spec: dict) -> str:
    with tempfile.TemporaryDirectory() as directory:
        spec_path = Path(directory) / "spec.json"
        out_path = Path(directory) / "out.drawio"
        neutral = neutralize_ids(spec)
        spec_path.write_text(json.dumps(neutral, ensure_ascii=False), encoding="utf-8")
        result = subprocess.run([sys.executable, str(ENGINE_DIR / "uml2drawio.py"), str(spec_path), "-o",
                                 str(out_path), "--no-validate"], capture_output=True, text=True)
        if result.returncode != 0 or not out_path.exists():
            raise RuntimeError(f"Engine failed for {spec.get('title')}: {result.stderr or result.stdout}")
        return restore_lifted_edges(out_path.read_text(encoding="utf-8"), neutral)


def restore_lifted_edges(xml: str, spec: dict) -> str:
    """Engine nối cạnh vượt biên composite vào chính composite, đổi nghĩa sơ đồ; trả cạnh về đúng hai đầu đã khai."""
    wanted = {f"e{index}": (str(rel["from"]), str(rel["to"]))
              for index, rel in enumerate(spec.get("relations", []), 1) if not rel.get("id")}
    tree = ET.ElementTree(ET.fromstring(xml))
    changed = False
    for cell in tree.iter("mxCell"):
        ends = wanted.get(cell.get("id"))
        if cell.get("edge") != "1" or ends is None or (cell.get("source"), cell.get("target")) == ends:
            continue
        cell.set("source", ends[0])
        cell.set("target", ends[1])
        # Điểm gắn và điểm gãy tính cho đầu cũ; bỏ để draw.io tự vẽ lại đường.
        cell.set("style", ";".join(part for part in cell.get("style", "").split(";")
                                   if part and not part.startswith(("exit", "entry"))) + ";")
        geometry = cell.find("mxGeometry")
        for points in geometry.findall("Array") if geometry is not None else []:
            geometry.remove(points)
        changed = True
    return ET.tostring(tree.getroot(), encoding="unicode") if changed else xml


def validate_drawio(xml: str) -> str:
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "check.drawio"
        path.write_text(xml, encoding="utf-8")
        result = subprocess.run([sys.executable, str(ENGINE_DIR / "validate_drawio.py"), str(path)],
                                capture_output=True, text=True)
        return (result.stdout + result.stderr).strip()


def _cell(cell_id, value, style, x, y, width, height, parent="1"):
    return (f'<mxCell id="{cell_id}" value="{escape(value, {chr(34): "&quot;"})}" style="{style}" '
            f'vertex="1" parent="{parent}"><mxGeometry x="{x}" y="{y}" width="{width}" height="{height}" '
            f'as="geometry" /></mxCell>')


def render_erd(title: str, boxes: list[dict], links: list[dict], show_card_text: bool = True) -> str:
    """Crow's-foot ERD: the engine lays out entity boxes as classes, then each edge gets ER end markers.

    boxes: {id, name, rows}; links: {a, b, card_a, card_b, label}. Cardinality is also written as text because the
    grading prompt only sees labels, not arrowhead styles.
    """
    relations = []
    for link in links:
        label = link.get("label", "")
        if show_card_text and link.get("card_a"):
            label = f"{label} ({link['card_a']} : {link['card_b']})".strip()
        relations.append({"type": "association", "from": link["a"], "to": link["b"],
                          **({"label": label} if label else {})})
    spec = {"diagram": "class", "title": title,
            "elements": [{"id": box["id"], "type": "class", "name": box["name"], "attributes": box.get("rows", [])}
                         for box in boxes], "relations": relations}
    tree, root = _model_root(render_spec(spec))
    edges = [cell for cell in root if cell.get("edge") == "1"]
    for cell, link in zip(edges, links, strict=True):
        tokens = [token for token in (cell.get("style") or "").split(";") if token and not token.split("=")[0] in
                  ("endArrow", "startArrow", "endFill", "startFill")]
        tokens += [f"startArrow={CROW_ENDS.get(link.get('card_a'), 'none')}",
                   f"endArrow={CROW_ENDS.get(link.get('card_b'), 'none')}", "startFill=0", "endFill=0"]
        cell.set("style", ";".join(tokens) + ";")
    return ET.tostring(tree.getroot(), encoding="unicode")


def _model_root(xml: str):
    tree = ET.ElementTree(ET.fromstring(xml))
    return tree, tree.getroot().find(".//mxGraphModel/root")


def _bounds(root):
    right, bottom = 0.0, 0.0
    for geometry in root.iter("mxGeometry"):
        if geometry.get("relative") == "1":
            continue
        x = float(geometry.get("x", 0)) + float(geometry.get("width", 0))
        y = float(geometry.get("y", 0)) + float(geometry.get("height", 0))
        right, bottom = max(right, x), max(bottom, y)
    return right, bottom


def add_note(xml: str, text: str) -> str:
    tree, root = _model_root(xml)
    _, bottom = _bounds(root)
    root.append(ET.fromstring(_cell("note1", text, "shape=note;whiteSpace=wrap;html=1;size=14;", 20, bottom + 40,
                                    420, 70)))
    return ET.tostring(tree.getroot(), encoding="unicode")


def add_shapes(xml: str, shapes: list[dict], edges: list[tuple[str, str, str]]) -> str:
    """Append shapes {id, value, style, w, h} in a row under the diagram, plus edges (source, target, label)."""
    tree, root = _model_root(xml)
    _, bottom = _bounds(root)
    x = 40
    for shape in shapes:
        root.append(ET.fromstring(_cell(shape["id"], shape["value"], shape["style"], x, bottom + 60,
                                        shape.get("w", 160), shape.get("h", 70))))
        x += shape.get("w", 160) + 60
    for index, (source, target, label) in enumerate(edges, 1):
        root.append(ET.fromstring(
            f'<mxCell id="x{index}" value="{escape(label)}" style="html=1;endArrow=classic;" edge="1" parent="1" '
            f'source="{source}" target="{target}"><mxGeometry relative="1" as="geometry" /></mxCell>'))
    return ET.tostring(tree.getroot(), encoding="unicode")


def remove_boundary(xml: str) -> str:
    """Drop the use case system boundary; the engine keeps use cases as top-level cells."""
    tree, root = _model_root(xml)
    root.remove(next(cell for cell in root if cell.get("id") == "system_boundary"))
    return ET.tostring(tree.getroot(), encoding="unicode")
