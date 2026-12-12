"""The desktop helper's reader (ARCHITECTURE.md §5d "A second reading on the desktop").

RapidOCR with the PP-OCRv5 server models, on the GPU through PyTorch: the reader the bake-off
chose (0.32 s a frame on an RTX 3070, and no junk in 427 judged strings).

Spoken to over stdin and stdout, one JSON object per line, by apps/helper/src/engine.ts:

    -> {"paths": ["C:/.../f0.png", ...]}
    <- {"results": [[{"text": ..., "confidence": ..., "box": {"x", "y", "w", "h"}}, ...], ...]}

Boxes are fractions of the frame, the shape the reconciler takes. A frame that cannot be read
answers an empty list, as a frame with no text would; the helper's plan treats both alike.
"""

import json
import sys
import warnings

# PyTorch's deprecation notices are not news to the person reading tonight's log.
warnings.filterwarnings("ignore")

from PIL import Image
from rapidocr import EngineType, ModelType, OCRVersion, RapidOCR

ENGINE = "rapidocr-ppocrv5-server"


def make_reader():
    eng = RapidOCR(
        params={
            "Global.use_cls": False,
            "Global.log_level": "error",
            "Det.engine_type": EngineType.TORCH,
            "Rec.engine_type": EngineType.TORCH,
            "Cls.engine_type": EngineType.TORCH,
            "EngineConfig.torch.use_cuda": True,
            "Det.ocr_version": OCRVersion.PPOCRV5,
            "Rec.ocr_version": OCRVersion.PPOCRV5,
            "Det.model_type": ModelType.SERVER,
            "Rec.model_type": ModelType.SERVER,
        }
    )

    def read(path):
        with Image.open(path) as im:
            w, h = im.size
        r = eng(path)
        if r.boxes is None:
            return []
        lines = []
        for points, text, score in zip(r.boxes, r.txts, r.scores):
            xs = [float(p[0]) for p in points]
            ys = [float(p[1]) for p in points]
            x0, y0 = max(0.0, min(xs)), max(0.0, min(ys))
            x1, y1 = min(float(w), max(xs)), min(float(h), max(ys))
            if not text.strip():
                continue
            lines.append(
                {
                    "text": text.strip(),
                    "confidence": max(0.0, min(1.0, float(score))),
                    "box": {
                        "x": x0 / w,
                        "y": y0 / h,
                        "w": max(0.0, x1 - x0) / w,
                        "h": max(0.0, y1 - y0) / h,
                    },
                }
            )
        return lines

    return read


def main():
    import torch

    if not torch.cuda.is_available():
        print(json.dumps({"error": "CUDA is not available to PyTorch"}), flush=True)
        return 1

    read = make_reader()
    print(json.dumps({"ready": True, "engine": ENGINE}), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request = json.loads(line)
        results = []
        for path in request.get("paths", []):
            try:
                results.append(read(path))
            except Exception as error:  # one unreadable frame is not a reason to stop
                print(f"frame unreadable: {type(error).__name__}", file=sys.stderr, flush=True)
                results.append([])
        print(json.dumps({"results": results}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
