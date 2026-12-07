"""Dermoscopic RGB/HSV ABCDE feature extraction and HAM10000 dataset preparation."""
from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data"
SKIN_RAW_DIR = DATA_DIR / "skin"
SKIN_CSV = DATA_DIR / "skin.csv"

# Exact Kaggle kmader/skin-cancer-mnist-ham10000 integer label -> dx mapping verified against HAM10000_metadata.csv
HAM_LABEL_TO_DX = {
    0: "akiec",
    1: "bcc",
    2: "bkl",
    3: "df",
    4: "nv",
    5: "vasc",
    6: "mel",
}

HAM_MALIGNANT_DX = {"akiec", "bcc", "mel"}

SKIN_DX_INFO = {
    "mel": {"name": "Mélanome", "malignant": True, "severity": "Haute vigilance"},
    "bcc": {"name": "Carcinome basocellulaire", "malignant": True, "severity": "Haute vigilance"},
    "akiec": {"name": "Kératose actinique / Carcinome in situ", "malignant": True, "severity": "Lésion précancéreuse"},
    "bkl": {"name": "Kératose séborrhéique bénigne", "malignant": False, "severity": "Bénin"},
    "nv": {"name": "Naevus mélanocytaire", "malignant": False, "severity": "Bénin"},
    "df": {"name": "Dermatofibrome", "malignant": False, "severity": "Bénin"},
    "vasc": {"name": "Lésion vasculaire", "malignant": False, "severity": "Bénin"},
}

SKIN_FEATURE_LABELS = {
    "r_mean": "Intensité canal Rouge moyen",
    "g_mean": "Intensité canal Vert moyen",
    "b_mean": "Intensité canal Bleu moyen",
    "r_std": "Dispersion chromatique Rouge",
    "g_std": "Dispersion chromatique Vert",
    "b_std": "Dispersion chromatique Bleu",
    "r_q15": "Pigment sombre (Rouge Q15)",
    "r_q85": "Luminosité périphérique (Rouge Q85)",
    "g_q15": "Pigment sombre (Vert Q15)",
    "g_q85": "Luminosité périphérique (Vert Q85)",
    "b_q15": "Pigment sombre (Bleu Q15)",
    "b_q85": "Luminosité périphérique (Bleu Q85)",
    "hue_mean": "Teinte dermatoscopique moyenne (Hue)",
    "hue_std": "Polychromie / variation de teinte",
    "sat_mean": "Saturation pigmentaire moyenne",
    "sat_std": "Contraste de saturation",
    "val_mean": "Luminosité moyenne (Value)",
    "val_std": "Contraste global de luminance",
    "dark_pigment_frac": "Surface très sombre (mélanine dense)",
    "erythema_index": "Indice d'érythème / rougeur (R - G)",
    "blue_white_veil": "Indice voile bleu-gris (R - B)",
    "melanin_heterogeneity": "Hétérogénéité pigmentaire multi-teintes",
    "center_r": "Rouge au centre de la lésion",
    "center_g": "Vert au centre de la lésion",
    "center_b": "Bleu au centre de la lésion",
    "border_contrast_r": "Contraste bordure/centre (Rouge)",
    "border_contrast_g": "Contraste bordure/centre (Vert)",
    "border_contrast_b": "Contraste bordure/centre (Bleu)",
    "radial_grad_mean": "Gradient radial de bordure",
    "radial_grad_p90": "Netteté maximale de bordure (P90)",
    "asym_lr": "Asymétrie gauche-droite (ABCDE-A)",
    "asym_tb": "Asymétrie haut-bas (ABCDE-A)",
    "asym_diag": "Asymétrie diagonale (ABCDE-A)",
    "quadrant_var": "Dispersion inter-quadrants",
    "edge_dx": "Énergie contours horizontaux",
    "edge_dy": "Énergie contours verticaux",
    "edge_laplacian": "Irrégularité texturale (Laplacien)",
    "center_chroma_std": "Variance chromatique centrale",
    "border_hue_diff": "Décalage teinte bordure/centre",
    "aspect_pigment_ratio": "Ratio pigment central vs périphérie",
}


def _rgb_to_hsv_batch(arr: np.ndarray) -> np.ndarray:
    """Vectorized RGB [0..1] (N, H, W, 3) -> HSV [0..1] (N, H, W, 3)."""
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    maxc = np.maximum(np.maximum(r, g), b)
    minc = np.minimum(np.minimum(r, g), b)
    diff = maxc - minc
    eps = 1e-6

    hue = np.zeros_like(maxc)
    mask = diff > eps
    rm = (maxc == r) & mask
    gm = (maxc == g) & mask
    bm = (maxc == b) & mask
    hue[rm] = ((g[rm] - b[rm]) / diff[rm]) % 6.0
    hue[gm] = ((b[gm] - r[gm]) / diff[gm]) + 2.0
    hue[bm] = ((r[bm] - g[bm]) / diff[bm]) + 4.0
    hue = (hue / 6.0) % 1.0

    sat = np.where(maxc > eps, diff / np.maximum(maxc, eps), 0.0)
    return np.stack([hue, sat, maxc], axis=-1)


