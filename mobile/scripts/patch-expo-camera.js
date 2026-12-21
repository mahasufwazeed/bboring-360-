/**
 * Fixes how expo-camera focuses on Android. Runs after every `npm install` (postinstall) and can be
 * pointed at another checkout: `node scripts/patch-expo-camera.js C:\bp`.
 *
 * The library focuses on the point (1, 1) in view pixels, i.e. the top-left corner of the picture.
 * On the upper row of a scan that corner is plain sky or ceiling: the focus search fails and the lens
 * stays where it stopped, close up, so the photo is badly blurred (19 Dec 2026 scans: sharpness 4,
 * against 600-1600 for the other photos).
 *
 * After this patch:
 * - `autofocus="on"` focuses on the middle of the picture, and if the search fails the lens is set to
 *   the distance that keeps everything from a few metres to the horizon sharp (hyperfocal);
 * - `autofocus="far"` sets that distance directly, without searching;
 * - `autofocus="off"` goes back to the camera's own continuous focus.
 *
 * It only works because package.json builds expo-camera from source. It stops with an error when the
 * library's code is not what it expects, so an update can never drop the fix silently.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const base = path.join(root, 'node_modules/expo-camera/android/src/main/java/expo/modules/camera');
const MARK = 'boring360 focus patch';

function patch(file, edits) {
  const full = path.join(base, file);
  let text = fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  if (text.includes(MARK)) {
    console.log(`expo-camera: ${path.basename(file)} already patched`);
    return;
  }
  for (const [from, to] of edits) {
    if (text.split(from).length !== 2) {
      throw new Error(`expo-camera changed: cannot apply the focus fix to ${file}. Looked for:\n${from}`);
    }
    text = text.replace(from, () => to);
  }
  fs.writeFileSync(full, text);
  console.log(`expo-camera: ${path.basename(file)} patched`);
}

patch('records/CameraRecords.kt', [
  ['  ON("on"),\n  OFF("off")\n}', `  ON("on"),\n  OFF("off"),\n  FAR("far") // ${MARK}\n}`],
]);

patch('ExpoCameraView.kt', [
  [
    'import android.hardware.camera2.CameraCharacteristics\n',
    'import android.hardware.camera2.CameraCharacteristics\nimport android.hardware.camera2.CaptureRequest\n',
  ],
  [
    'import androidx.camera.camera2.interop.Camera2CameraInfo\n',
    'import androidx.camera.camera2.interop.Camera2CameraControl\n' +
      'import androidx.camera.camera2.interop.Camera2CameraInfo\n' +
      'import androidx.camera.camera2.interop.CaptureRequestOptions\n',
  ],
  [
    `        if (field == FocusMode.OFF) {
          it.cancelFocusAndMetering()
        } else {
          startFocusMetering()
        }
`,
    `        focusRequest++ // ${MARK}
        releaseFarFocus()
        when (field) {
          FocusMode.OFF -> it.cancelFocusAndMetering()
          FocusMode.ON -> startFocusMetering()
          FocusMode.FAR -> {
            it.cancelFocusAndMetering()
            holdFarFocus()
          }
        }
`,
  ],
  [
    `        meteringPointFactory.createPoint(1f, 1f),
        FocusMeteringAction.FLAG_AF
      )
        .build()
      it.cameraControl.startFocusAndMetering(action)
    }
  }
`,
    `        meteringPointFactory.createPoint(previewView.width / 2f, previewView.height / 2f, 0.25f),
        FocusMeteringAction.FLAG_AF
      )
        .build()
      val request = focusRequest
      val search = it.cameraControl.startFocusAndMetering(action)
      search.addListener({
        val focused = try {
          search.get().isFocusSuccessful
        } catch (e: Exception) {
          true // cancelled by a newer request, or the camera closed
        }
        if (!focused && request == focusRequest) {
          holdFarFocus()
        }
      }, ContextCompat.getMainExecutor(context))
    }
  }

  private var focusRequest = 0
  private var farFocusHeld = false

  /** Fix the lens at the distance that keeps everything from a few metres to the horizon sharp. */
  @OptIn(ExperimentalCamera2Interop::class)
  private fun holdFarFocus() {
    val current = camera ?: return
    try {
      val info = Camera2CameraInfo.from(current.cameraInfo)
      // 0 or missing: a lens that cannot move
      val closest = info.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE) ?: 0f
      if (closest <= 0f) return
      val hyperfocal = info.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_HYPERFOCAL_DISTANCE) ?: 0f
      Camera2CameraControl.from(current.cameraControl).setCaptureRequestOptions(
        CaptureRequestOptions.Builder()
          .setCaptureRequestOption(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_OFF)
          .setCaptureRequestOption(CaptureRequest.LENS_FOCUS_DISTANCE, hyperfocal.coerceIn(0f, closest))
          .build()
      )
      farFocusHeld = true
    } catch (e: Exception) {
      Log.w("ExpoCamera", "Could not set the far focus", e)
    }
  }

  @OptIn(ExperimentalCamera2Interop::class)
  private fun releaseFarFocus() {
    if (!farFocusHeld) return
    farFocusHeld = false
    camera?.let {
      try {
        Camera2CameraControl.from(it.cameraControl).clearCaptureRequestOptions()
      } catch (e: Exception) {
        Log.w("ExpoCamera", "Could not release the far focus", e)
      }
    }
  }
`,
  ],
]);
