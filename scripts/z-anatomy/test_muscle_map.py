"""Sanity checks for Z-Anatomy → taxonomy leaf mapping."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))

from muscle_map import SLUGS, slug_for


def test_design_muscles() -> None:
    assert slug_for("Clavicular head of pectoralis major muscle.l") == "upper-chest"
    assert slug_for("Short head of biceps brachii.r") == "biceps-short-head"
    assert slug_for("Long head of biceps femoris.l") == "biceps-femoris-long-head"
    assert slug_for("Latissimus dorsi muscle.l") == "latissimus-dorsi"
    assert slug_for("Tensor fasciae latae.l") == "tensor-fasciae-latae"
    assert slug_for("Extensor hallucis longus.l") == "extensor-hallucis-longus"
    assert slug_for("Rectus abdominis muscle.l") == "rectus-abdominis"
    # Gym upper/lower traps follow measured +Y, not Z-Anatomy's Descending/Ascending
    # labels (those two names are swapped in this blend vs TA2).
    assert slug_for("Ascending part of trapezius muscle.l") == "upper-traps"
    assert slug_for("Descending part of trapezius muscle.r") == "lower-traps"
    assert slug_for("Transverse part of trapezius muscle.l") == "mid-traps"
    assert slug_for("Subtendinous bursa of trapezius muscle.l") is None
    assert slug_for("Pectoralis major muscle.ol") is None
    assert slug_for("Zygomaticus major muscle.l") is None
    assert slug_for("Psoas major.l") == "psoas-major"
    assert slug_for("Iliacus muscle.r") == "iliacus"
    assert slug_for("Sternocleidomastoid muscle.l") == "sternocleidomastoid"
    assert "upper-chest" in SLUGS
    assert len(SLUGS) == 103


def test_atlas_audit() -> None:
    import subprocess

    audit = Path(__file__).resolve().parent / "audit-muscle-atlas.py"
    assets = Path(__file__).resolve().parents[2] / "apps" / "mobile" / "assets" / "body"
    subprocess.check_call([sys.executable, str(audit), "--assets", str(assets)])


if __name__ == "__main__":
    test_design_muscles()
    test_atlas_audit()
    print("ok")
