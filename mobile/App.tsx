import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Platform, StyleSheet, ToastAndroid, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { BlurTargetView } from 'expo-blur';
import { StatusBar } from 'expo-status-bar';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthScreen } from './src/components/AuthScreen';
import { DeleteAccountModal } from './src/components/DeleteAccountModal';
import { ExploreScreen } from './src/components/ExploreScreen';
import { GalleryScreen } from './src/components/GalleryScreen';
import { GuidedCaptureScreen } from './src/components/GuidedCaptureScreen';
import { HomeScreen } from './src/components/HomeScreen';
import { ManageAccountScreen } from './src/components/ManageAccountScreen';
import { ManageSubscriptionScreen } from './src/components/ManageSubscriptionScreen';
import { PanoramaViewerModal } from './src/components/PanoramaViewerModal';
import { PublishSheet } from './src/components/PublishSheet';
import { PostureGuideModal } from './src/components/PostureGuideModal';
import { ProfileScreen } from './src/components/ProfileScreen';
import { SplashOverlay } from './src/components/SplashOverlay';
import { StitchingScreen } from './src/components/StitchingScreen';
import { StudioServerModal } from './src/components/StudioServerModal';
import { TabBar, type TabKey } from './src/components/TabBar';
import { WelcomeSlides } from './src/components/WelcomeSlides';
import {
  deleteCaptureDrafts,
  deleteDraftsForJobs,
  linkDraftToJob,
  loadCaptureDrafts,
  newDraftId,
  saveCaptureDraft,
} from './src/services/captureDrafts';
import { autoPublish, setNewScanPrompt } from './src/services/autoPublish';
import { promptForUpdate } from './src/services/updatePrompt';
import { loadPostForViewer } from './src/services/community';
import { needsEmailVerification } from './src/services/emailAuth';
import { loadSlidesSeen, saveSlidesSeen } from './src/services/firstRun';
import { removeProfilePhoto } from './src/services/profile';
import { loadPreferences } from './src/services/preferences';
import { syncDailyTips } from './src/services/dailyTips';
import { getFirebaseAuthInstance } from './src/config/firebase';
import { REQUIRE_SIGN_IN_TO_SCAN } from './src/config/variant';
import {
  DEFAULT_SERVER_URL,
  fetchStitchStatusOnce,
  loadAiQuality,
  loadServerUrl,
  pollStitchJobUntilDone,
  prewarmCloudStudio,
  resetServerUrl,
  resolveOutputUrl,
  resolveStitchResponseToHistoryItem,
  saveAiQuality,
  saveServerUrl,
  startStitchUpload,
  type StitchUploadHandle,
} from './src/services/api';
import { syncEagerUploads, takeEagerSession } from './src/services/eagerUpload';
import {
  type ActiveStitchJobRecord,
  checkPersistedStitchJobStatus,
  clearActiveStitchJob,
  defineBackgroundStitchTask,
  loadActiveStitchJob,
  registerBackgroundStitchFetch,
  requestNotificationPermission,
  saveActiveStitchJob,
  sendPanoramaReadyNotification,
  updateActiveStitchJob,
} from './src/services/backgroundStitchService';
import {
  deleteFromGallery,
  loadGallery,
  retryPendingGallerySaves,
  savePanoramaToGallery,
  savedItemToViewerItem,
} from './src/services/collectionStorage';
import { colors } from './src/theme';
import type {
  AiQualityPreset,
  AppUserSession,
  CaptureDraft,
  PanoramaHistoryItem,
  SavedPanoramaItem,
  SelectedFrame,
  StitchProgress,
  StitchResponse,
} from './src/types';

defineBackgroundStitchTask();
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 200, fade: true });

const GUEST_SESSION_KEY = '@boring360/guest_session';

const TAB_FOR_SCREEN = { home: 'home', gallery: 'library', explore: 'explore', profile: 'settings' } as const;
const SCREEN_FOR_TAB: Record<TabKey, keyof typeof TAB_FOR_SCREEN> = {
  home: 'home',
  library: 'gallery',
  explore: 'explore',
  settings: 'profile',
};

const GUEST_USER: AppUserSession = {
  mode: 'guest',
  uid: 'guest-offline',
  email: null,
  displayName: 'Guest',
  photoURL: null,
  providerLabel: 'Guest Access',
};

function firebaseUserToSession(fbUser: User): AppUserSession {
  const providerId = fbUser.providerData?.[0]?.providerId;
  const providerLabel = providerId === 'google.com' ? 'Google' : 'Email';
  return {
    mode: 'firebase',
    uid: fbUser.uid,
    email: fbUser.email,
    displayName: fbUser.displayName,
    photoURL: fbUser.photoURL ?? fbUser.providerData?.find((p) => p.photoURL)?.photoURL ?? null,
    providerLabel,
  };
}