def extract_skin_features_batch(images_hwc_uint8: np.ndarray) -> pd.DataFrame:
    """Extract 40 standardized dermoscopic ABCDE descriptors from (N, 28, 28, 3) RGB uint8 arrays."""
    imgs = np.asarray(images_hwc_uint8, dtype=np.float32) / 255.0
    if imgs.ndim == 3:
        imgs = imgs[None, ...]
    n, h, w, _ = imgs.shape
    flat = imgs.reshape(n, h * w, 3)

    r_flat, g_flat, b_flat = flat[..., 0], flat[..., 1], flat[..., 2]
    hsv = _rgb_to_hsv_batch(imgs)
    h_ch, s_ch, v_ch = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    lum = 0.299 * imgs[..., 0] + 0.587 * imgs[..., 1] + 0.114 * imgs[..., 2]

    # Center box (rows 7..21, cols 7..21 for 28x28) vs outer border ring
    y0, y1 = h // 4, (3 * h) // 4
    x0, x1 = w // 4, (3 * w) // 4
    border_mask = np.ones((h, w), dtype=bool)
    border_mask[y0:y1, x0:x1] = False

    center_rgb = imgs[:, y0:y1, x0:x1, :]
    border_rgb = imgs[:, border_mask, :]
    center_mean = center_rgb.mean(axis=(1, 2))
    border_mean = border_rgb.mean(axis=1)

    center_hue = h_ch[:, y0:y1, x0:x1].mean(axis=(1, 2))
    border_hue = h_ch[:, border_mask].mean(axis=1)

    # Spatial gradients & Laplacian irregularity
    dx = np.abs(np.diff(lum, axis=2)).mean(axis=(1, 2))
    dy = np.abs(np.diff(lum, axis=1)).mean(axis=(1, 2))
    lap = np.abs(
        lum[:, 1:-1, 1:-1] * 4.0
        - lum[:, :-2, 1:-1]
        - lum[:, 2:, 1:-1]
        - lum[:, 1:-1, :-2]
        - lum[:, 1:-1, 2:]
    ).mean(axis=(1, 2))

    gy, gx = np.gradient(lum, axis=(1, 2))
    grad_mag = np.sqrt(gx * gx + gy * gy)
    border_grad = grad_mag[:, border_mask]

    # Asymmetry (L-R, T-B, 180-deg diagonal, quadrant dispersion)
    asym_lr = np.abs(imgs - imgs[:, :, ::-1, :]).mean(axis=(1, 2, 3))
    asym_tb = np.abs(imgs - imgs[:, ::-1, :, :]).mean(axis=(1, 2, 3))
    asym_diag = np.abs(imgs - imgs[:, ::-1, ::-1, :]).mean(axis=(1, 2, 3))

    mh, mw = h // 2, w // 2
    q1 = lum[:, :mh, :mw].mean(axis=(1, 2))
    q2 = lum[:, :mh, mw:].mean(axis=(1, 2))
    q3 = lum[:, mh:, :mw].mean(axis=(1, 2))
    q4 = lum[:, mh:, mw:].mean(axis=(1, 2))
    quad_var = np.stack([q1, q2, q3, q4], axis=1).std(axis=1)

    data = {
        "r_mean": r_flat.mean(axis=1),
        "g_mean": g_flat.mean(axis=1),
        "b_mean": b_flat.mean(axis=1),
        "r_std": r_flat.std(axis=1),
        "g_std": g_flat.std(axis=1),
        "b_std": b_flat.std(axis=1),
        "r_q15": np.quantile(r_flat, 0.15, axis=1),
        "r_q85": np.quantile(r_flat, 0.85, axis=1),
        "g_q15": np.quantile(g_flat, 0.15, axis=1),
        "g_q85": np.quantile(g_flat, 0.85, axis=1),
        "b_q15": np.quantile(b_flat, 0.15, axis=1),
        "b_q85": np.quantile(b_flat, 0.85, axis=1),
        "hue_mean": h_ch.reshape(n, -1).mean(axis=1),
        "hue_std": h_ch.reshape(n, -1).std(axis=1),
        "sat_mean": s_ch.reshape(n, -1).mean(axis=1),
        "sat_std": s_ch.reshape(n, -1).std(axis=1),
        "val_mean": v_ch.reshape(n, -1).mean(axis=1),
        "val_std": v_ch.reshape(n, -1).std(axis=1),
        "dark_pigment_frac": (v_ch.reshape(n, -1) < 0.38).mean(axis=1),
        "erythema_index": (r_flat - g_flat).mean(axis=1),
        "blue_white_veil": (r_flat - b_flat).mean(axis=1),
        "melanin_heterogeneity": flat.std(axis=(1, 2)),
        "center_r": center_mean[:, 0],
        "center_g": center_mean[:, 1],
        "center_b": center_mean[:, 2],
        "border_contrast_r": border_mean[:, 0] - center_mean[:, 0],
        "border_contrast_g": border_mean[:, 1] - center_mean[:, 1],
        "border_contrast_b": border_mean[:, 2] - center_mean[:, 2],
        "radial_grad_mean": border_grad.mean(axis=1),
        "radial_grad_p90": np.quantile(border_grad, 0.90, axis=1),
        "asym_lr": asym_lr,
        "asym_tb": asym_tb,
        "asym_diag": asym_diag,
        "quadrant_var": quad_var,
        "edge_dx": dx,
        "edge_dy": dy,
        "edge_laplacian": lap,
        "center_chroma_std": center_rgb.std(axis=(1, 2, 3)),
        "border_hue_diff": np.abs(border_hue - center_hue),
        "aspect_pigment_ratio": (center_mean.mean(axis=1) + 1e-4) / (border_mean.mean(axis=1) + 1e-4),
    }
    return pd.DataFrame({k: np.round(v.astype(np.float64), 6) for k, v in data.items()})


