"""Embed catalogue texts with the exact ExecuTorch file the phone runs (ADR 0027).

Matches react-native-executorch's createTextEmbedder: the tokenizer adds no special tokens
([CLS]/[SEP]) but keeps tokenizer.json's truncation; ids are fed at their exact length with an
all-ones attention mask, both int64 [1, L]; pooling and normalisation are inside the .pte.

Needs: pip install executorch tokenizers   (executorch brings torch)
Run:   python3 -I scripts/catalog/embed.py <texts.json> <model.pte> <tokenizer.json> <out.json>
"""
import ctypes
import json
import os
import sys
from pathlib import Path

import executorch
import torch
from executorch.runtime import Runtime
from tokenizers import Tokenizer


def load_quantized_kernels() -> None:
    # The pip runtime does not link the quantized kernels (the model's embedding_byte op); loading
    # the shipped library registers them. It sits in executorch/lib beside executorch.dll.
    lib_dir = Path(list(executorch.__path__)[0]) / "lib"
    libs = [p for p in lib_dir.glob("*executorch_kernels_quantized.*") if p.suffix in (".dll", ".so", ".dylib")]
    if len(libs) != 1:
        raise RuntimeError(f"expected one executorch_kernels_quantized library in {lib_dir}, found {len(libs)}")
    if sys.platform == "win32":
        os.add_dll_directory(str(lib_dir))
    ctypes.CDLL(str(libs[0]))


def main(texts_path: str, pte_path: str, tokenizer_path: str, out_path: str) -> None:
    spec = json.loads(Path(texts_path).read_text(encoding="utf-8"))
    tokenizer = Tokenizer.from_file(tokenizer_path)
    load_quantized_kernels()
    method = Runtime.get().load_program(Path(pte_path)).load_method("forward")
    # The phone truncates to the model's largest sequence length; read it from the method's input.
    max_len = method.metadata.input_tensor_meta(0).sizes()[1]

    def embed(text: str) -> list[float]:
        ids = tokenizer.encode(text, add_special_tokens=False).ids[:max_len]
        if not ids:
            raise ValueError(f"text tokenized to zero tokens: {text!r}")
        t_ids = torch.tensor([ids], dtype=torch.int64)
        mask = torch.ones_like(t_ids)
        (out,) = method.execute([t_ids, mask])
        return out.reshape(-1).tolist()

    rows = {r["id"]: embed(r["text"]) for r in spec["rows"]}
    probes = {p: embed(p) for p in spec["probes"]}
    Path(out_path).write_text(
        json.dumps({"model": spec["model"], "version": spec["version"], "rows": rows, "probes": probes}),
        encoding="utf-8",
    )
    print(f"embedded {len(rows)} rows and {len(probes)} probes (max {max_len} tokens)")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(*sys.argv[1:])
