"""Makes the pictures for the Shikara page change from photos-original/dal-lake-shikara.webp:
the boat on its own, the lake without it, and a soft-focus lake.
Only needed again if the photo changes. Run: pip install opencv-python numpy, then python scripts/shikara.py
"""
import cv2
import numpy as np

OUT = "src/assets/shikara"
UP = 6  # the boat is small in the photo, so it is cut out and saved six times larger
X0, Y0, X1, Y1 = 370, 880, 540, 1085  # the part of the photo with the boat, its oars and its reflection

photo = cv2.imread("photos-original/dal-lake-shikara.webp")
H, W = photo.shape[:2]
assert (W, H) == (853, 1844), "The outlines below are for the 853 x 1844 photo"

part = cv2.resize(photo[Y0:Y1, X0:X1], None, fx=UP, fy=UP, interpolation=cv2.INTER_LANCZOS4)
part = cv2.bilateralFilter(part, 9, 22, 7)  # smooths the photo's compression marks but keeps edges


def shape(*polygons):
    mask = np.zeros(part.shape[:2], np.uint8)
    for points in polygons:
        cv2.fillPoly(mask, [np.array(points, np.int32) - [0, (Y0 - 870) * UP]], 255)
    return mask


# Drawn a little outside the real edges, in enlarged pixels counted from row 870 of the photo.
near = shape(
    [[620, 128], [822, 280], [795, 350], [790, 560], [765, 640], [800, 720], [812, 1085], [720, 1150], [650, 1215], [610, 1235], [570, 1200],
     [455, 1115], [400, 1050], [385, 960], [378, 790], [395, 640], [395, 500], [415, 440], [410, 355], [378, 325], [395, 285]],
    [[80, 470], [200, 470], [420, 505], [420, 535], [200, 525], [80, 515]],
    [[770, 490], [850, 510], [920, 520], [925, 555], [860, 580], [775, 590]],
    [[80, 605], [190, 600], [250, 630], [250, 655], [180, 670], [80, 665]],
)
b, g, r = [c.astype(np.float32) for c in cv2.split(part)]
light = (b + g + r) / 3
water = (b > r + 18) & (light > 72) | (light > 150) & (b > r - 4)  # blue, or cloud reflected as white
guess = np.where(near == 0, cv2.GC_BGD, np.where(water, cv2.GC_PR_BGD, cv2.GC_PR_FGD)).astype(np.uint8)
guess[(near > 0) & (light < 45)] = cv2.GC_FGD
cv2.grabCut(part, guess, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
mask = np.where((guess == cv2.GC_FGD) | (guess == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

# Water seen through the window and past the right oar.
top = np.arange(part.shape[0])[:, None] < (968 - Y0) * UP
mask[top & (b > r + 22) & (light > 88)] = 0

# Drop specks, fill pinholes. The opening under the roof stays open, so the lake shows through it.
n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] < 900: mask[labels == i] = 0
n, labels, stats, _ = cv2.connectedComponentsWithStats(255 - mask)
for i in range(1, n):
    if stats[i, cv2.CC_STAT_AREA] < 500: mask[labels == i] = 255

alpha = cv2.GaussianBlur(cv2.erode(mask, np.ones((3, 3), np.uint8)), (0, 0), 2.2).astype(np.float32) / 255
# The reflection is part of the water: slightly see-through, and gone before the picture ends.
row = np.arange(part.shape[0], dtype=np.float32) / UP + Y0
alpha *= np.interp(row, [972, 990, 1050, 1078], [1, 0.86, 0.6, 0])[:, None]

# Blue water mixed into the edge pixels would show as an outline, so carry the boat's own colour outwards.
solid = cv2.erode(mask, np.ones((9, 9), np.uint8))
colour = cv2.inpaint(cv2.resize(part, None, fx=0.5, fy=0.5), cv2.resize(255 - solid, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_NEAREST) & cv2.resize(cv2.dilate(mask, np.ones((25, 25), np.uint8)), None, fx=0.5, fy=0.5, interpolation=cv2.INTER_NEAREST), 5, cv2.INPAINT_TELEA)
colour = cv2.resize(colour, (part.shape[1], part.shape[0]), interpolation=cv2.INTER_CUBIC)
inside = cv2.GaussianBlur(solid, (0, 0), 1.5).astype(np.float32)[..., None] / 255
boat = part * inside + colour * (1 - inside)
boat = np.clip(boat * 1.35 - cv2.GaussianBlur(boat, (0, 0), 5) * 0.35, 0, 255)
cv2.imwrite(f"{OUT}/shikara.webp", np.dstack([boat, alpha * 255]).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 86])

# The lake without the boat: the water beside it, mirrored in from both sides and blended.
lake = photo.astype(np.float32).copy()
left, right, width = 378, 534, 156
from_left = lake[:, left - width:left][:, ::-1]
from_right = lake[:, right:right + width][:, ::-1]
t = np.linspace(0, 1, width, dtype=np.float32)
t = (t * t * (3 - 2 * t))[None, :, None]
fill = lake.copy()
fill[:, left:right] = from_left * (1 - t) + from_right * t
# Mirroring already meets the photo at both sides, so only the top and bottom need easing in.
rows = np.arange(H, dtype=np.float32)
ease = np.interp(rows, [880, 891, 1078, 1096], [0, 1, 1, 0])[:, None, None]
lake = lake * (1 - ease) + fill * ease
big = cv2.resize(np.clip(lake, 0, 255).astype(np.uint8), None, fx=2, fy=2, interpolation=cv2.INTER_LANCZOS4)
big = cv2.bilateralFilter(big, 5, 14, 5)
cv2.imwrite(f"{OUT}/lake.webp", big, [cv2.IMWRITE_WEBP_QUALITY, 74])
blurred = cv2.resize(cv2.GaussianBlur(np.clip(lake, 0, 255).astype(np.uint8), (0, 0), 5), (320, round(320 * H / W)), interpolation=cv2.INTER_AREA)
cv2.imwrite(f"{OUT}/lake-soft.webp", blurred, [cv2.IMWRITE_WEBP_QUALITY, 70])
