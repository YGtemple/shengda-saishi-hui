#!/usr/bin/env python3
# 生成 PWA / Web 图标：icon-192.png、icon-512.png、icon-maskable-512.png。
# 零第三方服务依赖；使用 Pillow（环境已具备）。图形与 src/index.html 内联 SVG 保持同一配色与奖杯造型。
# 用法：python3 tools/gen-icons.py
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

GREEN = "#4a6b52"
WHITE = "#ffffff"
GOLD = "#d9a441"


def draw_glyph(draw: ImageDraw.ImageDraw, s: int, scale: float = 1.0) -> None:
    """在 s×s 画布中央绘制奖杯 glyph；scale 控制 glyph 相对画布的占比（maskable 留安全边距）。"""
    # 以 512 坐标系为基准，再按 scale 缩放到画布
    base = 512
    cx, cy = base / 2, base / 2
    pad = (base - base * scale) / 2

    def X(x: float) -> float:
        return pad + x * scale

    def Y(y: float) -> float:
        return pad + y * scale

    sw = max(3, int(22 * scale))  # 描边粗细

    # 杯身（白色描边）：左右杯壁 + 杯口 + 弧底
    cup_l, cup_r, cup_t = 176, 336, 128
    cup_b_top, cup_b_bot = 236, 256
    # 杯壁
    draw.line([(X(cup_l), Y(cup_t)), (X(cup_l), Y(cup_b_top))], fill=WHITE, width=sw)
    draw.line([(X(cup_r), Y(cup_t)), (X(cup_r), Y(cup_b_top))], fill=WHITE, width=sw)
    # 杯口
    draw.line([(X(cup_l), Y(cup_t)), (X(cup_r), Y(cup_t))], fill=WHITE, width=sw)
    # 杯底（椭圆弧近似：下半圆）
    draw.arc(
        [X(cup_l), Y(cup_b_top - 28), X(cup_r), Y(cup_b_bot + 28)],
        start=10, end=170, fill=WHITE, width=sw,
    )
    # 双耳（白色半椭圆）
    draw.arc(
        [X(136), Y(150), X(186), Y(226)], start=90, end=270, fill=WHITE, width=sw
    )
    draw.arc(
        [X(326), Y(150), X(376), Y(226)], start=-90, end=90, fill=WHITE, width=sw
    )
    # 杯柄 / 底座（金色）
    draw.line([(X(216), Y(368)), (X(296), Y(368))], fill=GOLD, width=sw)
    draw.line([(X(256), Y(368)), (X(256), Y(424))], fill=GOLD, width=sw)
    draw.line([(X(200), Y(424)), (X(312), Y(424))], fill=GOLD, width=sw)


def make_any(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), GREEN)
    d = ImageDraw.Draw(img)
    # 圆角方底（与内联 SVG rx=14/64 一致）
    radius = int(size * 14 / 64)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    img.putalpha(mask)
    glyph = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glyph)
    draw_glyph(gd, size, scale=0.82)
    img.alpha_composite(glyph)
    return img


def make_maskable(size: int) -> Image.Image:
    # maskable：满幅背景，glyph 限制在中央 80% 安全区内
    img = Image.new("RGBA", (size, size), GREEN)
    glyph = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glyph)
    draw_glyph(gd, size, scale=0.62)
    img.alpha_composite(glyph)
    return img


def main() -> None:
    make_any(192).save(OUT / "icon-192.png", "PNG")
    make_any(512).save(OUT / "icon-512.png", "PNG")
    make_maskable(512).save(OUT / "icon-maskable-512.png", "PNG")
    print("图标已生成 →", OUT)
    for p in sorted(OUT.glob("*.png")):
        print(f"  {p.name}: {p.stat().st_size} B")


if __name__ == "__main__":
    main()