def extract_skin_features_from_bytes(image_bytes: bytes) -> tuple[pd.DataFrame, dict]:
    """Decode any uploaded/camera lesion image, fit to 28x28 RGB, and return (feature_df, image_summary)."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        orig_w, orig_h = img.size
        rgb = ImageOps.exif_transpose(img).convert("RGB")
        resized = ImageOps.fit(rgb, (28, 28), method=Image.Resampling.LANCZOS)
        arr = np.asarray(resized, dtype=np.uint8)

    df = extract_skin_features_batch(arr)
    summary = {
        "width": int(orig_w),
        "height": int(orig_h),
        "asym_score": round(float(df["asym_lr"].iloc[0] + df["asym_tb"].iloc[0]) / 2.0, 3),
        "dark_pigment_pct": round(float(df["dark_pigment_frac"].iloc[0]) * 100.0, 1),
        "color_variation": round(float(df["melanin_heterogeneity"].iloc[0]), 3),
    }
    return df, summary


def prepare_skin_dataset(force: bool = False) -> Path:
    """Build data/skin.csv and 3 sample demo images from HAM10000 hmnist_28_28_RGB.csv."""
    if SKIN_CSV.exists() and not force:
        return SKIN_CSV

    raw_csv = SKIN_RAW_DIR / "hmnist_28_28_RGB.csv"
    if not raw_csv.exists():
        import kagglehub
        import shutil

        SKIN_RAW_DIR.mkdir(parents=True, exist_ok=True)
        dl = kagglehub.dataset_download("kmader/skin-cancer-mnist-ham10000", path="hmnist_28_28_RGB.csv")
        shutil.copy2(dl, raw_csv)
        dl_meta = kagglehub.dataset_download("kmader/skin-cancer-mnist-ham10000", path="HAM10000_metadata.csv")
        shutil.copy2(dl_meta, SKIN_RAW_DIR / "HAM10000_metadata.csv")

    raw_df = pd.read_csv(raw_csv)
    labels = raw_df["label"].astype(int).to_numpy()
    pixels = raw_df.drop(columns=["label"]).to_numpy(dtype=np.uint8).reshape(-1, 28, 28, 3)

    features_df = extract_skin_features_batch(pixels)
    dx_codes = [HAM_LABEL_TO_DX[int(lbl)] for lbl in labels]
    features_df["target"] = [1 if dx in HAM_MALIGNANT_DX else 0 for dx in dx_codes]
    features_df.to_csv(SKIN_CSV, index=False)

    # Export clean representative lesion samples for frontend gallery/demo upload testing
    samples_dir = ROOT / "frontend" / "public" / "skin-samples"
    samples_dir.mkdir(parents=True, exist_ok=True)
    for sample_name, lbl_idx in [("melanoma_sample.png", 6), ("bcc_sample.png", 1), ("nevus_sample.png", 4)]:
        matches = np.where(labels == lbl_idx)[0]
        if len(matches) > 0:
            chosen = pixels[int(matches[min(5, len(matches) - 1)])]
            img = Image.fromarray(chosen, mode="RGB").resize((224, 224), Image.Resampling.BICUBIC)
            img.save(samples_dir / sample_name)

    return SKIN_CSV


if __name__ == "__main__":
    out = prepare_skin_dataset(force=True)
    df_out = pd.read_csv(out)
    print(f"Built {out} shape={df_out.shape}, positive_rate={df_out['target'].mean():.4f}")
