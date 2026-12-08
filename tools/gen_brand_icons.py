#!/usr/bin/env python3
"""KuBuddy 品牌图标生成器（单一母版 → 各尺寸落地）。

为什么要有生成器：
  图标散落在「控制台 public / 官网 public / 品牌配置 data URI」三处，
  手抄必然漂移。这里只认两个母版（logo.svg 圆角版、icon-flat.svg 满幅版），
  其余全部按尺寸渲染，并把官网副本一起写出来、逐字节核对。

用法：
  python3 tools/gen_brand_icons.py                 # 生成到控制台 + 官网
  python3 tools/gen_brand_icons.py --no-site       # 只生成控制台（官网仓不在旁边时）
  python3 tools/gen_brand_icons.py --emit-data-uri /tmp/favicon.txt
                                                   # 顺带导出品牌配置用的 data URI

依赖：cairosvg（pip 即可，纯渲染，不需要浏览器）。
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import shutil
import sys
from pathlib import Path

try:
    import cairosvg
except ImportError:  # pragma: no cover - 依赖缺失时给出可执行的提示
    sys.exit("缺少 cairosvg：pip3 install cairosvg")

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC = REPO_ROOT / "apps" / "web-ele" / "public"
ROUNDED_SVG = PUBLIC / "logo.svg"      # 圆角蓝底 K 标（页内、favicon）
FLAT_SVG = PUBLIC / "icon-flat.svg"    # 满幅蓝底 K 标（iOS / maskable，系统自己切圆角）

# (母版, 像素, 文件名)
TARGETS = [
    (ROUNDED_SVG, 16, "favicon-16.png"),
    (ROUNDED_SVG, 32, "favicon-32.png"),
    (ROUNDED_SVG, 48, "favicon-48.png"),
    (FLAT_SVG, 180, "apple-touch-icon.png"),
    (ROUNDED_SVG, 192, "icon-192.png"),
    (ROUNDED_SVG, 512, "icon-512.png"),
    (FLAT_SVG, 192, "icon-maskable-192.png"),
    (FLAT_SVG, 512, "icon-maskable-512.png"),
]

# 官网只需要其中一份（同名同字节，便于跨仓核对）
SITE_FILES = [
    "favicon-32.png",
    "apple-touch-icon.png",
    "icon-192.png",
    "icon-512.png",
    "icon-maskable-512.png",
]


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def render(svg: Path, px: int, out: Path) -> None:
    cairosvg.svg2png(
        url=str(svg),
        write_to=str(out),
        output_width=px,
        output_height=px,
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--site-dir", default=None, help="官网 public 目录（默认 ../kubuddy/src/.vuepress/public）")
    parser.add_argument("--no-site", action="store_true", help="不写官网副本")
    parser.add_argument("--emit-data-uri", default=None, help="把 512 图标写成 data URI 文本（品牌配置用）")
    args = parser.parse_args()

    for svg in (ROUNDED_SVG, FLAT_SVG):
        if not svg.exists():
            sys.exit(f"母版缺失：{svg}")

    print("=== 渲染（控制台） ===")
    for svg, px, name in TARGETS:
        out = PUBLIC / name
        render(svg, px, out)
        print(f"  {name:<26} {px:>3}px  {out.stat().st_size:>6}B  sha256:{sha(out)}")

    if not args.no_site:
        site_dir = (
            Path(args.site_dir)
            if args.site_dir
            else REPO_ROOT.parent / "kubuddy" / "src" / ".vuepress" / "public"
        )
        if not site_dir.is_dir():
            print(f"!! 官网 public 目录不存在，跳过：{site_dir}")
        else:
            print("=== 同步（官网） ===")
            # favicon.svg 的源是圆角母版 logo.svg（控制台 public 里另有一份去掉 a11y 属性的同名文件）
            pairs = {name: PUBLIC / name for name in SITE_FILES}
            pairs["favicon.svg"] = ROUNDED_SVG
            for name, src in pairs.items():
                shutil.copy2(src, site_dir / name)
            for name, src in pairs.items():
                same = sha(src) == sha(site_dir / name)
                print(f"  {name:<26} {'同字节' if same else '不一致!!'}  sha256:{sha(site_dir / name)}")
                if not same:
                    return 1

    if args.emit_data_uri:
        png = (PUBLIC / "icon-512.png").read_bytes()
        uri = "data:image/png;base64," + base64.b64encode(png).decode()
        Path(args.emit_data_uri).write_text(uri, encoding="utf-8")
        print(f"=== data URI ===\n  {args.emit_data_uri}  {len(uri)} chars")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