function assetToFrame(
  asset: ImagePicker.ImagePickerAsset,
  source: 'camera' | 'gallery',
  indexOffset: number
): SelectedFrame {
  const fallbackName = `${source}_${Date.now()}_${indexOffset + 1}.jpg`;
  const rawFileName = asset.fileName || asset.uri.split('/').pop() || fallbackName;
  const mimeType = asset.mimeType || 'image/jpeg';

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${indexOffset}`,
    uri: asset.uri,
    fileName: rawFileName,
    mimeType,
    width: asset.width,
    height: asset.height,
    fileSize: asset.fileSize,
    source,
  };
}

function StudioRoot() {
  const [authReady, setAuthReady] = useState(false);
  const [showSplashOverlay, setShowSplashOverlay] = useState(true);
  /** The opening animation has ended and is giving way to the app. */
  const [introLeaving, setIntroLeaving] = useState(false);
  const [user, setUser] = useState<AppUserSession | null>(null);
  /** null until the phone's answer is read. */
  const [slidesSeen, setSlidesSeen] = useState<boolean | null>(null);
  const [settingsPage, setSettingsPage] = useState<'main' | 'account' | 'subscription'>('main');
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  // A new scan waiting for its place and category before it is posted (Settings: New panoramas > Everyone).
  const [newScanToPost, setNewScanToPost] = useState<SavedPanoramaItem | null>(null);
  const newScanDoneRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setNewScanPrompt(
      (item) =>
        new Promise<void>((resolve) => {
          newScanDoneRef.current = resolve;
          setNewScanToPost(item);
        })
    );
    return () => {
      setNewScanPrompt(null);
      newScanDoneRef.current?.();
    };
  }, []);

  const closeNewScanPost = useCallback((posted: boolean) => {
    setNewScanToPost(null);
    newScanDoneRef.current?.();
    newScanDoneRef.current = null;
    if (posted && Platform.OS === 'android') ToastAndroid.show('Posted to the community', ToastAndroid.LONG);
  }, []);

  // Once the opening animation is gone and someone is in the app, mention a newer version on Play.
  const splashGone = !showSplashOverlay;
  const inApp = user !== null;

  // A scan offered to one account is never posted under the next one to sign in.
  const userUid = user?.uid ?? null;
  useEffect(() => closeNewScanPost(false), [userUid, closeNewScanPost]);

  // 'home', 'explore', 'gallery' (Library) and 'profile' (Settings) are tabs; 'camera' is the full-screen scan.
  const [activeScreen, setActiveScreen] = useState<'home' | 'camera' | 'gallery' | 'explore' | 'profile'>('home');
  const [postureModalMode, setPostureModalMode] = useState<'enter-camera' | 'tips' | null>(null);
  const [aiQuality, setAiQuality] = useState<AiQualityPreset>('8k');
  const [serverUrl, setServerUrl] = useState<string>(DEFAULT_SERVER_URL);
  const [serverModalOpen, setServerModalOpen] = useState(false);

  const [frames, setFrames] = useState<SelectedFrame[]>([]);
  const [activeStitchFrameCount, setActiveStitchFrameCount] = useState<number>(0);
  const [stitchError, setStitchError] = useState<string | null>(null);
  const [stitchProgress, setStitchProgress] = useState<StitchProgress | null>(null);
  const [isBackgroundedStitch, setIsBackgroundedStitch] = useState(false);

  // Update popup on every open: at start, and each time the app comes back to the screen. Not over
  // the camera mid-scan (that has its own "Continue your scan?") or the processing screen.
  const updateBlockedRef = useRef(false);
  updateBlockedRef.current = activeScreen === 'camera' || (stitchProgress !== null && !isBackgroundedStitch);
  useEffect(() => {
    if (!splashGone || !inApp) return;
    if (!updateBlockedRef.current) void promptForUpdate();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && !updateBlockedRef.current) void promptForUpdate();
    });
    return () => sub.remove();
  }, [splashGone, inApp]);
  const [savedPanoramas, setSavedPanoramas] = useState<SavedPanoramaItem[]>([]);
  const [activePanorama, setActivePanorama] = useState<PanoramaHistoryItem | null>(null);
  const [viewerVisible, setViewerVisible] = useState(false);

  // Unfinished captures kept on the phone, and the one the current photos belong to.
  const [captureDrafts, setCaptureDrafts] = useState<CaptureDraft[]>([]);
  const [busyDraftId, setBusyDraftId] = useState<string | null>(null); // being stitched
  const [savingDraftId, setSavingDraftId] = useState<string | null>(null); // stitched, being saved
  const draftIdRef = useRef<string | null>(null);
  const refreshDrafts = useCallback(() => {
    void loadCaptureDrafts().then(setCaptureDrafts);
  }, []);

  // The glass dock blurs whatever this view shows.
  const tabContentRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const uploadHandleRef = useRef<StitchUploadHandle | null>(null);
  /** Start time of the scan uploadHandleRef belongs to: tells it apart from an older saved job. */
  const liveStartedAtRef = useRef(0);
  /** The last scan opened on finishing, so two checks of the same job open it only once. */
  const lastOpenedJobRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isBackgroundedStitchRef = useRef(false);
  isBackgroundedStitchRef.current = isBackgroundedStitch;

  // One auto-submit per capture session. Lives here (not in GuidedCaptureScreen) because that
  // screen unmounts while Processing is shown; only Reset / a new session / completion clear it.
  const autoSubmittedRef = useRef(false);
  const [autoSubmitted, setAutoSubmitted] = useState(false);
  const resetAutoSubmit = useCallback(() => {
    autoSubmittedRef.current = false;
    setAutoSubmitted(false);
  }, []);

  // Load the in-app gallery (every finished stitch), pruning entries whose files are gone
  useEffect(() => {
    let active = true;
    loadGallery()
      .then((items) => {
        if (active) setSavedPanoramas(items);
      })
      .catch(() => {});
    // Finish any scan whose gallery download did not complete last time (stall, app killed).
    const finishPendingSaves = () => {
      retryPendingGallerySaves()
        .then((saved) => {
          if (!active || saved.length === 0) return;
          const ids = new Set(saved.map((s) => s.id));
          setSavedPanoramas((prev) => [...saved, ...prev.filter((e) => !ids.has(e.id))]);
          void deleteDraftsForJobs(saved.map((s) => s.jobId)).then(refreshDrafts);
          void autoPublish(saved);
        })
        .catch(() => {});
    };
    finishPendingSaves();
    const pendingSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') finishPendingSaves();
    });
    return () => {
      pendingSub.remove();
      active = false;
    };
  }, [refreshDrafts]);

  // Restore Firebase or Guest session on cold start
  useEffect(() => {
    let active = true;
    const auth = getFirebaseAuthInstance();

    if (!auth) {
      AsyncStorage.getItem(GUEST_SESSION_KEY)
        .then((val) => {
          if (!active) return;
          setUser(val === '1' ? GUEST_USER : null);
          setAuthReady(true);
        })
        .catch(() => {
          if (active) setAuthReady(true);
        });
      return () => {
        active = false;
      };
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (fbUser && !needsEmailVerification(fbUser)) {
        await AsyncStorage.removeItem(GUEST_SESSION_KEY).catch(() => {});
        if (active) setUser(firebaseUserToSession(fbUser));
      } else {
        const guestFlag = await AsyncStorage.getItem(GUEST_SESSION_KEY).catch(() => null);
        if (active) setUser(guestFlag === '1' ? GUEST_USER : null);
      }
      if (active) setAuthReady(true);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    // Refresh the next two weeks of daily tips (they are scheduled one day at a time).
    void loadPreferences().then((prefs) => syncDailyTips(prefs.dailyTips));
    loadAiQuality().then((preset) => {
      if (active) setAiQuality(preset);
    });
    loadServerUrl().then((savedUrl) => {
      if (active) setServerUrl(savedUrl);
    });

    return () => {
      active = false;
      if (timerRef.current) clearInterval(timerRef.current);
      uploadHandleRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadSlidesSeen().then((seen) => {
      if (active) setSlidesSeen(seen);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSlidesDone = useCallback(() => {
    setSlidesSeen(true);
    void saveSlidesSeen();
  }, []);

  // Someone already inside the app is not new: signing out later must not bring the slides up.
  const signedIn = user !== null;
  useEffect(() => {
    if (signedIn && slidesSeen === false) handleSlidesDone();
  }, [handleSlidesDone, signedIn, slidesSeen]);

  const launchReady = authReady && slidesSeen !== null;

  const handleIntroShown = useCallback(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  const handleContinueGuest = useCallback(async () => {
    await AsyncStorage.setItem(GUEST_SESSION_KEY, '1').catch(() => {});
    // An email account that was never confirmed must not stay signed in behind the guest.
    const auth = getFirebaseAuthInstance();
    if (auth?.currentUser) await signOut(auth).catch(() => {});
    setUser(GUEST_USER);
  }, []);

  const handleSignOut = useCallback(async () => {
    await AsyncStorage.removeItem(GUEST_SESSION_KEY).catch(() => {});
    await GoogleSignin.signOut().catch(() => {});
    const auth = getFirebaseAuthInstance();
    if (auth && auth.currentUser) {
      await signOut(auth);
    }
    setActiveScreen('home');
    setUser(null);
  }, []);

  // Firebase does not announce profile edits or a confirmed email, so read the user again after one.
  const handleUserChanged = useCallback(() => {
    const current = getFirebaseAuthInstance()?.currentUser;
    if (current) setUser(firebaseUserToSession(current));
  }, []);

  // Leaving Settings, or signing out, goes back to its first page.
  useEffect(() => {
    if (activeScreen !== 'profile') setSettingsPage('main');
  }, [activeScreen]);

  const handleChangeAiQuality = useCallback((nextQuality: AiQualityPreset) => {
    setAiQuality(nextQuality);
    void saveAiQuality(nextQuality);
  }, []);

  const handleSaveServerUrl = useCallback(async (nextUrl: string) => {
    const saved = await saveServerUrl(nextUrl);
    setServerUrl(saved);
    setStitchError(null);
    void prewarmCloudStudio(true);
    return saved;
  }, []);

  const handleResetServerUrl = useCallback(async () => {
    const fallback = await resetServerUrl();
    setServerUrl(fallback);
    setStitchError(null);
    return fallback;
  }, []);

  const handleCaptureFrame = useCallback((frame: SelectedFrame) => {
    setStitchError(null);
    setFrames((prev) => {
      if (frame.targetId) {
        const filtered = prev.filter((item) => item.targetId !== frame.targetId);
        return [...filtered, frame];
      }
      return [...prev, frame];
    });
  }, []);

  // Upload each guided frame in the background as soon as it is captured (stitch waits for the
  // rest, or falls back to a full upload if the server copy doesn't match exactly).
  useEffect(() => {
    syncEagerUploads(frames, aiQuality);
  }, [aiQuality, frames]);

  // Keep the shots on the phone as they are taken, so leaving the scan never loses them.
  useEffect(() => {
    if (frames.length === 0) return;
    if (!draftIdRef.current) draftIdRef.current = newDraftId();
    void saveCaptureDraft(draftIdRef.current, frames);
  }, [frames]);

  const isStitchRunning = stitchProgress !== null;
  useEffect(() => {
    if (activeScreen !== 'camera') refreshDrafts();
  }, [activeScreen, isStitchRunning, refreshDrafts]);

  const handleDeleteDrafts = useCallback(
    (ids: string[]) => {
      if (draftIdRef.current && ids.includes(draftIdRef.current)) {
        draftIdRef.current = null;
        setFrames([]);
      }
      void deleteCaptureDrafts(ids).then(refreshDrafts);
    },
    [refreshDrafts]
  );

  const handleResetCapture = useCallback(() => {
    if (draftIdRef.current) handleDeleteDrafts([draftIdRef.current]);
    setFrames([]);
    setStitchError(null);
    resetAutoSubmit();
  }, [handleDeleteDrafts, resetAutoSubmit]);

  const openCompletedStitch = useCallback(
    async (
      result: StitchResponse,
      usedServerUrl: string,
      frameCount: number,
      startedAt: number,
      draftId?: string | null
    ) => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      uploadHandleRef.current = null;
      lastOpenedJobRef.current = result.job_id;
      setStitchProgress(null);
      setIsBackgroundedStitch(false);
      // Not awaited: Home would show for a moment before the finished scan opens.
      void clearActiveStitchJob();

      const elapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const historyItem = resolveStitchResponseToHistoryItem(
        result,
        usedServerUrl,
        frameCount,
        elapsed
      );

      // The capture session is finished: clear it and put the Gallery underneath the viewer, so
      // Android Back / the viewer's back arrow land in the Gallery - never Capture or Processing.
      setFrames([]);
      draftIdRef.current = null;
      setSavingDraftId(draftId ?? null);
      autoSubmittedRef.current = false;
      setAutoSubmitted(false);
      setActiveScreen('gallery');
      setActivePanorama(historyItem);
      setViewerVisible(true);

      // Auto-save every finished stitch to the in-app gallery (JPEG bytes kept intact).
      savePanoramaToGallery(historyItem)
        .then((saved) => {
          setSavedPanoramas((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]);
          // The photos are only needed until the finished 360° is safely on the phone.
          if (draftId) void deleteCaptureDrafts([draftId]).then(refreshDrafts);
          void autoPublish([saved]);
        })
        .catch(() => {
          if (draftId) void linkDraftToJob(draftId, historyItem.job_id);
          setSavingDraftId(null);
          Alert.alert(
            'Saving to Gallery Later',
            "Your 360° is safe on the server, but the connection is slow. It will be saved to your gallery automatically the next time you open the app."
          );
        });
    },
    [refreshDrafts]
  );

  const attachForegroundPollToSavedJob = useCallback(
    (job: ActiveStitchJobRecord) => {
      if (uploadHandleRef.current) return;

      const startedAt = job.startedAt || Date.now();
      setActiveStitchFrameCount(job.frameCount);
      setBusyDraftId(job.draftId ?? null);
      setIsBackgroundedStitch(true);
      setActiveScreen('home');
      setStitchError(null);
      setStitchProgress({
        phase: job.status === 'enhancing' ? 'enhancing' : 'stitching',
        uploadProgress: 1,
        serverProgress: job.serverProgress ?? 20,
        stageLabel: job.stageLabel || 'Aligning 360° room view...',
        elapsedSeconds: Math.max(0, Math.floor((Date.now() - startedAt) / 1000)),
      });

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        const secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        setStitchProgress((prev) => (prev ? { ...prev, elapsedSeconds: secs } : null));
      }, 1000);

      const handle = pollStitchJobUntilDone(job.jobId, job.serverUrl, {
        startedAt,
        onProgress: (stageLabel, progress, status, earlyPreviewUrl) => {
          setStitchProgress((prev) =>
            prev
              ? {
                  ...prev,
                  phase: status === 'enhancing' ? 'enhancing' : 'stitching',
                  uploadProgress: 1,
                  serverProgress: progress,
                  stageLabel,
                  earlyPreviewUrl: earlyPreviewUrl ?? prev.earlyPreviewUrl,
                }
              : null
          );
          void updateActiveStitchJob(job.jobId, {
            status: status === 'enhancing' ? 'enhancing' : 'stitching',
            stageLabel,
            serverProgress: progress,
          });
        },
      });
      uploadHandleRef.current = handle;
      liveStartedAtRef.current = job.startedAt;

      handle.promise
        .then(async (result) => {
          if (lastOpenedJobRef.current === result.job_id) return;
          const fullUrl = resolveOutputUrl(result.output_url, job.serverUrl);
          if (AppState.currentState !== 'active') {
            await saveActiveStitchJob({
              ...job,
              status: 'completed',
              stageLabel: 'Ready',
              serverProgress: 100,
              result,
              notifiedCompleted: true,
            });
            await sendPanoramaReadyNotification(result.job_id, fullUrl);
            uploadHandleRef.current = null;
            return;
          }
          await openCompletedStitch(result, job.serverUrl, job.frameCount, startedAt, job.draftId);
        })
        .catch(async (err) => {
          const message = err instanceof Error ? err.message : 'Unable to stitch panorama.';
          if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
          }
          uploadHandleRef.current = null;
          setStitchProgress(null);
          setIsBackgroundedStitch(false);
          await clearActiveStitchJob();
          if (message !== 'Stitching request cancelled.') {
            // The server keeps finished scans for 7 days and rebuilds them from the saved file, so
            // a 404 here means the scan is really gone: say so plainly instead of the raw HTTP text.
            setStitchError(
              /\(404\)/.test(message)
                ? 'That earlier scan is no longer available on the server. Please capture it again.'
                : message
            );
          }
        });
    },
    [openCompletedStitch]
  );

  const syncPersistedStitchJob = useCallback(async () => {
    const job = await checkPersistedStitchJobStatus();
    if (!job) return;

    // A new scan started while this older job was being looked up: never open over it.
    if (uploadHandleRef.current && liveStartedAtRef.current !== job.startedAt) {
      if (job.status === 'completed' && job.result) {
        const seconds = Math.max(1, Math.round((Date.now() - job.startedAt) / 1000));
        const older = resolveStitchResponseToHistoryItem(job.result, job.serverUrl, job.frameCount, seconds);
        await savePanoramaToGallery(older)
          .then((saved) => setSavedPanoramas((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]))
          .catch(() => {}); // kept as a pending save: tried again the next time the app opens
      }
      if (job.status === 'completed' || job.status === 'failed') await clearActiveStitchJob(job.jobId);
      return;
    }

    if (job.status === 'completed' && job.result) {
      // Already in the library: a leftover of an earlier version of the app, not news.
      const inLibrary = (await loadGallery().catch(() => [])).some((e) => e.jobId === job.jobId);
      if (inLibrary || lastOpenedJobRef.current === job.jobId) {
        if (!uploadHandleRef.current) await clearActiveStitchJob(job.jobId);
        return;
      }
      await openCompletedStitch(job.result, job.serverUrl, job.frameCount, job.startedAt, job.draftId);
      return;
    }

    if (job.status === 'failed') {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      uploadHandleRef.current = null;
      setStitchProgress(null);
      setIsBackgroundedStitch(false);
      await clearActiveStitchJob();
      setStitchError(job.error || 'Could not stitch panorama in the cloud.');
      return;
    }

    if (!uploadHandleRef.current) {
      attachForegroundPollToSavedJob(job);
    }
  }, [attachForegroundPollToSavedJob, openCompletedStitch]);

  useEffect(() => {
    void syncPersistedStitchJob();

    Notifications.getLastNotificationResponseAsync()
      .then(async (response) => {
        const data = response?.notification.request.content.data as
          | { jobId?: string }
          | undefined;
        if (!data?.jobId) return;
        const job = await loadActiveStitchJob();
        if (job && job.jobId === data.jobId && job.result) {
          await openCompletedStitch(job.result, job.serverUrl, job.frameCount, job.startedAt, job.draftId);
          return;
        }
        const activeUrl = job?.serverUrl || (await loadServerUrl());
        const status = await fetchStitchStatusOnce(activeUrl, data.jobId).catch(() => null);
        const result = (status?.result ?? status) as StitchResponse | null;
        if (status?.status === 'completed' && result?.output_url) {
          await openCompletedStitch(result, activeUrl, job?.frameCount ?? 0, job?.startedAt ?? Date.now(), job?.draftId);
        }
      })
      .catch(() => {});

    const notifSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { jobId?: string } | undefined;
      void (async () => {
        const job = await loadActiveStitchJob();
        if (job && (!data?.jobId || job.jobId === data.jobId) && job.result) {
          await openCompletedStitch(job.result, job.serverUrl, job.frameCount, job.startedAt, job.draftId);
          return;
        }
        if (data?.jobId) {
          const activeUrl = job?.serverUrl || (await loadServerUrl());
          const status = await fetchStitchStatusOnce(activeUrl, data.jobId).catch(() => null);
          const result = (status?.result ?? status) as StitchResponse | null;
          if (status?.status === 'completed' && result?.output_url) {
            await openCompletedStitch(result, activeUrl, job?.frameCount ?? 0, job?.startedAt ?? Date.now(), job?.draftId);
          }
        }
      })();
    });

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncPersistedStitchJob();
      }
    });

    return () => {
      notifSub.remove();
      appStateSub.remove();
    };
  }, [openCompletedStitch, syncPersistedStitchJob]);

  const handleCancelStitch = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    uploadHandleRef.current?.abort();
    uploadHandleRef.current = null;
    setStitchProgress(null);
    setIsBackgroundedStitch(false);
    void clearActiveStitchJob();
  }, []);

  const handleContinueInBackground = useCallback(() => {
    setIsBackgroundedStitch(true);
    setActiveScreen('home');
  }, []);

  const runStitchForFrames = useCallback(
    async (targetFrames: SelectedFrame[], draftId: string | null = draftIdRef.current) => {
      if (stitchProgress || targetFrames.length < 3) return;
      setBusyDraftId(draftId);
      setStitchError(null);
      setIsBackgroundedStitch(false);
      setActiveStitchFrameCount(targetFrames.length);
      void requestNotificationPermission();

      const startedAt = Date.now();
      const queuedJobRef: { current: ActiveStitchJobRecord | null } = { current: null };
      setStitchProgress({
        phase: 'uploading',
        uploadProgress: 0,
        elapsedSeconds: 0,
        stageLabel: 'Preparing cloud studio...',
      });

      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        setStitchProgress((prev) => (prev ? { ...prev, elapsedSeconds: secs } : null));
      }, 1000);

      const handle = startStitchUpload(targetFrames, {
        aiQuality,
        resolveSessionId: (base, onUploaded) =>
          takeEagerSession(targetFrames, aiQuality, base, onUploaded),
        onUploadProgress: (fraction, stageLabel) => {
          setStitchProgress((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'uploading',
                  uploadProgress: fraction,
                  stageLabel:
                    stageLabel ?? (fraction < 0.16 ? 'Optimizing photos...' : 'Uploading frames...'),
                }
              : null
          );
        },
        onJobQueued: ({ jobId, serverUrl: queuedServerUrl, aiQuality: queuedQuality }) => {
          const record: ActiveStitchJobRecord = {
            jobId,
            serverUrl: queuedServerUrl,
            enhance: true,
            aiQuality: queuedQuality,
            frameCount: targetFrames.length,
            startedAt,
            status: 'stitching',
            stageLabel: 'Aligning 360° room view...',
            serverProgress: 8,
            notifiedCompleted: false,
            draftId: draftId ?? undefined,
          };
          queuedJobRef.current = record;
          void saveActiveStitchJob(record);
          void registerBackgroundStitchFetch();
        },
        onUploadComplete: () => {
          setStitchProgress((prev) =>
            prev
              ? {
                  ...prev,
                  phase: 'stitching',
                  uploadProgress: 1,
                  serverProgress: prev.serverProgress ?? 8,
                  stageLabel: prev.stageLabel ?? 'Preparing cloud studio...',
                }
              : null
          );
        },
        onProgress: (stageLabel, progress, status, earlyPreviewUrl) => {
          const normalizedStatus =
            status === 'uploading'
              ? 'uploading'
              : status === 'enhancing'
                ? 'enhancing'
                : 'stitching';
          setStitchProgress((prev) =>
            prev
              ? {
                  ...prev,
                  phase: normalizedStatus,
                  uploadProgress: status === 'uploading' ? prev.uploadProgress : 1,
                  serverProgress: progress,
                  stageLabel,
                  earlyPreviewUrl: earlyPreviewUrl ?? prev.earlyPreviewUrl,
                }
              : null
          );
          if (normalizedStatus !== 'uploading') {
            const queuedId = queuedJobRef.current?.jobId;
            if (queuedId) void updateActiveStitchJob(queuedId, {
              status: normalizedStatus,
              stageLabel,
              serverProgress: progress,
            });
          }
        },
      });
      uploadHandleRef.current = handle;
      liveStartedAtRef.current = startedAt;

      try {
        const result = await handle.promise;
        if (lastOpenedJobRef.current === result.job_id) return;
        const activeUrl = queuedJobRef.current?.serverUrl || (await loadServerUrl());
        const fullImageUrl = resolveOutputUrl(result.output_url, activeUrl);

        if (AppState.currentState !== 'active') {
          if (queuedJobRef.current) {
            await saveActiveStitchJob({
              ...queuedJobRef.current,
              status: 'completed',
              stageLabel: 'Ready',
              serverProgress: 100,
              result,
              notifiedCompleted: true,
            });
          }
          await sendPanoramaReadyNotification(result.job_id, fullImageUrl);
          uploadHandleRef.current = null;
          return;
        }

        await openCompletedStitch(result, activeUrl, targetFrames.length, startedAt, draftId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to stitch panorama.';
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        uploadHandleRef.current = null;
        setStitchProgress(null);
        setIsBackgroundedStitch(false);
        await clearActiveStitchJob();
        if (message !== 'Stitching request cancelled.') {
          setStitchError(message);
        }
      }
    },
    [aiQuality, openCompletedStitch, stitchProgress]
  );

  /** Scans need a signed-in account (the server rejects guest uploads). True when the user may scan. */
  const ensureSignedInForScan = useCallback((): boolean => {
    if (!REQUIRE_SIGN_IN_TO_SCAN || user?.mode !== 'guest') return true;
    Alert.alert('Sign in to scan', 'Create a free account or sign in to make 360° scans.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Sign in', onPress: () => void handleSignOut() },
    ]);
    return false;
  }, [handleSignOut, user]);

  const handleUploadGalleryAndStitch = useCallback(async () => {
    if (stitchProgress) return;
    if (!ensureSignedInForScan()) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Photo Library Permission Needed',
        'Allow photo library access to select overlapping photos for 360° stitching.'
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 46,
      orderedSelection: true,
      quality: 0.9,
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });

    if (result.canceled || !result.assets?.length) {
      return;
    }

    const picked = result.assets.slice(0, 46).map((asset, idx) => assetToFrame(asset, 'gallery', idx));
    if (picked.length < 3) {
      Alert.alert(
        'Select More Photos',
        'Please select at least 3 overlapping photos to create a panorama.'
      );
      return;
    }

    draftIdRef.current = newDraftId();
    setFrames(picked);
    await runStitchForFrames(picked);
  }, [ensureSignedInForScan, runStitchForFrames, stitchProgress]);

  const handleStartGuidedCapture = useCallback(() => {
    if (stitchProgress) return;
    if (!ensureSignedInForScan()) return;
    setStitchError(null);
    draftIdRef.current = null; // the previous capture stays in the Library
    setFrames([]);
    resetAutoSubmit();
    setPostureModalMode('enter-camera');
  }, [ensureSignedInForScan, resetAutoSubmit, stitchProgress]);

  /** Stitch a capture from the Library. Home is underneath, where progress and errors show. */
  const handleStitchDraft = useCallback(
    (draft: CaptureDraft) => {
      if (stitchProgress || draft.frames.length < 3) return;
      if (!ensureSignedInForScan()) return;
      // Still the photos in memory: use them, so shots already uploaded are not sent again.
      const isCurrent = draftIdRef.current === draft.id && frames.length >= draft.frames.length;
      if (!isCurrent) {
        draftIdRef.current = null;
        setFrames([]);
      }
      setActiveScreen('home');
      void runStitchForFrames(isCurrent ? frames : draft.frames, draft.id);
    },
    [ensureSignedInForScan, frames, runStitchForFrames, stitchProgress]
  );

  const handleAutoSubmit = useCallback(() => {
    if (autoSubmittedRef.current) return; // at most once per capture session
    autoSubmittedRef.current = true;
    setAutoSubmitted(true);
    void runStitchForFrames(frames);
  }, [frames, runStitchForFrames]);

  const handleDeleteFromGallery = useCallback((id: string) => {
    void deleteFromGallery(id).then(setSavedPanoramas);
    setActivePanorama((current) => {
      if (current && current.job_id === id) {
        setViewerVisible(false);
        return null;
      }
      return current;
    });
  }, []);

  // Leaving a scan part-way (Back, the X): ask first, so a stray tap doesn't end it. The shots
  // taken are kept in the Library either way (saveCaptureDraft above).
  const askingToLeaveRef = useRef(false);
  const confirmLeaveCapture = useCallback(
    (title: string, keepLabel: string) => {
      if (frames.length === 0) {
        setActiveScreen('home');
        return;
      }
      if (askingToLeaveRef.current) return;
      askingToLeaveRef.current = true;
      const n = frames.length;
      Alert.alert(
        title,
        `You've taken ${n} photo${n === 1 ? '' : 's'}. If you stop now, ${n === 1 ? 'it is' : 'they are'} kept in your Library, and you can stitch them later.`,
        [
          { text: keepLabel, style: 'cancel', onPress: () => { askingToLeaveRef.current = false; } },
          {
            text: 'Stop scan',
            style: 'destructive',
            onPress: () => {
              askingToLeaveRef.current = false;
              setActiveScreen('home');
            },
          },
        ],
        { cancelable: true, onDismiss: () => { askingToLeaveRef.current = false; } }
      );
    },
    [frames.length]
  );

  // Home button: Android lets no app stop or delay it, so ask when the user comes back instead.
  const appStateRef = useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const wasAway = appStateRef.current === 'background';
      appStateRef.current = next;
      if (
        next === 'active' &&
        wasAway &&
        activeScreen === 'camera' &&
        !stitchProgress &&
        !autoSubmitted &&
        frames.length > 0
      ) {
        confirmLeaveCapture('Continue your scan?', 'Continue scan');
      }
    });
    return () => sub.remove();
  }, [activeScreen, autoSubmitted, confirmLeaveCapture, frames.length, stitchProgress]);

  // Android hardware Back: Gallery -> Home, Capture -> asks, then Home (Processing stays put; the
  // viewer modal handles its own Back via onRequestClose and reveals the Gallery underneath).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewerVisible) return false;
      if (stitchProgress && !isBackgroundedStitch) return true;
      if (activeScreen === 'camera' && !stitchProgress) {
        confirmLeaveCapture('Stop this scan?', 'Keep scanning');
        return true;
      }
      if (activeScreen === 'profile' && settingsPage !== 'main') {
        setSettingsPage('main');
        return true;
      }
      if (activeScreen !== 'home') {
        setActiveScreen('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeScreen, confirmLeaveCapture, isBackgroundedStitch, settingsPage, stitchProgress, viewerVisible]);

  const handleDismissPostureModal = useCallback(() => {
    const mode = postureModalMode;
    setPostureModalMode(null);
    if (mode === 'enter-camera') {
      setActiveScreen('camera');
    }
  }, [postureModalMode]);

  const handleExitCamera = useCallback(() => {
    if (stitchProgress) {
      handleCancelStitch();
      setActiveScreen('home');
      return;
    }
    confirmLeaveCapture('Stop this scan?', 'Keep scanning');
  }, [confirmLeaveCapture, handleCancelStitch, stitchProgress]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {introLeaving && launchReady ? (
        user ? (
          <>
            {stitchProgress && !isBackgroundedStitch ? (
              <StitchingScreen
                frameCount={activeStitchFrameCount || frames.length}
                aiQuality={aiQuality}
                stitchProgress={stitchProgress}
                onContinueInBackground={handleContinueInBackground}
                onCancel={handleCancelStitch}
              />
            ) : activeScreen === 'camera' ? (
              <GuidedCaptureScreen
                isActive={!showSplashOverlay && activeScreen === 'camera' && !stitchProgress && !serverModalOpen}
                serverUrl={serverUrl}
                frames={frames}
                stitchProgress={stitchProgress}
                stitchError={stitchError}
                onCaptureFrame={handleCaptureFrame}
                onResetCapture={handleResetCapture}
                onOpenServerSettings={() => setServerModalOpen(true)}
                onStitch={() => void runStitchForFrames(frames)}
                autoSubmitted={autoSubmitted}
                onAutoSubmit={handleAutoSubmit}
                onCancelStitch={handleCancelStitch}
                onDismissError={() => setStitchError(null)}
                onExit={handleExitCamera}
              />
            ) : (
              <>
                <BlurTargetView ref={tabContentRef} style={styles.root}>
                {activeScreen === 'gallery' ? (
                  <GalleryScreen
                    items={savedPanoramas}
                    drafts={captureDrafts.filter((d) => d.id !== savingDraftId)}
                    stitchingDraftId={stitchProgress ? busyDraftId : null}
                    onStitchDraft={handleStitchDraft}
                    onDeleteDrafts={handleDeleteDrafts}
                    captureDisabled={Boolean(stitchProgress)}
                    onOpen={(saved) => {
                      setActivePanorama(savedItemToViewerItem(saved));
                      setViewerVisible(true);
                    }}
                    onDelete={handleDeleteFromGallery}
                    onStartCapture={handleStartGuidedCapture}
                    isGuest={user.mode === 'guest'}
                    onSignIn={() => void handleSignOut()}
                    onOpenCommunity={() => setActiveScreen('explore')}
                  />
                ) : activeScreen === 'explore' ? (
                  <ExploreScreen
                    user={user}
                    onSignIn={() => void handleSignOut()}
                    onOpenProfile={() => setActiveScreen('profile')}
                    onOpenLibrary={() => setActiveScreen('gallery')}
                    onOpenPost={(post) => {
                      loadPostForViewer(post)
                        .then((item) => {
                          setActivePanorama(item);
                          setViewerVisible(true);
                        })
                        .catch((err: Error) => Alert.alert('Not opened', err.message));
                    }}
                  />
                ) : activeScreen === 'profile' && settingsPage === 'account' ? (
                  <ManageAccountScreen
                    user={user}
                    savedPanoramas={savedPanoramas}
                    drafts={captureDrafts}
                    onBack={() => setSettingsPage('main')}
                    onUserChanged={handleUserChanged}
                    onDeleteAccount={() => setDeleteAccountOpen(true)}
                  />
                ) : activeScreen === 'profile' && settingsPage === 'subscription' ? (
                  <ManageSubscriptionScreen
                    user={user}
                    onBack={() => setSettingsPage('main')}
                    onSignIn={() => void handleSignOut()}
                  />
                ) : activeScreen === 'profile' ? (
                  <ProfileScreen
                    user={user}
                    aiQuality={aiQuality}
                    serverUrl={serverUrl}
                    savedPanoramas={savedPanoramas}
                    onSignIn={() => void handleSignOut()}
                    hasUnfinished={captureDrafts.length > 0}
                    onOpenAccount={() => setSettingsPage('account')}
                    onOpenSubscription={() => setSettingsPage('subscription')}
                    onSignOut={() => void handleSignOut()}
                    onChangeAiQuality={handleChangeAiQuality}
                    onOpenGuide={() => setPostureModalMode('tips')}
                    onOpenServerSettings={() => setServerModalOpen(true)}
                  />
                ) : (
                  <HomeScreen
                    user={user}
                    stitchProgress={stitchProgress}
                    stitchError={stitchError}
                    onStartCapture={handleStartGuidedCapture}
                    onUploadGallery={() => void handleUploadGalleryAndStitch()}
                    onOpenGuide={() => setPostureModalMode('tips')}
                    onOpenProfile={() => setActiveScreen('profile')}
                    onOpenExplore={() => setActiveScreen('explore')}
                    onResumeStitchView={() => setIsBackgroundedStitch(false)}
                    onCancelStitch={handleCancelStitch}
                    onDismissError={() => setStitchError(null)}
                  />
                )}
                </BlurTargetView>
                <TabBar
                  blurTarget={tabContentRef}
                  active={TAB_FOR_SCREEN[activeScreen as Exclude<typeof activeScreen, 'camera'>]}
                  onSelect={(tab) => {
                    setSettingsPage('main');
                    setActiveScreen(SCREEN_FOR_TAB[tab]);
                  }}
                  onCapture={handleStartGuidedCapture}
                  captureDisabled={Boolean(stitchProgress)}
                />
              </>
            )}

            <PostureGuideModal
              visible={postureModalMode !== null}
              opensCamera={postureModalMode === 'enter-camera'}
              onDismiss={handleDismissPostureModal}
              onClose={() => setPostureModalMode(null)}
            />

            <StudioServerModal
              visible={serverModalOpen}
              currentUrl={serverUrl}
              onClose={() => setServerModalOpen(false)}
              onSaveUrl={handleSaveServerUrl}
              onResetDefault={handleResetServerUrl}
            />

            <DeleteAccountModal
              visible={deleteAccountOpen}
              email={user.email}
              onClose={() => setDeleteAccountOpen(false)}
              onDeleted={() => {
                setDeleteAccountOpen(false);
                removeProfilePhoto(user.uid);
                void handleSignOut();
              }}
            />

            <PanoramaViewerModal
              visible={viewerVisible}
              item={activePanorama}
              galleryEntry={
                activePanorama
                  ? savedPanoramas.find(
                      (saved) => saved.jobId === activePanorama.job_id || saved.id === activePanorama.job_id
                    ) ?? null
                  : null
              }
              onDelete={handleDeleteFromGallery}
              onClose={() => setViewerVisible(false)}
            />

            <PublishSheet
              item={newScanToPost}
              newScan
              onClose={() => closeNewScanPost(false)}
              onPublished={() => closeNewScanPost(true)}
            />
          </>
        ) : !slidesSeen ? (
          <WelcomeSlides onDone={handleSlidesDone} />
        ) : (
          <AuthScreen onContinueGuest={() => void handleContinueGuest()} onVerified={handleUserChanged} />
        )
      ) : null}

      {showSplashOverlay ? (
        <SplashOverlay
          readyToDismiss={launchReady}
          landOnHome={user !== null && activeScreen === 'home' && !stitchProgress}
          onShown={handleIntroShown}
          onLeaving={() => setIntroLeaving(true)}
          onDismissed={() => setShowSplashOverlay(false)}
        />
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StudioRoot />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
});
