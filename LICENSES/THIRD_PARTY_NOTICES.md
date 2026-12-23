# Third-party notices: stitching engines

This is an engineering summary, not legal advice. Have counsel confirm it before a commercial launch.

## `ai_stitcher` engine (`BORING360_STITCH_ENGINE=ai`)

| Component | What we use | Licence | Commercial use |
|---|---|---|---|
| ALIKED | Keypoint detector code and weights (`ALIKED(max_num_keypoints=2048)`) | BSD-3-Clause, © 2022 Zhao Xiaoming | Yes. Ship the notice in [ALIKED-BSD-3-Clause.txt](ALIKED-BSD-3-Clause.txt) with any binary or app redistribution. |
| LightGlue | Matcher code and `features="aliked"` weights, pinned at commit `5a650c44` | Apache-2.0, © 2023 ETH Zurich | Yes. Keep the Apache-2.0 licence and the NOTICE. |
| Kornia | `kornia.feature.LoFTR` wrapper | Apache-2.0 | Yes |
| LoFTR | Model code (zju3dv/LoFTR) | Apache-2.0 | Yes |
| **LoFTR `indoor_new` weights** | Fallback matcher, used only for pairs with fewer than 35 inliers | Trained on **ScanNet**. The ScanNet Terms of Use restrict the dataset to non-commercial research and education. | **Unclear. Treat as not cleared.** See the caveat below. |
| OpenCV `cv2.detail` | Gain compensation, graph-cut seams, multi-band blending | Apache-2.0 (OpenCV 4.5 and later) | Yes |
| SciPy | `least_squares` bundle adjustment | BSD-3-Clause | Yes |
| YuNet face detector | `weights/privacy/face_detection_yunet_2023mar.onnx` (OpenCV model zoo), used by `privacy_blur.py` | MIT | Yes |
| LPD-YuNet plate detector | `weights/privacy/license_plate_detection_lpd_yunet_2023mar.onnx` (OpenCV model zoo, by watrix.ai), used by `privacy_blur.py` | Apache-2.0 | Yes |

### Community globe (mobile app)

| Component | Used for | Licence | Commercial use |
|---|---|---|---|
| three.js | Drawing the globe (`mobile/src/components/communityGlobeHtml.ts`) | MIT | Yes |
| Natural Earth, through `world-atlas` | Shape of the land. No country borders are drawn | Public domain | Yes |
| MapLibre GL JS | The community map (`mobile/src/components/communityMapHtml.ts`) | BSD-3-Clause | Yes. The notice stays in the built page |
| OpenFreeMap | Map tiles, fonts and icons, loaded from tiles.openfreemap.org. The colours in `mobile/globe/map-style.json` are based on its "bright" style | Free public service, no key and no guarantee | Yes. Keep the credit on the map |
| OpenStreetMap, through OpenMapTiles | Map data. No borders are drawn | ODbL (data), CC BY 4.0 (OpenMapTiles schema) | Yes. Credit OpenStreetMap contributors and OpenMapTiles on the map |
| GeoNames, through `all-the-cities` | City names and coordinates (`mobile/src/services/cityList.ts`) | CC BY 4.0 (credit GeoNames) | Yes |

### LoFTR weights caveat

The Apache-2.0 licence covers the LoFTR *code*. It does not say whether weights trained on ScanNet inherit
ScanNet's non-commercial terms, and no court or licensor has settled that. Until counsel clears it:

- `BORING360_LOFTR_WEIGHTS=off` disables the fallback. The engine still runs on ALIKED + LightGlue, and
  pairs below 35 inliers rely on the gyro prior plus the LightGlue matches they have.
- `BORING360_LOFTR_WEIGHTS=outdoor` uses the MegaDepth-trained weights. MegaDepth is built from
  Flickr photos under mixed Creative Commons licences, so this is a different risk, not no risk.
- The best long-term option is a fallback fine-tuned on Boring360's own captures.

## Current engine (`BORING360_STITCH_ENGINE=hugin`, the default)

- **SuperPoint** weights and the inference file `lightglue/superpoint.py` are covered by Magic Leap's
  restrictive licence (*"a different, restrictive license"*, according to the LightGlue README). It is
  non-commercial. The current Hugin pipeline (`deep_matcher.py`) still uses SuperPoint, and so do its
  baked image weights.
- Hugin and enblend are GPL. They run as separate command-line programs, not linked into our code.
- YOLOv8n-seg (Ultralytics) is AGPL-3.0, or available under an Ultralytics Enterprise licence. Only the
  current pipeline and the number plate blur (`privacy_blur.py`, to find vehicles) use it.
